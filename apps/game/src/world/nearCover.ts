import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import { nearCoverDensity } from './groundPaint';
import { stripCoverageMap, type CoverageMap } from './coverageMap';
import type { HeightSampler } from './types';

export type NearCover = {
  update(heroX: number, heroZ: number, sampler: HeightSampler): void;
};

const _dummy = new THREE.Object3D();

function hash2(ix: number, iz: number): number {
  const n = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function clamp01(t: number): number {
  return t < 0 ? 0 : t > 1 ? 1 : t;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Two crossed cards, feet at y=0. */
function makeBladeGeometry(heightM: number): THREE.BufferGeometry {
  const w = heightM * 0.34;
  const h = heightM;
  const positions = new Float32Array([
    -w, 0, 0, w, 0, 0, w, h, 0, -w, h, 0,
    0, 0, -w, 0, 0, w, 0, h, w, 0, h, -w,
  ]);
  const normals = new Float32Array([
    0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1,
    1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0,
  ]);
  const uvs = new Float32Array([
    0, 0, 1, 0, 1, 1, 0, 1,
    0, 0, 1, 0, 1, 1, 0, 1,
  ]);
  const indices = [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

type WindUniforms = {
  uWindTime: { value: number };
  uWindAmp: { value: number };
  uWindHz: { value: number };
};

function applyBladeWind(
  material: THREE.MeshStandardMaterial,
  ampM: number,
  hz: number,
): WindUniforms {
  const uniforms: WindUniforms = {
    uWindTime: { value: 0 },
    uWindAmp: { value: ampM },
    uWindHz: { value: hz },
  };

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = uniforms.uWindTime;
    shader.uniforms.uWindAmp = uniforms.uWindAmp;
    shader.uniforms.uWindHz = uniforms.uWindHz;

    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      `#include <common>
uniform float uWindTime;
uniform float uWindAmp;
uniform float uWindHz;`,
    );
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
{
  float tip = max( uv.y, 0.0 );
  tip = tip * tip;
  vec4 bladeWorld = vec4( 0.0, 0.0, 0.0, 1.0 );
  #ifdef USE_INSTANCING
    bladeWorld = instanceMatrix * bladeWorld;
  #endif
  bladeWorld = modelMatrix * bladeWorld;
  float phase = bladeWorld.x * 0.72 + bladeWorld.z * 0.55;
  float sway = sin( uWindTime * uWindHz * 6.2831853 + phase ) * uWindAmp * tip;
  transformed.x += sway;
}`,
    );
  };
  material.customProgramCacheKey = () => 'near-cover-wind';
  material.needsUpdate = true;
  return uniforms;
}

/**
 * Instanced near-camera blades. Non-solid; density LOD around the Hetman.
 * GPU tip sway via vertex wind (amp 0 under prefers-reduced-motion).
 */
export function createNearCover(
  scene: THREE.Scene,
  map: CoverageMap = stripCoverageMap(),
): NearCover {
  const cfg = CONFIG.nearCover;
  const maxInstances = Math.max(1, Math.floor(cfg.maxInstances));
  const fadeR = Math.max(cfg.fullRadiusM + 0.5, cfg.fadeRadiusM);
  const fullR = Math.max(1, cfg.fullRadiusM);
  const bladeH = Math.max(0.08, cfg.bladeHeightM);
  const reduced = prefersReducedMotion();
  const windAmp = reduced ? 0 : Math.max(0, cfg.windAmpM);
  const windHz = Math.max(0, cfg.windHz);

  const geo = makeBladeGeometry(bladeH);
  const mat = new THREE.MeshStandardMaterial({
    color: CONFIG.groundPaint.grassColor,
    roughness: 0.92,
    metalness: 0,
    side: THREE.DoubleSide,
  });
  const windUniforms = applyBladeWind(mat, windAmp, windHz);
  const mesh = new THREE.InstancedMesh(geo, mat, maxInstances);
  mesh.name = 'nearCover';
  mesh.castShadow = Boolean(cfg.castShadow);
  mesh.receiveShadow = true;
  mesh.frustumCulled = true;
  mesh.userData.skipCameraCollision = true;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.count = 0;
  scene.add(mesh);

  // Pack the 700-cap inside the full radius so feet read; fade band uses leftovers.
  const cell = Math.max(
    0.55,
    Math.sqrt((Math.PI * fullR * fullR) / (maxInstances * 0.9)),
  );

  let lastX = Number.POSITIVE_INFINITY;
  let lastZ = Number.POSITIVE_INFINITY;

  // Hero-independent per-cell data (jitter, density gate, height, yaw, base scale).
  // Cached per sampler identity: terrain is static, so each cell is computed once.
  type CellCover = { x: number; y: number; z: number; yaw: number; base: number } | null;
  let cellCache = new Map<number, CellCover>();
  let cellSampler: HeightSampler | null = null;
  const cellKey = (ix: number, iz: number): number => (ix + 32768) * 65536 + (iz + 32768);

  const cellCover = (ix: number, iz: number, sampler: HeightSampler): CellCover => {
    const key = cellKey(ix, iz);
    const hit = cellCache.get(key);
    if (hit !== undefined) return hit;
    const jx = (hash2(ix, iz) - 0.5) * cell * 0.82;
    const jz = (hash2(ix + 19, iz - 7) - 0.5) * cell * 0.82;
    const x = (ix + 0.5) * cell + jx;
    const z = (iz + 0.5) * cell + jz;
    let value: CellCover = null;
    if (hash2(ix * 3, iz * 5) <= nearCoverDensity(x, z, map)) {
      value = {
        x,
        y: sampler.sampleHeight(x, z),
        z,
        yaw: hash2(ix - 4, iz + 11) * Math.PI * 2,
        base: 0.78 + hash2(ix + 2, iz + 8) * 0.4,
      };
    }
    cellCache.set(key, value);
    return value;
  };

  return {
    update(heroX: number, heroZ: number, sampler: HeightSampler): void {
      // Advance wind every frame even when LOD placement skips.
      windUniforms.uWindTime.value = performance.now() * 0.001;

      const dx = heroX - lastX;
      const dz = heroZ - lastZ;
      if (dx * dx + dz * dz < 0.16 && mesh.count > 0) return;
      lastX = heroX;
      lastZ = heroZ;

      if (sampler !== cellSampler) {
        cellSampler = sampler;
        cellCache = new Map();
      }

      const i0 = Math.round(heroX / cell);
      const j0 = Math.round(heroZ / cell);
      const reach = Math.ceil(fadeR / cell) + 1;
      const array = mesh.instanceMatrix.array as Float32Array;
      const prevCount = mesh.count;

      let placed = 0;
      let changed = false;
      for (let ring = 0; ring <= reach && placed < maxInstances; ring++) {
        for (let ix = i0 - ring; ix <= i0 + ring && placed < maxInstances; ix++) {
          for (let iz = j0 - ring; iz <= j0 + ring && placed < maxInstances; iz++) {
            if (
              ring > 0 &&
              Math.abs(ix - i0) !== ring &&
              Math.abs(iz - j0) !== ring
            ) {
              continue;
            }
            const cover = cellCover(ix, iz, sampler);
            if (!cover) continue;
            const dist = Math.hypot(cover.x - heroX, cover.z - heroZ);
            if (dist > fadeR) continue;

            const fade =
              dist <= fullR ? 1 : 1 - smoothstep(fullR, fadeR, dist);
            if (fade < 0.04) continue;

            const scale = cover.base * (0.35 + 0.65 * fade);
            _dummy.position.set(cover.x, cover.y, cover.z);
            _dummy.rotation.set(0, cover.yaw, 0);
            _dummy.scale.set(scale, scale * (0.85 + fade * 0.15), scale);
            _dummy.updateMatrix();
            // Skip the write when the slot already holds this matrix (no upload needed).
            const off = placed * 16;
            const m = _dummy.matrix.elements;
            for (let k = 0; k < 16; k++) {
              if (array[off + k] !== m[k]) {
                array[off + k] = m[k];
                changed = true;
              }
            }
            placed++;
          }
        }
      }

      if (placed !== prevCount) changed = true;
      mesh.count = placed;
      if (!changed) return;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
    },
  };
}
