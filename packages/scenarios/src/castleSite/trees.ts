// Breakable castle trees (the lab's oaks): evenly spaced rings around the castle centre, skipping the road, the
// village and the castle pieces. Pure math; the planner appends these to the lab's `oaks` list (breakable fell-trees).
import { CONFIG } from '@peak/game-config';
import type { LabPoint } from '../lab';
import { siteScale } from './siteShape';

/** Breakable trees beside the castle road: a column on each side of the road, from fromM to toM. */
export function roadsideTreePoints(centre: LabPoint, avoid: readonly LabPoint[]): LabPoint[] {
  const cfg = CONFIG.castleSite.roadside;
  const clear = CONFIG.castleSite.trees.clearM;
  const out: LabPoint[] = [];
  for (let r = cfg.fromM; r <= cfg.toM; r += cfg.treeStepM) {
    for (const side of [-1, 1]) {
      const x = centre.x + side * cfg.offsetM;
      const z = centre.z + r;
      if (avoid.some((a) => Math.hypot(a.x - x, a.z - z) < clear)) continue;
      out.push({ x, z, rotY: r * 0.37 });
    }
  }
  return out;
}

/**
 * Tree points on each configured ring. Each ring's count is spread evenly around the full circle, starting at a
 * ring-dependent angle so the rings do not line up. A point is dropped when it is within `clearM` of any `avoid`
 * point, in the moat band, or on the castle road (keep-clear half width, between the road's inner and outer ends).
 */
export function castleTreePoints(centre: LabPoint, avoid: readonly LabPoint[]): LabPoint[] {
  const cfg = CONFIG.castleSite.trees;
  const road = CONFIG.castleSite.road;
  const roadHalfW = road.halfWidthM + road.keepClearM;
  const out: LabPoint[] = [];
  for (const ring of cfg.rings) {
    const offset = ring.radiusM * 0.013;
    for (let i = 0; i < ring.count; i++) {
      const theta = offset + (2 * Math.PI * i) / ring.count;
      const x = centre.x + ring.radiusM * Math.cos(theta);
      const z = centre.z + ring.radiusM * Math.sin(theta);
      const onRoad = Math.abs(x - centre.x) < roadHalfW && z >= centre.z + road.innerM && z <= centre.z + road.outerM;
      if (onRoad) continue;
      // Trees keep out of the moat water (and its keep-clear margin) at every bearing.
      const dc = Math.hypot(x - centre.x, z - centre.z);
      const k = siteScale(theta);
      const m = CONFIG.castleSite.moat;
      const margin = CONFIG.castleSite.keepClear.moatMarginM;
      if (dc > (m.radiusM - m.halfWidthM - margin) * k && dc < (m.radiusM + m.halfWidthM + margin) * k) continue;
      if (avoid.some((a) => Math.hypot(a.x - x, a.z - z) < cfg.clearM)) continue;
      out.push({ x, z, rotY: theta });
    }
  }
  return out;
}
