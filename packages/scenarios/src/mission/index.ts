// Mission layer barrel: data contract, generator and validator. The builder imports from here.
export * from './types';
export { generateMapSpec } from './gen/generate';
export { validateMapSpec, type Failure, type RuleId } from './gen/validate';
export { REGIONS, TEMPLATES, POI_MODULES } from './registry';
export { planFeatures } from './features';
export { moodFor, type Mood } from './features/mood';
export { TRAVELLER_ASSETS } from './features/travellers';
export { WILDLIFE_ASSETS } from './features/wildlife';
