import * as THREE from 'three';
import { COMBAT_TUNING, CONFIG } from '@peak/game-config';
import type { DustGround } from '../feel/dustPool';
import {
  fortStamp,
  riverDistX,
  roadWeight,
  stripCoverageMap,
  wildnessOn,
  type CoverageMap,
} from './coverageMap';
import { blocksPlayCorridorFor } from './playCorridor';
import type { HeightSampler } from './types';

type PaintUniforms = {
  uDetailMap: { value: THREE.Texture };
  uDetailWorldScale: { value: number };
  uDetailStrength: { value: number };
};

const _grass = new THREE.Color();
const _earth = new THREE.Color();
const _path = new THREE.Color();
const _bank = new THREE.Color();
const _yard = new THREE.Color();
const _rock = new THREE.Color();
const _scratch = new THREE.Color();
const _out = new THREE.Color();

let grainTexture: THREE.CanvasTexture | null = null;
let sharedGroundMaterial: THREE.MeshStandardMaterial | null = null;
let sharedPathMaterial: THREE.MeshStandardMaterial | null = null;

function groundPaint() {
  return CONFIG.groundPaint;
}

function campFire(): { x: number; z: number } {
  return CONFIG.camp.fire;
}

function clamp01(t: number): number {
  return t < 0 ? 0 : t > 1 ? 1 : t;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function hash2(ix: number, iz: number): number {
  const n = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function valueNoise2(x: number, z: number): number {
  const x0 = Math.floor(x);
  const z0 = Math.floor(z);
  const fx = x - x0;
  const fz = z - z0;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(x0, z0);
  const b = hash2(x0 + 1, z0);
  const c = hash2(x0, z0 + 1);
  const d = hash2(x0 + 1, z0 + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function fbm2(x: number, z: number): number {
  let amp = 1;
  let freq = 1;
  let sum = 0;
  let norm = 0;
  for (let o = 0; o < 4; o++) {
    sum += amp * valueNoise2(x * freq, z * freq);
    norm += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return sum / norm;
}

function isHeightSampler(value: unknown): value is HeightSampler {
  return (
    typeof value === 'object' &&
    value !== null &&
    'sampleHeight' in value &&
    typeof (value as HeightSampler).sampleHeight === 'function'
  );
}

function distToSegment(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): number {
  const abx = bx - ax;
  const abz = bz - az;
  const apx = px - ax;
  const apz = pz - az;
  const ab2 = abx * abx + abz * abz;
  const t = ab2 < 1e-8 ? 0 : clamp01((apx * abx + apz * abz) / ab2);
  return Math.hypot(px - (ax + abx * t), pz - (az + abz * t));
}

function millLandmark(): { x: number; z: number } | null {
  for (const mark of CONFIG.hub.landmarks) {
    if (mark.kind === 'lumbermill') return { x: mark.x, z: mark.z };
  }
  return null;
}

/** East bank-lane end: river bank at the well's Z, inland of the waterline. Needs a river. */
function bankLaneEnd(map: CoverageMap): { x: number; z: number } {
  const river = map.river!;
  const z = CONFIG.hub.well.z;
  return { x: river.centreline(z) - river.halfWidthM * 1.15, z };
}

function bakeGrainCanvas(size: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const n =
        0.55 * fbm2(u * 8, v * 8) +
        0.3 * fbm2(u * 22 + 3.1, v * 22 - 1.7) +
        0.15 * hash2(x, y);
      const pebble = hash2(x * 3.1, y * 2.7);
      const g = clamp01(0.62 + n * 0.38 - (pebble > 0.92 ? 0.08 : 0));
      const i = (y * size + x) * 4;
      const warm = Math.round(168 + g * 70);
      data[i] = warm;
      data[i + 1] = Math.round(142 + g * 78);
      data[i + 2] = Math.round(88 + g * 52);
      data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

/** Shared 256² dirt/grass grain — sRGB, RepeatWrapping. */
export function getGroundGrainTexture(): THREE.CanvasTexture {
  if (grainTexture) return grainTexture;
  const paint = groundPaint();
  const size = Math.max(8, Math.round(paint.detailTileSize || 256));
  const tex = new THREE.CanvasTexture(bakeGrainCanvas(size));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  grainTexture = tex;
  return tex;
}

function applyGrainCompile(material: THREE.MeshStandardMaterial): void {
  const paint = groundPaint();
  const grain = getGroundGrainTexture();
  material.onBeforeCompile = (shader) => {
    const uniforms: PaintUniforms = {
      uDetailMap: { value: grain },
      uDetailWorldScale: { value: Math.max(0.05, paint.detailWorldScale) },
      uDetailStrength: { value: clamp01(paint.detailStrength) },
    };
    shader.uniforms.uDetailMap = uniforms.uDetailMap;
    shader.uniforms.uDetailWorldScale = uniforms.uDetailWorldScale;
    shader.uniforms.uDetailStrength = uniforms.uDetailStrength;

    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      `#include <common>
varying vec2 vGroundWorldXZ;`,
    );
    shader.vertexShader = shader.vertexShader.replace(
      '#include <project_vertex>',
      `#include <project_vertex>
{
  vec4 gpWorld = vec4( transformed, 1.0 );
  #ifdef USE_INSTANCING
    gpWorld = instanceMatrix * gpWorld;
  #endif
  gpWorld = modelMatrix * gpWorld;
  vGroundWorldXZ = gpWorld.xz;
}`,
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>',
      `#include <common>
uniform sampler2D uDetailMap;
uniform float uDetailWorldScale;
uniform float uDetailStrength;
varying vec2 vGroundWorldXZ;`,
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `#include <color_fragment>
{
  vec2 gpUv = vGroundWorldXZ / uDetailWorldScale;
  vec3 grain = texture2D( uDetailMap, gpUv ).rgb;
  float g = dot( grain, vec3( 0.299, 0.587, 0.114 ) );
  diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 0.70 + 0.60 * g ), uDetailStrength );
}`,
    );
  };
  material.customProgramCacheKey = () => 'ground-paint-grain';
  material.needsUpdate = true;
}

function makePaintedMaterial(
  color: THREE.ColorRepresentation,
  vertexColors: boolean,
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color,
    vertexColors,
    roughness: 0.95,
    metalness: 0,
  });
  applyGrainCompile(mat);
  return mat;
}

/** Heightfield macro paint + one world-space detail tile. */
export function createGroundPaintMaterial(): THREE.MeshStandardMaterial {
  if (!sharedGroundMaterial) {
    sharedGroundMaterial = makePaintedMaterial(0xffffff, true);
  }
  return sharedGroundMaterial;
}

/** Path card — same grain family, packed dirt color. */
export function createPathPaintMaterial(): THREE.MeshStandardMaterial {
  if (!sharedPathMaterial) {
    sharedPathMaterial = makePaintedMaterial(groundPaint().pathColor, false);
    sharedPathMaterial.polygonOffset = true;
    sharedPathMaterial.polygonOffsetFactor = -1;
    sharedPathMaterial.polygonOffsetUnits = -1;
  }
  return sharedPathMaterial;
}

function sampleSlope(
  x: number,
  z: number,
  sampler: HeightSampler | null,
  nrm: THREE.BufferAttribute | THREE.InterleavedBufferAttribute | undefined,
  index: number,
): number {
  if (sampler) {
    const e = 1.25;
    const dx =
      (sampler.sampleHeight(x + e, z) - sampler.sampleHeight(x - e, z)) /
      (2 * e);
    const dz =
      (sampler.sampleHeight(x, z + e) - sampler.sampleHeight(x, z - e)) /
      (2 * e);
    return Math.hypot(dx, dz);
  }
  if (nrm) return 1 - Math.abs(nrm.getY(index));
  return 0;
}

/** 0 at a paint edge's ends, 1 at its midpoint: the thin transition band. */
const edgeRim = (w: number): number => 4 * w * (1 - w);

function paintAt(
  x: number,
  z: number,
  slope: number,
  map: CoverageMap,
): THREE.Color {
  const paint = groundPaint();
  _grass.set(paint.grassColor);
  _earth.set(paint.earthColor);
  _path.set(paint.pathColor);
  _bank.set(paint.bankColor);
  _yard.set(paint.yardColor);
  _rock.set(paint.slopeRockColor);

  const wild = wildnessOn(map, x, z);
  // Wild flanks stay grass-led; packed earth only rises near POIs.
  _out.copy(_grass).lerp(_earth, (1 - wild) * 0.28);
  _scratch.copy(_grass).lerp(_earth, 0.18 + (1 - wild) * 0.22);
  const mottling = fbm2(x * 0.09, z * 0.09);
  _out.lerp(_scratch, clamp01((mottling - 0.38) * 0.22));

  const slopeW = smoothstep(0.28, 0.72, slope);
  _out.lerp(_rock, slopeW * 0.88);

  const river = map.river;
  const riverD = riverDistX(map, x, z);
  const half = river ? river.halfWidthM : 0;
  const [pa, pb, pc, pd] = river ? river.paintFadeZ : [0, 0, 0, 0];
  const along = river
    ? smoothstep(pa, pb, z) * (1 - smoothstep(pc, pd, z))
    : 0;
  const bankW =
    smoothstep(half * 0.38, half * 0.88, riverD) *
    (1 - smoothstep(half * 1.15, half * 2.55, riverD)) *
    along;
  _out.lerp(_bank, Math.min(1, bankW * 1.15));
  _out.multiplyScalar(1 - paint.edgeRimDarken * edgeRim(bankW));
  if (riverD < half * 0.95) {
    _out.lerp(_bank, along * 0.82);
  }

  const well = CONFIG.hub.well;
  const maidanW = 1 - smoothstep(8.5, 15.5, Math.hypot(x - well.x, z - well.z));
  const fort = fortStamp(map);
  let yardW = maidanW;
  if (fort) yardW = Math.max(yardW, 1 - smoothstep(fort.innerM * 0.8, fort.outerM, Math.hypot(x - fort.x, z - fort.z)));
  for (const house of CONFIG.hub.houses) {
    const hd = Math.hypot(x - house.x, z - house.z);
    yardW = Math.max(yardW, 1 - smoothstep(3.4, 6.8, hd));
  }

  const fire = campFire();
  const campD = Math.hypot(x - fire.x, z - fire.z);
  // Follow-cam meadow; keep off the maidan stamp that used to paint camp as yard.
  const campW = 1 - smoothstep(7.2, 13.5, campD);
  yardW *= 1 - campW * 0.92;
  _out.lerp(_yard, yardW);

  const laneHalf = Math.max(0.4, paint.laneHalfWidthM);
  const mill = millLandmark();
  let laneW = 0;
  if (mill) {
    const dMill = distToSegment(x, z, well.x, well.z, mill.x, mill.z);
    laneW = Math.max(
      laneW,
      1 - smoothstep(laneHalf, laneHalf + 0.85, dMill),
    );
  }
  if (river) {
    const bankEnd = bankLaneEnd(map);
    const dBank = distToSegment(x, z, well.x, well.z, bankEnd.x, bankEnd.z);
    laneW = Math.max(laneW, 1 - smoothstep(laneHalf, laneHalf + 0.85, dBank));
  }
  _scratch.copy(_path).lerp(_earth, 0.22);
  _out.lerp(_scratch, laneW);
  _out.multiplyScalar(1 - paint.edgeRimDarken * edgeRim(laneW));

  for (const plot of CONFIG.hub.farmPlots) {
    const pd = Math.hypot(x - plot.x, z - plot.z);
    const farmW = 1 - smoothstep(3.6, 5.8, pd);
    _out.lerp(_earth, farmW * 0.78);
  }

  // Camp clearing reads as meadow earth, distinct from wild grass and packed yard.
  _scratch.copy(_earth).lerp(_grass, 0.22);
  _out.lerp(_scratch, campW);

  const road = map.road;
  const ax = Math.abs(x - road.points[0]!.x);
  let pathW = roadWeight(map, x, z);
  // Fort approach slab reads as the same worn dirt corridor.
  for (const slab of map.slabs) {
    if (ax < slab.halfWidthM && z > slab.paintZ[0] && z < slab.paintZ[1]) {
      pathW = Math.max(
        pathW,
        1 - smoothstep(slab.paintEdgeM[0], slab.paintEdgeM[1], ax),
      );
    }
  }
  _out.lerp(_path, pathW);
  _out.multiplyScalar(1 - paint.edgeRimDarken * edgeRim(pathW));

  return _out;
}

/**
 * Bake mask vertex colors onto the heightfield.
 * `positionsOrSampler` is packed XYZ or a HeightSampler for slope.
 */
export function applyGroundVertexColors(
  geo: THREE.BufferGeometry,
  positionsOrSampler: ArrayLike<number> | HeightSampler,
  map: CoverageMap = stripCoverageMap(),
): void {
  const attr = geo.getAttribute('position');
  if (!attr) return;
  const sampler = isHeightSampler(positionsOrSampler)
    ? positionsOrSampler
    : null;
  const positions = sampler
    ? (attr.array as ArrayLike<number>)
    : (positionsOrSampler as ArrayLike<number>);
  const count = attr.count;
  const colors = new Float32Array(count * 3);

  const nrm = geo.getAttribute('normal');

  for (let i = 0; i < count; i++) {
    const o = i * 3;
    const x = positions[o]!;
    const z = positions[o + 2]!;
    const slope = sampleSlope(x, z, sampler, nrm, i);
    const col = paintAt(x, z, slope, map);
    colors[o] = col.r;
    colors[o + 1] = col.g;
    colors[o + 2] = col.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

/** Cover density 0–1: thinner on path / packed yards, meadow at camp, denser wild. */
export function nearCoverDensity(
  x: number,
  z: number,
  map: CoverageMap = stripCoverageMap(),
): number {
  const river = map.river;
  const riverD = riverDistX(map, x, z);
  if (
    river &&
    riverD < river.halfWidthM * 0.95 &&
    z > river.wetZ[0] &&
    z < river.wetZ[1]
  ) {
    return 0;
  }
  const road = map.road;

  const fire = campFire();
  const campD = Math.hypot(x - fire.x, z - fire.z);
  // Camp sits inside the hub clear radius; meadow still needs blades at spawn.
  if (campD < 11.5 && Math.abs(x - road.points[0].x) > road.halfWidthM + 1.2) {
    return 0.62;
  }

  const well = CONFIG.hub.well;
  const maidanD = Math.hypot(x - well.x, z - well.z);
  const fort = fortStamp(map);
  const fortD = fort ? Math.hypot(x - fort.x, z - fort.z) : Infinity;

  if (blocksPlayCorridorFor(map, x, z)) {
    if (maidanD < 14 || (fort && fortD < fort.innerM)) return 0.14;
    return 0.1;
  }

  const half = river ? river.halfWidthM : 0;
  const bank = river !== null && riverD > half * 0.9 && riverD < half * 2.4;
  const wild = wildnessOn(map, x, z);
  let dens = 0.32 + 0.68 * wild + (bank ? 0.14 : 0);
  if (maidanD < 16) dens = Math.min(dens, 0.22);
  return clamp01(dens);
}

/** Colour and kind of dust the strip gives off at a point. */
export function sampleDustGround(
  x: number,
  z: number,
  sampler: HeightSampler,
  out: DustGround,
  map: CoverageMap = stripCoverageMap(),
): void {
  out.color.copy(paintAt(x, z, 0, map));
  const { waterSurfaceOffsetM } = CONFIG.landform;
  const river = map.river;
  if (river) {
    const center = river.centreline(z);
    // Same reach as the water ribbon, plus the damp edge of its bank.
    if (
      Math.abs(x - center) < river.halfWidthM * 1.1 &&
      z > river.wetZ[0] &&
      z < river.wetZ[1]
    ) {
      out.kind = 'wet';
      out.surfaceY = sampler.sampleHeight(center, z) + waterSurfaceOffsetM;
      return;
    }
  }
  if (nearCoverDensity(x, z, map) > COMBAT_TUNING.juice.dust.leafCover) {
    out.kind = 'grass';
  }
}
