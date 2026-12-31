// Watch towers flanking the castle road (settlement-build-rules.md, Castle siting): two towers, midway between the
// bridge start and the palisade gate, either side of the road. Pure math: the lab only reads the two points.
import { CONFIG } from '@peak/game-config';
import type { LabPoint } from '../lab';
import { PALISADE_BRIDGE_BEARING } from './palisade';

/**
 * Two watch-tower points for a castle at `centre`: on the bridge bearing, at the midpoint between the bridge start
 * and the palisade radius, spaced `watchTowers.spacingM` apart across the road.
 */
export function watchTowerPoints(centre: LabPoint): LabPoint[] {
  const s = CONFIG.castleSite;
  const r = (s.bridgeStartM + s.palisade.radiusM) / 2;
  const cx = centre.x;
  const cz = centre.z + r * Math.sin(PALISADE_BRIDGE_BEARING);
  const half = s.watchTowers.spacingM / 2;
  return [
    { x: cx - half, z: cz },
    { x: cx + half, z: cz },
  ];
}
