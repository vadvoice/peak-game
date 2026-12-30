// Density-driven grass, tree and rock placement for generated maps. Pure (no three.js), so the
// check script runs the same planner. The strip keeps its hand lists and fixed counts (densities null).
import { CONFIG } from '@peak/game-config';
import { riverDistX, roadWeight, wildnessOn, type CoverageMap } from './coverageMap';
import { blocksPathCorridorOn, blocksPlayCorridorOn, roadDistance } from './playCorridor';

export type CoverClass = 'grass' | 'tree' | 'rock';
export type PlantPoint = { x: number; z: number; rotY: number };

export function coverArea(map: CoverageMap): number {
  const b = map.bounds;
  return (b.maxX - b.minX) * (b.maxZ - b.minZ);
}

/** Wanted count of a class for the whole map: density × area. Needs `map.densities`. */
export function coverTarget(map: CoverageMap, cls: CoverClass): number {
  const d = map.densities;
  if (!d) throw new Error('coverTarget: map has no densities (strip uses fixed counts)');
  const per = cls === 'grass' ? d.grassPerAreaM2 : cls === 'tree' ? d.treePerAreaM2 : d.rockPerAreaM2;
  return Math.round(per * coverArea(map));
}

/** Within the river channel, a settlement's clear radius, or on the road (class-specific margin). */
function coverBlocked(map: CoverageMap, x: number, z: number, cls: CoverClass): boolean {
  const cfg = CONFIG.generatedCover;
  const river = map.river;
  if (river && riverDistX(map, x, z) < river.halfWidthM * 1.05) return true;
  for (const s of map.settlements) {
    if (Math.hypot(x - s.x, z - s.z) < s.radiusM * cfg.settlementClearFactor) return true;
  }
  if (cls === 'grass') return blocksPathCorridorOn(map, x, z);
  return blocksPlayCorridorOn(map, x, z) || roadDistance(map, x, z) < map.road.halfWidthM + cfg.treeRoadClearM;
}

/** Bank band the strip's bank cover uses (near the water, inside the bank z range). */
function onBankBand(map: CoverageMap, x: number, z: number): boolean {
  const r = map.river;
  if (!r) return false;
  const d = Math.abs(x - r.centreline(z));
  const h = r.halfWidthM;
  return d > h * 0.9 && d < h * 2.4 && z > r.bankZ[0] && z < r.bankZ[1];
}

/**
 * Rejection-samples up to `count` plant points over the map. Wild ground is accepted more often than
 * ground near settlements; trees and rocks always keep the river bank band. Deterministic for a given rand.
 */
export function planCover(map: CoverageMap, cls: CoverClass, count: number, rand: () => number): PlantPoint[] {
  const cfg = CONFIG.generatedCover;
  const b = map.bounds;
  const floor = cls === 'grass' ? cfg.grassMinAccept : cls === 'tree' ? cfg.treeMinAccept : cfg.rockMinAccept;
  const out: PlantPoint[] = [];
  const maxAttempts = count * cfg.attemptsPerCount;
  for (let a = 0; out.length < count && a < maxAttempts; a++) {
    let x: number;
    let z: number;
    if (cls !== 'grass' && map.river && rand() < cfg.bankShare) {
      const r = map.river;
      z = r.bankZ[0] + rand() * (r.bankZ[1] - r.bankZ[0]);
      const side = rand() < 0.5 ? -1 : 1;
      x = r.centreline(z) + side * r.halfWidthM * (cfg.bankInnerRatio + rand() * cfg.bankSpanRatio);
    } else {
      x = b.minX + rand() * (b.maxX - b.minX);
      z = b.minZ + rand() * (b.maxZ - b.minZ);
    }
    if (coverBlocked(map, x, z, cls)) continue;
    const bank = cls !== 'grass' && onBankBand(map, x, z);
    if (!bank && rand() > floor + (1 - floor) * wildnessOn(map, x, z)) continue;
    if (cls === 'tree' && out.some((p) => Math.hypot(p.x - x, p.z - z) < cfg.treeSpacingM)) continue;
    out.push({ x, z, rotY: rand() * Math.PI * 2 });
  }
  if (cls === 'grass') fillBareGrass(map, out, rand);
  return out;
}

/**
 * Grass fill pass: every grid cell (the cover rule's grid) with no grass within bareRadiusM gets one
 * plant, drawn inside that radius and kept off blocked ground. The acceptance floor thins wild ground
 * by chance; this closes the gaps without raising the density. Cells with no open ground stay bare.
 */
function fillBareGrass(map: CoverageMap, out: PlantPoint[], rand: () => number): void {
  const cfg = CONFIG.generatedCover;
  const b = map.bounds;
  const reach = cfg.bareRadiusM - 1;
  for (let cx = b.minX + cfg.bareCellM / 2; cx < b.maxX; cx += cfg.bareCellM) {
    for (let cz = b.minZ + cfg.bareCellM / 2; cz < b.maxZ; cz += cfg.bareCellM) {
      if (out.some((p) => Math.hypot(p.x - cx, p.z - cz) < cfg.bareRadiusM)) continue;
      for (let a = 0; a < cfg.bareFillAttempts; a++) {
        const ang = rand() * Math.PI * 2;
        const r = reach * Math.sqrt(rand());
        const x = cx + Math.cos(ang) * r;
        const z = cz + Math.sin(ang) * r;
        if (coverBlocked(map, x, z, 'grass')) continue;
        out.push({ x, z, rotY: rand() * Math.PI * 2 });
        break;
      }
    }
  }
}

/** Road verge piece: a fence run (long axis along the road) or a barrel or crate. */
export type VergePiece =
  | { kind: 'fence'; x: number; z: number; rotY: number; low: boolean }
  | { kind: 'barrel' | 'crate'; x: number; z: number; rotY: number };

/** rotY that lays a piece's long (local X) axis along the road segment nearest (x, z). */
function roadRotYAt(map: CoverageMap, x: number, z: number): number {
  const p = map.road.points;
  let best = Infinity;
  let rot = 0;
  for (let i = 0; i + 1 < p.length; i++) {
    const a = p[i]!;
    const b = p[i + 1]!;
    const vx = b.x - a.x;
    const vz = b.z - a.z;
    const len2 = vx * vx + vz * vz;
    const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - a.x) * vx + (z - a.z) * vz) / len2)) : 0;
    const d = Math.hypot(x - (a.x + vx * t), z - (a.z + vz * t));
    if (d < best) {
      best = d;
      // Ry(θ) maps local +X to (cos θ, 0, -sin θ); solve for the segment direction.
      const len = Math.sqrt(len2) || 1;
      rot = Math.atan2(-vz / len, vx / len);
    }
  }
  return rot;
}

/** Distance from (x, z) to the segment a→b. */
function segmentDistance(a: { x: number; z: number }, b: { x: number; z: number }, x: number, z: number): number {
  const vx = b.x - a.x;
  const vz = b.z - a.z;
  const len2 = vx * vx + vz * vz;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - a.x) * vx + (z - a.z) * vz) / len2)) : 0;
  return Math.hypot(x - (a.x + vx * t), z - (a.z + vz * t));
}

/**
 * Road verge fences and clutter near settlements, by density: per settlement, pieces per m² of its
 * reach disc, placed in the band just beyond the road feather (never on the road, never in the river).
 * Pure: the caller supplies `rand` (seeded). Deterministic for a given rand.
 */
export function planVerge(map: CoverageMap, rand: () => number): VergePiece[] {
  const cfg = CONFIG.generatedCover;
  const out: VergePiece[] = [];
  const reachBand = map.road.halfWidthM + map.road.featherM + cfg.vergeBandM;
  const first = map.road.points[0];
  const last = map.road.points[map.road.points.length - 1];
  for (const s of map.settlements) {
    const reach = s.radiusM * cfg.vergeReachFactor;
    const count = Math.round(cfg.vergePerAreaM2 * Math.PI * reach * reach);
    let placed = 0;
    for (let a = 0; placed < count && a < count * cfg.attemptsPerCount; a++) {
      const ang = rand() * Math.PI * 2;
      const r = reach * Math.sqrt(rand());
      const x = s.x + Math.cos(ang) * r;
      const z = s.z + Math.sin(ang) * r;
      // Distance, not roadWeight alone: roadWeight is 0 past a road end, where the road can still be near.
      const d = roadDistance(map, x, z);
      if (roadWeight(map, x, z) > 0 || d < map.road.halfWidthM + map.road.featherM || d > reachBand) continue;
      if (map.river && riverDistX(map, x, z) < map.river.halfWidthM * 1.05) continue;
      // A fort's flat yard and its gate stay open: a rail or crate there walls the gate off (validated in check-mission-spec).
      if (map.stamps.some((st) => st.kind === 'fort' && Math.hypot(x - st.x, z - st.z) < st.innerM)) continue;
      // The walker's line from the road's start to its end (the gate) stays clear: verge rails there trap the hero.
      if (first && last && segmentDistance(first, last, x, z) < cfg.vergeWalkClearM) continue;
      // Pieces keep a minimum spacing, so no two form a rail corner or a crowded pair.
      if (out.some((p) => Math.hypot(p.x - x, p.z - z) < cfg.vergeMinSpacingM)) continue;
      placed += 1;
      if (rand() < cfg.vergeFenceShare) {
        const rotY = roadRotYAt(map, x, z) + (rand() - 0.5) * 0.1;
        out.push({ kind: 'fence', x, z, rotY, low: rand() < 0.5 });
      } else {
        out.push({ kind: rand() < 0.5 ? 'barrel' : 'crate', x, z, rotY: rand() * Math.PI * 2 });
      }
    }
  }
  return out;
}
