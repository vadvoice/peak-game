// Meadow: loose patches of grass and bushes in the open. Non-solid: crops and grass are trampled, not walled.
import { CONFIG } from '@peak/game-config';
import { between, mm, pick, pickInt } from '../math';
import type { FeaturePiece, MapSpec, Rng } from '../types';
import { FEATURE_AREA, drawCount, openSpot, regionWeight } from './rules';

export const MEADOW_WEIGHTS: Record<string, number> = { steppe: 1.2, 'forest-steppe': 0.8 };
const PLANTS = ['grass', 'grass_large', 'grass_leafs', 'plant_bush', 'plant_bushLarge'];

export function planMeadow(spec: MapSpec, rng: Rng): FeaturePiece[] {
  const c = CONFIG.missionFeatures.meadow;
  const open = openSpot(spec, c.roadClearM);
  const patches = drawCount(rng, c.count, regionWeight(spec.regionId, MEADOW_WEIGHTS));
  const out: FeaturePiece[] = [];
  for (let k = 0; k < patches; k++) {
    const cx = between(rng, -FEATURE_AREA.halfWidthM, FEATURE_AREA.halfWidthM);
    const cz = between(rng, FEATURE_AREA.minZ, FEATURE_AREA.maxZ);
    const want = pickInt(rng, c.piecesPerPatch[0], c.piecesPerPatch[1]);
    let placed = 0;
    for (let t = 0; t < want * 4 && placed < want; t++) {
      const ang = rng() * Math.PI * 2;
      const r = Math.sqrt(rng()) * c.patchRadiusM;
      const x = mm(cx + Math.cos(ang) * r);
      const z = mm(cz + Math.sin(ang) * r);
      if (!open(x, z)) continue;
      if (out.some((o) => Math.hypot(o.x - x, o.z - z) < c.pieceSpacingM)) continue;
      out.push({ x, z, piece: pick(rng, PLANTS), rotY: mm(rng() * Math.PI * 2) });
      placed += 1;
    }
  }
  return out;
}
