// Feature registry: one planner per feature type. Add a type by adding its file and one line here.
import { rngFor } from '../math';
import type { FeatureKind, FeatureLayer, FeaturePiece, MapSpec, Rng } from '../types';
import { planAbandonedCamp, planBurial, planRuin } from './landmarks';
import { planFarmland } from './farmland';
import { planForest } from './forest';
import { planMeadow } from './meadow';
import { planTravellers } from './travellers';
import { planWildlife } from './wildlife';
import { planBridges, planPaved, planSignposts } from './roads';
import { planMarshes, planPonds } from './water';

/** `taken` = every piece of the layers planned before this one. A planner keeps clear of them (rules.ts clearOf). */
export type FeaturePlanner = (spec: MapSpec, rng: Rng, taken: readonly FeaturePiece[]) => FeaturePiece[];

export const FEATURE_PLANNERS: Record<FeatureKind, FeaturePlanner> = {
  farmland: planFarmland,
  forest: planForest,
  meadow: planMeadow,
  travellers: planTravellers,
  wildlife: planWildlife,
  burial: planBurial,
  ruin: planRuin,
  abandoned_camp: planAbandonedCamp,
  bridge: planBridges,
  signpost: planSignposts,
  paved: planPaved,
  pond: planPonds,
  marsh: planMarshes,
};

/**
 * Seeded: the same spec gives the same layers. Each feature type draws from its own stream. Layers plan in
 * registry order, so a later layer keeps clear of every earlier one (no two pieces overlap across layers).
 */
export function planFeatures(spec: MapSpec): FeatureLayer[] {
  const layers: FeatureLayer[] = [];
  (Object.keys(FEATURE_PLANNERS) as FeatureKind[]).forEach((kind, i) => {
    const taken = layers.flatMap((l) => l.pieces);
    layers.push({ kind, pieces: FEATURE_PLANNERS[kind](spec, rngFor(spec.seed, 500 + i), taken) });
  });
  return layers;
}
