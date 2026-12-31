import type { ObjectId } from './index';

/**
 * Tags group library entries by what they are, so composition rules can ask for "a bucket" without naming
 * one id (ADR-007). A tag lists the ids that carry it; an id may carry several tags. Counts in composition
 * rules only look at molecules, so tagging an organism is allowed but does not satisfy a part.
 */
export const OBJECT_TAGS = {
  bucket: ['bucket', 'bucketEmpty', 'bucketWater', 'hub-bucket'],
  'water-bucket': ['bucketWater'],
  seat: ['chair', 'stool'],
  crate: [
    'crate',
    'crateABig',
    'crateASmall',
    'crateBBig',
    'crateBSmall',
    'crateLongA',
    'crateLongB',
    'crateLongC',
    'crateLongEmpty',
    'crateOpen',
    'farmCrateApple',
    'hub-farm-crate-apple',
    'hub-farm-crate-empty',
  ],
  barrel: ['barrel'],
  fruit: ['barrelApples', 'farmCrateApple', 'hub-barrel-apples', 'hub-farm-crate-apple'],
  firewood: ['campfireLogs'],
  fire: ['campfire'],
  anvil: ['anvil'],
  wheelbarrow: ['wheelbarrow'],
  // Planned: no library entry yet (a bush model exists under nature/ but is not an object). Empty until one is added.
  bush: [],
  metal: [],
  workbench: [],
  tools: [],
} satisfies Record<string, readonly ObjectId[]>;

export type ObjectTag = keyof typeof OBJECT_TAGS;
