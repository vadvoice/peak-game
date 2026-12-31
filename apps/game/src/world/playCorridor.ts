import {
  CONFIG,
  blocksPathCorridor as blocksPathCorridorConfig,
  blocksPlayCorridor as blocksPlayCorridorConfig,
  distPOI as distPOIConfig,
  wildness as wildnessConfig,
} from '@peak/game-config';

import { inCastleClear } from '../castle/castleLayout';
import { stripCoverageMap, type CoverageMap } from './coverageMap';

const landform = () => CONFIG.landform;

/** @see packages/game-config/src/faunaPlacement.ts */
export function blocksPlayCorridor(x: number, z: number): boolean {
  return blocksPlayCorridorConfig(x, z, landform());
}

/**
 * Clearing for a map's foliage and paint. The castle's clear disc is strip-only: a generated
 * mission map keeps its own clearing and does not inherit strip coordinates.
 */
export function blocksPlayCorridorFor(map: CoverageMap, x: number, z: number): boolean {
  return blocksPlayCorridor(x, z) || (map === stripCoverageMap() && inCastleClear(x, z));
}

export function blocksPathCorridor(x: number, z: number): boolean {
  return blocksPathCorridorConfig(x, z, landform());
}

export function distPOI(x: number, z: number): number {
  return distPOIConfig(x, z, landform());
}

export function wildness(x: number, z: number): number {
  return wildnessConfig(x, z, landform());
}
/**
 * Map-driven blocking for generated maps: the road polyline (plus its clearance) and the
 * settlement stamps block. The strip keeps `blocksPlayCorridor` above (CONFIG, unchanged).
 */
export function blocksPathCorridorOn(map: CoverageMap, x: number, z: number): boolean {
  return roadDistance(map, x, z) < map.road.halfWidthM + ROAD_CLEAR_M;
}

export function blocksPlayCorridorOn(map: CoverageMap, x: number, z: number): boolean {
  if (blocksPathCorridorOn(map, x, z)) return true;
  for (const s of map.stamps) {
    if (Math.hypot(x - s.x, z - s.z) < s.innerM) return true;
  }
  return false;
}

/** Clear space beyond the road edge (same margin as the strip's `pathClear`). */
const ROAD_CLEAR_M = 1.1;

export function roadDistance(map: CoverageMap, x: number, z: number): number {
  const p = map.road.points;
  let d = Infinity;
  for (let i = 0; i + 1 < p.length; i++) {
    const a = p[i]!;
    const b = p[i + 1]!;
    const vx = b.x - a.x;
    const vz = b.z - a.z;
    const len2 = vx * vx + vz * vz;
    const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - a.x) * vx + (z - a.z) * vz) / len2)) : 0;
    d = Math.min(d, Math.hypot(x - (a.x + vx * t), z - (a.z + vz * t)));
  }
  return d;
}
