// Shared placement rules for every feature type. Pure: no three.js, no Rapier, no apps/* imports.
import { CONFIG, MISSION_LIFE } from '@peak/game-config';
import { dist, distPointPolyline } from '../math';
import type { FeaturePiece, MapSpec, Rng, Vec2 } from '../types';

/** Ground cover is walked through: no footprint, so it never blocks and is never blocked. */
const GROUND_COVER = ['crops_', 'grass', 'plant_'];

/** Footprint radius (m) of a placed piece, from CONFIG.missionFeatures.footprintM. Throws on a name it does not know. */
export function radiusOf(piece: string): number {
  const f = CONFIG.missionFeatures.footprintM as Record<string, number>;
  if (piece === 'pond') return CONFIG.missionWater.pond.radiusM;
  if (piece.startsWith('fence_')) return f.fence!;
  if (piece.startsWith('tree_')) return f.tree!;
  if (piece.startsWith('rock_small')) return f.paved!;
  if (piece.startsWith('lily_')) return f.pad!;
  if (piece.startsWith('bridge_')) return f.bridge!;
  if (piece in CONFIG.fauna.species) return f.animal!;
  if (piece in MISSION_LIFE.travellers.heightsM) return piece === 'peddler_cart' ? f.peddler_cart! : f.traveller!;
  if (piece in f) return f[piece]!;
  if (GROUND_COVER.some((p) => piece.startsWith(p))) return 0;
  throw new Error(`radiusOf: no footprint for piece "${piece}"`);
}

/**
 * True when a footprint of `radiusM` at (x, z) keeps `footprintGapM` clear of every solid piece in `list`.
 * A zero radius (ground cover) always fits. Crops count as a keep-out ring (cropKeepOutM), so solids stay out of fields.
 * Callers pass every earlier layer plus their own pieces.
 */
export function clearOf(list: readonly FeaturePiece[], x: number, z: number, radiusM: number): boolean {
  if (radiusM <= 0) return true;
  const gap = CONFIG.missionFeatures.footprintGapM;
  return list.every((o) => {
    const r = o.piece.startsWith('crops_') ? CONFIG.missionFeatures.cropKeepOutM : radiusOf(o.piece);
    return r <= 0 || dist(o, { x, z }) >= radiusM + r + gap;
  });
}

/** Map extent features may fill. Mirrors MAP_AREA in apps/game/src/mission/build/coverageFromSpec.ts ('wild-field'). */
export const FEATURE_AREA = { halfWidthM: 80, minZ: -40, maxZ: 150 };

export type OpenSpot = (x: number, z: number) => boolean;

/**
 * Spot test shared by every feature: inside the map, off the road and the river bed, out of yards and
 * settlements, and clear of every spec point (objects, POI slots, garrison posts, the start).
 * `roadClearM` is the feature's own margin beyond the road's half width.
 */
export function openSpot(spec: MapSpec, roadClearM: number): OpenSpot {
  const cfg = CONFIG.missionFeatures;
  const road = spec.road.points;
  const roadReach = spec.road.halfWidthM + roadClearM;
  const river = spec.river;
  const pois = spec.pois.map((p) => ({ x: p.x, z: p.z, hx: p.footprint.halfXM, hz: p.footprint.halfZM, reach: Math.hypot(p.footprint.halfXM, p.footprint.halfZM) }));
  const points: Vec2[] = [spec.start, ...spec.objects, ...spec.garrison, ...spec.pois.flatMap((p) => p.slots)];
  return (x, z) => {
    if (Math.abs(x) > FEATURE_AREA.halfWidthM || z < FEATURE_AREA.minZ || z > FEATURE_AREA.maxZ) return false;
    const p = { x, z };
    if (distPointPolyline(p, road) < roadReach) return false;
    if (river && distPointPolyline(p, river.centreline) < river.halfWidthM + cfg.riverMarginM) return false;
    for (const q of pois) {
      if (Math.abs(x - q.x) <= q.hx + cfg.yardMarginM && Math.abs(z - q.z) <= q.hz + cfg.yardMarginM) return false;
      if (dist(p, q) < q.reach + cfg.settlementPadM) return false;
    }
    for (const o of points) if (dist(p, o) < cfg.pointClearM) return false;
    return true;
  };
}

/** Region weight for a feature: a missing region weighs 0, so the feature is absent there. */
export function regionWeight(regionId: string, weights: Record<string, number>): number {
  return weights[regionId] ?? 0;
}

/** Draws a count from `range` and scales it by the region weight. */
export function drawCount(rng: Rng, range: readonly [number, number], weight: number): number {
  const n = range[0] + Math.floor(rng() * (range[1] - range[0] + 1));
  return Math.round(n * weight);
}
