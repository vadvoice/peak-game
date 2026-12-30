// Mission layer barrel: data contract, generator and validator. The builder imports from here.
export * from './types';
export { generateMapSpec } from './gen/generate';
export { validateMapSpec, gateBlockers, type Failure, type RuleId } from './gen/validate';
export { REGIONS, TEMPLATES, POI_MODULES } from './registry';
export { planFeatures } from './features';
export { BRIDGE_PIECE, isRoadKind } from './features/roads';
export { moodFor, type Mood } from './features/mood';
export { TRAVELLER_ASSETS } from './features/travellers';
export { pointOnRoute } from './features/routes';
export { WILDLIFE_ASSETS } from './features/wildlife';
export { LANDMARK_ASSETS } from './features/landmarks';
