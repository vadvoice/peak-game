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

export const FEATURE_PLANNERS: Record<FeatureKind, (spec: MapSpec, rng: Rng) => FeaturePiece[]> = {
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

/** Seeded: the same spec gives the same layers. Each feature type draws from its own stream. */
export function planFeatures(spec: MapSpec): FeatureLayer[] {
  return (Object.keys(FEATURE_PLANNERS) as FeatureKind[]).map((kind, i) => ({
    kind,
    pieces: FEATURE_PLANNERS[kind](spec, rngFor(spec.seed, 500 + i)),
  }));
}
