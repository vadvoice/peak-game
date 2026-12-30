// Wildlife: herds in the open country, away from the road and every settlement. Static poses, no collider.
import { CONFIG, MISSION_LIFE } from '@peak/game-config';
import { between, mm, pickInt } from '../math';
import type { FeaturePiece, MapSpec, Rng } from '../types';
import { FEATURE_AREA, clearOf, drawCount, openSpot, radiusOf, regionWeight } from './rules';

/** Species keys match CONFIG.fauna.species (heights come from there). Region weight per species. */
export const WILDLIFE_WEIGHTS: Record<string, Record<string, number>> = {
  deer: { steppe: 0.6, 'forest-steppe': 1.2 },
  fox: { steppe: 0.8, 'forest-steppe': 0.8 },
  wolf: { steppe: 0.4, 'forest-steppe': 0.8 },
  cow: { steppe: 1, 'forest-steppe': 0.6 },
  horse: { steppe: 1, 'forest-steppe': 0.4 },
  alpaca: { steppe: 0.5, 'forest-steppe': 0.3 },
  donkey: { steppe: 0.5, 'forest-steppe': 0.3 },
};

/** Species key to a shipped Quaternius file under apps/game/public/models/animals/. */
export const WILDLIFE_ASSETS: Record<string, string> = {
  deer: 'animals/Deer.gltf',
  fox: 'animals/Fox.gltf',
  wolf: 'animals/Wolf.gltf',
  cow: 'animals/Cow.gltf',
  horse: 'animals/Horse.gltf',
  alpaca: 'animals/Alpaca.gltf',
  donkey: 'animals/Donkey.gltf',
};

export function planWildlife(spec: MapSpec, rng: Rng, taken: readonly FeaturePiece[]): FeaturePiece[] {
  const c = MISSION_LIFE.wildlife;
  const open = openSpot(spec, c.roadClearM);
  const out: FeaturePiece[] = [];
  for (const species of Object.keys(WILDLIFE_WEIGHTS)) {
    const herds = drawCount(rng, c.count, regionWeight(spec.regionId, WILDLIFE_WEIGHTS[species]!));
    for (let h = 0; h < herds; h++) {
      const cx = between(rng, -FEATURE_AREA.halfWidthM, FEATURE_AREA.halfWidthM);
      const cz = between(rng, FEATURE_AREA.minZ, FEATURE_AREA.maxZ);
      const want = pickInt(rng, c.groupSize[0], c.groupSize[1]);
      let placed = 0;
      for (let t = 0; t < want * 4 && placed < want; t++) {
        const ang = rng() * Math.PI * 2;
        const r = Math.sqrt(rng()) * c.groupRadiusM;
        const x = mm(cx + Math.cos(ang) * r);
        const z = mm(cz + Math.sin(ang) * r);
        if (!open(x, z)) continue;
        if (out.some((o) => Math.hypot(o.x - x, o.z - z) < CONFIG.missionFeatures.pointClearM)) continue;
        if (!clearOf([...taken, ...out], x, z, radiusOf(species))) continue;
        out.push({ x, z, piece: species, rotY: mm(rng() * Math.PI * 2) });
        placed += 1;
      }
    }
  }
  return out;
}
