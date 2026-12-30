// Shared placement rules for every feature type. Pure: no three.js, no Rapier, no apps/* imports.
import { CONFIG } from '@peak/game-config';
import { dist, distPointPolyline } from '../math';
import type { MapSpec, Rng, Vec2 } from '../types';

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
