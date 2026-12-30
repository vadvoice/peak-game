// Forest: tree clusters in the wild, some around an open clearing. Trees stand on the solid layer.
import { CONFIG } from '@peak/game-config';
import { between, mm, pick, pickInt } from '../math';
import type { FeaturePiece, MapSpec, Rng } from '../types';
import { FEATURE_AREA, clearOf, drawCount, openSpot, regionWeight } from './rules';

export const FOREST_WEIGHTS: Record<string, number> = { steppe: 0.5, 'forest-steppe': 1 };
const TREES = [
  'tree_oak_fall',
  'tree_thin_fall',
  'tree_cone_fall',
  'tree_fat_fall',
  'tree_tall_fall',
  'tree_simple_fall',
  'tree_detailed_fall',
];

export function planForest(spec: MapSpec, rng: Rng, taken: readonly FeaturePiece[]): FeaturePiece[] {
  const c = CONFIG.missionFeatures.forest;
  const open = openSpot(spec, c.roadClearM);
  const clusters = drawCount(rng, c.count, regionWeight(spec.regionId, FOREST_WEIGHTS));
  const out: FeaturePiece[] = [];
  for (let k = 0; k < clusters; k++) {
    const cx = between(rng, -FEATURE_AREA.halfWidthM, FEATURE_AREA.halfWidthM);
    const cz = between(rng, FEATURE_AREA.minZ, FEATURE_AREA.maxZ);
    // A clearing leaves the centre empty: trees start at its radius, the cluster ends at its own.
    const inner = rng() < c.clearingChance ? c.clearingRadiusM : 0;
    const want = pickInt(rng, c.treesPerCluster[0], c.treesPerCluster[1]);
    let placed = 0;
    for (let t = 0; t < want * 4 && placed < want; t++) {
      const ang = rng() * Math.PI * 2;
      const r = Math.sqrt(inner * inner + rng() * (c.clusterRadiusM * c.clusterRadiusM - inner * inner));
      const x = mm(cx + Math.cos(ang) * r);
      const z = mm(cz + Math.sin(ang) * r);
      if (!open(x, z)) continue;
      if (out.some((o) => Math.hypot(o.x - x, o.z - z) < c.treeSpacingM)) continue;
      if (!clearOf([...taken, ...out], x, z, CONFIG.missionFeatures.footprintM.tree)) continue;
      out.push({ x, z, piece: pick(rng, TREES), rotY: mm(rng() * Math.PI * 2) });
      placed += 1;
    }
  }
  return out;
}
