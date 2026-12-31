import * as THREE from 'three';
import { CONFIG, Layers } from '@peak/game-config';
import { groups } from '../physics/layers';
import {
  applyGroundVertexColors,
  createGroundPaintMaterial,
} from './groundPaint';
import { roadWeight, stripCoverageMap, type CoverageMap } from './coverageMap';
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

/** Lumpy slope: fBm bump across a stamp's foot band, zero at the inner and outer edges so the flat top and foot hold. */
function stampBump(x: number, z: number, cx: number, cz: number, innerR: number, outerR: number, amp: number): number {
  const d = Math.hypot(x - cx, z - cz);
  if (d <= innerR || d >= outerR) return 0;
  const t = (d - innerR) / (outerR - innerR);
  return amp * 4 * t * (1 - t) * fbm2(x * 0.09, z * 0.09);
}

/** Axis-aligned corridor flatten (road / fort slab), centred on x = cx. */
function stampCorridor(
  h: number,
  x: number,
  z: number,
  cx: number,
  halfW: number,
  minZ: number,
  maxZ: number,
  feather: number,
  target = 0,
): number {
  if (z < minZ - feather || z > maxZ + feather) return h;
  const ax = Math.abs(x - cx);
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
 * River centreline x at z for the map (strip: east-side meander, avoids the road at x≈0).
 * Shared with riverWater ribbon so XZ stays in the carved cut.
 */
export function riverCenterX(z: number, map: CoverageMap = stripCoverageMap()): number {
  return map.river!.centreline(z);
}

/**
 * River carve into the heightfield (strip: centreline ~x=18–26, z spans most of the strip).
 * No river on the map = no carve.
 */
function riverCarve(x: number, z: number, map: CoverageMap): number {
  const r = map.river;
  if (!r) return 0;
  const center = r.centreline(z);
  const d = Math.abs(x - center);
  const halfW = r.halfWidthM;
  if (d >= halfW * 1.35) return 0;
  const bank = 1 - smoothstep(halfW * 0.35, halfW * 1.35, d);
  // Soft ends so river does not punch strip borders
  const [a, b, c, e] = r.carveFadeZ;
  const along = smoothstep(a, b, z) * (1 - smoothstep(c, e, z));
  let carve = -r.depthM * bank * along;
  // Fords: the bed rises to bank level inside each ford disc (road crossings).
  for (const f of r.fords) {
    const fd = Math.hypot(x - f.x, z - f.z);
    carve *= smoothstep(f.radiusM * 0.45, f.radiusM, fd);
  }
  return carve;
}

/** Causeway weight 0..1: 1 on the segment, feathered to 0 at halfWidth + feather. */
function causewayWeight(c: CoverageMap['causeways'][number], x: number, z: number): number {
  const vx = c.b.x - c.a.x;
  const vz = c.b.z - c.a.z;
  const len2 = vx * vx + vz * vz;
  const t = len2 > 0 ? clamp01(((x - c.a.x) * vx + (z - c.a.z) * vz) / len2) : 0;
  const d = Math.hypot(x - (c.a.x + vx * t), z - (c.a.z + vz * t));
  return 1 - smoothstep(c.halfWidthM, c.halfWidthM + c.featherM, d);
}

/**
 * Moat ring carve. The bed dips to `depthM` along the ring, and eases back up toward the gate
 * sector (`gapRad` from +X), so the causeway crosses on dry ground.
 */
function moatCarve(x: number, z: number, moats: CoverageMap['moats']): number {
  let carve = 0;
  for (const m of moats) {
    const dx = x - m.x;
    const dz = z - m.z;
    const dd = Math.abs(Math.hypot(dx, dz) - m.radiusM);
    if (dd >= m.halfWidthM * 1.35) continue;
    const bank = 1 - smoothstep(m.halfWidthM * 0.35, m.halfWidthM * 1.35, dd);
    // gapRad <= 0 is a closed ring: no gate sector to ease toward (also avoids a zero-width smoothstep).
    const toGate = m.gapRad <= 0 ? 1 : smoothstep(m.gapRad * 0.6, m.gapRad, Math.abs(Math.atan2(dz, dx)));
    carve -= m.depthM * bank * toGate;
  }
  return carve;
}

/** West overlook ridge — south/west of path, readable silhouette. */
function overlookRaise(x: number, z: number, ox: number, oz: number, peak: number): number {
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
  bounds: LandformBounds,
): number {
  const halfW = (bounds.maxX - bounds.minX) * 0.5;
  const minZ = bounds.minZ;
  const maxZ = bounds.maxZ;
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

/** Soft knolls from the map (the strip's three flank knolls; generated maps bring their own). */
function knollSum(x: number, z: number, knolls: CoverageMap['relief']['knolls']): number {
  let sum = 0;
  for (const k of knolls) {
    sum += k.amp * Math.exp(-(((x - k.x) / k.sx) ** 2)) * Math.exp(-(((z - k.z) / k.sz) ** 2));
  }
  return sum;
}

/**
 * The point seen through a site outline: each bearing is scaled so an outline at radius R·scale maps to R.
 * Bearings are unchanged, so the moat's gate sector still reads the same angle.
 */
function warpToRound(x: number, z: number, site: NonNullable<CoverageMap['site']>): { x: number; z: number } {
  const dx = x - site.centre.x;
  const dz = z - site.centre.z;
  const s = site.scale(Math.atan2(dz, dx));
  return { x: site.centre.x + dx / s, z: site.centre.z + dz / s };
}

/**
 * Authored strip height — WORLD-GEN pass order on one chunk:
 * L1 macro rolls → L2 detail fBm + knolls/overlook → L3 river carve → L7 play stamps last.
 */
function authorHeight(x: number, z: number, map: CoverageMap, bounds: LandformBounds): number {
  const rl = map.relief;
  // L1 — macro rolls (combat-cam scale)
  let h =
    rl.rollAmpM *
    Math.sin(x * rl.rollFreqX) *
    Math.cos(z * rl.rollFreqZ);
  h += 0.55 * rl.rollAmpM * Math.sin((x + z) * rl.rollFreqZ * 0.7);
  // L2 — detail fBm + soft knolls + optional overlook ridge
  h += fbm2(x * rl.noiseFreq, z * rl.noiseFreq) * rl.noiseAmpM;
  h += knollSum(x, z, rl.knolls);
  if (rl.overlook) h += overlookRaise(x, z, rl.overlook.x, rl.overlook.z, rl.overlook.peakM);
  // L3 — river carve (dual-sine interim; flow-accumulation is follow-up debt)
  h += riverCarve(x, z, map);

  // L7 — play stamps last: road polyline, then settlement discs and slabs
  h += (0 - h) * roadWeight(map, x, z);
  // A site outline: stamps and the moat measure in the round design, so their rings follow the outline.
  const w = map.site ? warpToRound(x, z, map.site) : { x, z };
  for (const s of map.stamps) {
    h = stampFlat(h, w.x, w.z, s.x, s.z, s.innerM, s.outerM, s.height);
    if (s.bumpM) h += stampBump(w.x, w.z, s.x, s.z, s.innerM, s.outerM, s.bumpM);
  }
  for (const s of map.slabs) {
    h = stampCorridor(h, x, z, s.x, s.halfWidthM, s.minZ, s.maxZ, s.featherM, s.height);
  }
  for (const c of map.causeways) {
    h += (0 - h) * causewayWeight(c, x, z);
  }
  // Moat ring after the stamps, so the castle's flat platform does not fill it back in.
  h += moatCarve(w.x, w.z, map.moats);

  // Hub / fort stamps flatten toward Y=0 and would fill the river channel.
  // Re-carve so the river bed survives play flats (same dual-sine as L3).
  h += riverCarve(x, z, map);

  // Perimeter rim last — mountain walls at the bounds so hero cannot walk into void
  h += edgeRaise(x, z, map.rim.heightM, map.rim.widthM, bounds);
  // A river that runs to the edge is cut through the rim so it stays continuous.
  if (map.river?.throughRim) h += riverCarve(x, z, map);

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
  map: CoverageMap = stripCoverageMap(),
  opts?: { cells?: number; debris?: boolean },
): void {
  const lf = CONFIG.landform;
  const width = bounds.maxX - bounds.minX;
  const length = bounds.maxZ - bounds.minZ;
  const centerX = (bounds.minX + bounds.maxX) * 0.5;
  const centerZ = (bounds.minZ + bounds.maxZ) * 0.5;

  const ncols = opts?.cells ?? lf.cellsX;
  const nrows = opts?.cells ?? lf.cellsZ;
  const nx = ncols + 1;
  const nz = nrows + 1;
  const heights = new Float32Array(nx * nz);

  for (let ix = 0; ix < nx; ix++) {
    const x = bounds.minX + (ix / ncols) * width;
    for (let iz = 0; iz < nz; iz++) {
      const z = bounds.minZ + (iz / nrows) * length;
      // Column-major: col(X) * (nrows+1) + row(Z)
      heights[ix * nz + iz] = authorHeight(x, z, map, bounds);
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
  applyGroundVertexColors(geo, stripSampler ?? positions, map);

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
  body.userData = { name: 'landform' };
  const scale = { x: width, y: 1, z: length };
  world.createCollider(
    RAPIER.ColliderDesc.heightfield(nrows, ncols, heights, scale)
      .setFriction(1)
      .setCollisionGroups(
        groups(
          Layers.GROUND,
          Layers.PLAYER | Layers.DUMMY | Layers.PROP | Layers.ALLY | (opts?.debris ? Layers.DEBRIS : 0),
        ),
      ),
    body,
  );
}
