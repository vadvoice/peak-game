import * as THREE from 'three';
import { CONFIG, Layers } from '@peak/game-config';
import { groups } from '../physics/layers';
import {
  applyGroundVertexColors,
  createGroundPaintMaterial,
} from './groundPaint';
import type { HeightSampler, WorldContext } from './types';

export type LandformBounds = {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
};

/** Flat ground — kept for tests / pre-build fallback. */
export function createFlatHeightSampler(): HeightSampler {
  return {
    sampleHeight(_x: number, _z: number): number {
      return 0;
    },
  };
}

let stripSampler: HeightSampler | null = null;

/** Strip-wide sampler used by distance / midground. Real after `buildLandformChunk`. */
export function getStripHeightSampler(): HeightSampler {
  if (!stripSampler) stripSampler = createFlatHeightSampler();
  return stripSampler;
}

/** Convenience: strip sampler height at (x, z). */
export function sampleHeight(x: number, z: number): number {
  return getStripHeightSampler().sampleHeight(x, z);
}

/** Dynamic capsule center Y: feet on heightfield + half-height + radius. */
export function capsuleCenterYFromHeightfield(
  x: number,
  z: number,
  capsuleHalfHeight: number,
  capsuleRadius: number,
): number {
  return (
    sampleHeight(x, z) + capsuleHalfHeight + capsuleRadius
  );
}

function clamp01(t: number): number {
  return t < 0 ? 0 : t > 1 ? 1 : t;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/** Deterministic 2D hash → [0, 1). */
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
    sum += amp * (valueNoise2(x * freq, z * freq) * 2 - 1);
    norm += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return sum / norm;
}

/** Soft flatten toward `target` inside radius (m); outer feather. */
function stampFlat(
  h: number,
  x: number,
  z: number,
  cx: number,
  cz: number,
  innerR: number,
  outerR: number,
  target = 0,
): number {
  const d = Math.hypot(x - cx, z - cz);
  if (d >= outerR) return h;
  const w = 1 - smoothstep(innerR, outerR, d);
  return h + (target - h) * w;
}

/** Axis-aligned corridor flatten (path / fort slab). */
function stampCorridor(
  h: number,
  x: number,
  z: number,
  halfW: number,
  minZ: number,
  maxZ: number,
  feather: number,
  target = 0,
): number {
  if (z < minZ - feather || z > maxZ + feather) return h;
  const ax = Math.abs(x);
  const edgeX = halfW + feather;
  if (ax >= edgeX) return h;
  const wx = 1 - smoothstep(halfW, edgeX, ax);
  const wz =
    z < minZ
      ? 1 - smoothstep(minZ - feather, minZ, z)
      : z > maxZ
        ? 1 - smoothstep(maxZ, maxZ + feather, z)
        : 1;
  const w = wx * wz;
  return h + (target - h) * w;
}

/**
 * East-side meander centerline (avoids combat path at x≈0).
 * Shared with riverWater ribbon so XZ stays in the carved cut.
 */
export function riverCenterX(z: number): number {
  return (
    20 +
    5.5 * Math.sin((z - 10) * 0.055) +
    2.2 * Math.sin((z + 40) * 0.12)
  );
}

/**
 * East-side river carve into the heightfield.
 * Centerline ~x=18–26; z spans most of the strip.
 */
function riverCarve(x: number, z: number, depth: number, halfW: number): number {
  const center = riverCenterX(z);
  const d = Math.abs(x - center);
  if (d >= halfW * 1.35) return 0;
  const bank = 1 - smoothstep(halfW * 0.35, halfW * 1.35, d);
  // Soft ends so river does not punch strip borders
  const along = smoothstep(-65, -55, z) * (1 - smoothstep(70, 82, z));
  return -depth * bank * along;
}

/** West overlook ridge — south/west of path, readable silhouette. */
function overlookRaise(x: number, z: number, peak: number): number {
  const { x: ox, z: oz } = CONFIG.landform.aps.overlook;
  // Ridge spine around forced overlook AP; Z falloff ~±26 m
  const localZ = (z - oz) / 26;
  const along = Math.exp(-localZ * localZ);
  const lateral = Math.exp(-(((x - ox) / 9) ** 2));
  // Keep clear of path (x near 0) and hub clearing
  const pathGuard = smoothstep(6, 14, -x);
  const hubGuard = 1 - smoothstep(38, 48, z);
  return peak * along * lateral * pathGuard * hubGuard;
}

/**
 * Perimeter mountain rim inside the strip AABB.
 * Applied after play stamps so hub/fort/path stay flat while edges rise into walls.
 */
function edgeRaise(
  x: number,
  z: number,
  peak: number,
  width: number,
): number {
  const lf = CONFIG.landform;
  const halfW = lf.stripWidthM * 0.5;
  const halfL = lf.stripLengthM * 0.5;
  const minZ = lf.stripCenterZ - halfL;
  const maxZ = lf.stripCenterZ + halfL;
  const dEdge = Math.min(halfW - Math.abs(x), z - minZ, maxZ - z);
  if (dEdge >= width) return 0;
  const t = 1 - smoothstep(0, width, Math.max(0, dEdge));
  // Jagged mountain silhouette along the rim
  const jagged =
    0.55 +
    0.45 *
      (0.5 +
        0.5 * Math.sin(x * 0.31 + z * 0.17) * Math.cos(x * 0.09 - z * 0.22));
  return peak * t * t * jagged;
}

/** Soft mid-strip knolls so approach/east flanks undulate (not only west overlook). */
function approachKnolls(x: number, z: number): number {
  // East flank between path and river
  const east =
    1.6 *
    Math.exp(-(((x - 11) / 5.5) ** 2)) *
    Math.exp(-(((z - 8) / 22) ** 2));
  // West mid approach (before overlook spine)
  const west =
    1.35 *
    Math.exp(-(((x + 14) / 6) ** 2)) *
    Math.exp(-(((z - 5) / 18) ** 2));
  // South of fort: low hinterland roll
  const south =
    1.1 *
    Math.exp(-(((x - 8) / 10) ** 2)) *
    Math.exp(-(((z + 48) / 16) ** 2));
  return east + west + south;
}

/**
 * Authored strip height — WORLD-GEN pass order on one chunk:
 * L1 macro rolls → L2 detail fBm + knolls/overlook → L3 river carve → L7 play stamps last.
 */
function authorHeight(x: number, z: number): number {
  const lf = CONFIG.landform;
  // L1 — macro rolls (combat-cam scale)
  let h =
    lf.rollAmpM *
    Math.sin(x * lf.rollFreqX) *
    Math.cos(z * lf.rollFreqZ);
  h += 0.55 * lf.rollAmpM * Math.sin((x + z) * lf.rollFreqZ * 0.7);
  // L2 — detail fBm + soft knolls + overlook ridge
  h += fbm2(x * lf.noiseFreq, z * lf.noiseFreq) * lf.noiseAmpM;
  h += approachKnolls(x, z);
  h += overlookRaise(x, z, lf.overlookHeightM);
  // L3 — river carve (dual-sine interim; flow-accumulation is follow-up debt)
  h += riverCarve(x, z, lf.riverDepthM, lf.riverHalfWidthM);

  // L7 — play stamps last (forced AP overrides + path corridor)
  const { hireHub, fortYard } = lf.aps;
  h = stampCorridor(
    h,
    x,
    z,
    lf.pathHalfWidthM,
    lf.pathMinZ,
    lf.pathMaxZ,
    lf.pathFeatherM,
    0,
  );
  h = stampFlat(
    h,
    x,
    z,
    hireHub.x,
    hireHub.z,
    lf.hubStampInnerM,
    lf.hubStampOuterM,
    0,
  );
  h = stampFlat(
    h,
    x,
    z,
    fortYard.x,
    fortYard.z,
    lf.fortStampInnerM,
    lf.fortStampOuterM,
    0,
  );
  // Fort approach slab widen (gate choke)
  h = stampCorridor(h, x, z, 9, -40, -16, 3.5, 0);

  // Hub / fort stamps flatten toward Y=0 and would fill the east channel.
  // Re-carve so the river bed survives play flats (same dual-sine as L3).
  h += riverCarve(x, z, lf.riverDepthM, lf.riverHalfWidthM);

  // Perimeter rim last — mountain walls at strip AABB so hero cannot walk into void
  h += edgeRaise(x, z, lf.edgeRaiseHeightM, lf.edgeRaiseWidthM);

  return h;
}

function createGridSampler(
  heights: Float32Array,
  ncols: number,
  nrows: number,
  width: number,
  length: number,
  centerX: number,
  centerZ: number,
): HeightSampler {
  const nz = nrows + 1;

  return {
    sampleHeight(x: number, z: number): number {
      const u = (x - centerX) / width + 0.5;
      const v = (z - centerZ) / length + 0.5;
      if (u < 0 || u > 1 || v < 0 || v > 1) {
        // Outside strip: clamp to edge sample (proxy / distance may query near edge)
        const cu = clamp01(u);
        const cv = clamp01(v);
        const ix = Math.round(cu * ncols);
        const iz = Math.round(cv * nrows);
        return heights[ix * nz + iz]!;
      }
      const fx = u * ncols;
      const fz = v * nrows;
      const x0 = Math.floor(fx);
      const z0 = Math.floor(fz);
      const x1 = Math.min(x0 + 1, ncols);
      const z1 = Math.min(z0 + 1, nrows);
      const tx = fx - x0;
      const tz = fz - z0;
      const h00 = heights[x0 * nz + z0]!;
      const h10 = heights[x1 * nz + z0]!;
      const h01 = heights[x0 * nz + z1]!;
      const h11 = heights[x1 * nz + z1]!;
      const hx0 = h00 + (h10 - h00) * tx;
      const hx1 = h01 + (h11 - h01) * tx;
      return hx0 + (hx1 - hx0) * tz;
    },
  };
}

/**
 * Build playable landform for a chunk AABB: visual heightfield + Rapier heightfield
 * from the same height samples, then publish the strip HeightSampler.
 */
export function buildLandformChunk(
  ctx: WorldContext,
  bounds: LandformBounds,
): void {
  const lf = CONFIG.landform;
  const width = bounds.maxX - bounds.minX;
  const length = bounds.maxZ - bounds.minZ;
  const centerX = (bounds.minX + bounds.maxX) * 0.5;
  const centerZ = (bounds.minZ + bounds.maxZ) * 0.5;

  const ncols = lf.cellsX;
  const nrows = lf.cellsZ;
  const nx = ncols + 1;
  const nz = nrows + 1;
  const heights = new Float32Array(nx * nz);

  for (let ix = 0; ix < nx; ix++) {
    const x = bounds.minX + (ix / ncols) * width;
    for (let iz = 0; iz < nz; iz++) {
      const z = bounds.minZ + (iz / nrows) * length;
      // Column-major: col(X) * (nrows+1) + row(Z)
      heights[ix * nz + iz] = authorHeight(x, z);
    }
  }

  stripSampler = createGridSampler(
    heights,
    ncols,
    nrows,
    width,
    length,
    centerX,
    centerZ,
  );

  // Visual mesh — same samples / layout as Rapier
  const positions = new Float32Array(nx * nz * 3);
  const indices = new Uint32Array(ncols * nrows * 6);

  for (let ix = 0; ix < nx; ix++) {
    const x = bounds.minX + (ix / ncols) * width;
    for (let iz = 0; iz < nz; iz++) {
      const z = bounds.minZ + (iz / nrows) * length;
      const vi = ix * nz + iz;
      const y = heights[vi]!;
      const o = vi * 3;
      positions[o] = x;
      positions[o + 1] = y;
      positions[o + 2] = z;
    }
  }

  let tri = 0;
  for (let ix = 0; ix < ncols; ix++) {
    for (let iz = 0; iz < nrows; iz++) {
      const a = ix * nz + iz;
      const b = (ix + 1) * nz + iz;
      const c = ix * nz + (iz + 1);
      const d = (ix + 1) * nz + (iz + 1);
      indices[tri++] = a;
      indices[tri++] = c;
      indices[tri++] = b;
      indices[tri++] = b;
      indices[tri++] = c;
      indices[tri++] = d;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeVertexNormals();
  applyGroundVertexColors(geo, stripSampler ?? positions);

  const mesh = new THREE.Mesh(geo, createGroundPaintMaterial());
  mesh.receiveShadow = true;
  mesh.name = 'landform-strip';
  ctx.scene.add(mesh);

  // Rapier heightfield: nrows/ncols = cell counts; heights = (nrows+1)*(ncols+1)
  // scale.y = 1: height samples are absolute meters (matches visual mesh).
  const { rapier: RAPIER, world } = ctx.physics;
  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.fixed().setTranslation(centerX, 0, centerZ),
  );
  const scale = { x: width, y: 1, z: length };
  world.createCollider(
    RAPIER.ColliderDesc.heightfield(nrows, ncols, heights, scale)
      .setFriction(1)
      .setCollisionGroups(
        groups(
          Layers.GROUND,
          Layers.PLAYER | Layers.DUMMY | Layers.PROP | Layers.ALLY,
        ),
      ),
    body,
  );
}
