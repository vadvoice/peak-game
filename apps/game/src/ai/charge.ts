import { CONFIG } from '@peak/game-config';

export type TargetPos = { x: number; y: number; z: number };

/** Nearest dummy-cluster centroid within chargeClusterRadius of `from`. */
export function nearestClusterCentroid(
  from: TargetPos,
  targets: TargetPos[],
  clusterRadius: number = CONFIG.party.chargeClusterRadius,
): TargetPos | null {
  if (targets.length === 0) return null;

  let nearest: TargetPos | null = null;
  let nearestDist = Infinity;
  for (const t of targets) {
    const d = Math.hypot(t.x - from.x, t.z - from.z);
    if (d < nearestDist) {
      nearestDist = d;
      nearest = t;
    }
  }
  if (!nearest) return null;

  let sx = 0;
  let sy = 0;
  let sz = 0;
  let n = 0;
  for (const t of targets) {
    const d = Math.hypot(t.x - nearest.x, t.z - nearest.z);
    if (d <= clusterRadius) {
      sx += t.x;
      sy += t.y;
      sz += t.z;
      n += 1;
    }
  }
  if (n === 0) return nearest;
  return { x: sx / n, y: sy / n, z: sz / n };
}
