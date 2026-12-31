// Lab layout kinds -> object-library ids. `satisfies Record<…>` makes an unmapped kind a compile error.
import type { ObjectId } from '@peak/game-config';
import type {
  LabDecorKind,
  LabSceneryKind,
  LabShatterPropKind,
  LabToppleKind,
  LabTownBuildingKind,
  LabTownPropKind,
} from '@peak/scenarios';

/** Lab structure pieces placed as collapse structures (names used by the lab's placement code). */
export type LabStructureKind = 'wall' | 'house' | 'home_A' | 'watchtower' | 'citadel' | 'lumbermill' | 'well' | 'market' | 'fence' | 'tent_large';

export const LAB_SHATTER_OBJECT = {
  crate: 'crate',
  barrelApples: 'barrelApples',
  stool: 'stool',
  chair: 'chair',
  table: 'table',
  stall: 'stall',
  stallCart: 'stallCart',
  wagon: 'wagon',
  farmCrateApple: 'farmCrateApple',
  bench: 'bench',
  bucket: 'bucket',
  crateABig: 'crateABig',
  crateASmall: 'crateASmall',
  crateBBig: 'crateBBig',
  crateBSmall: 'crateBSmall',
  crateLongA: 'crateLongA',
  crateOpen: 'crateOpen',
  sack: 'sack',
  pallet: 'pallet',
  wheelbarrow: 'wheelbarrow',
  weaponRack: 'weaponRack',
  ladder: 'ladder',
  bucketEmpty: 'bucketEmpty',
  bucketWater: 'bucketWater',
  bucketArrows: 'bucketArrows',
  tent: 'tent',
  barrel: 'barrel',
  crateLongB: 'crateLongB',
  crateLongC: 'crateLongC',
  crateLongEmpty: 'crateLongEmpty',
  campfireLogs: 'campfireLogs',
  resourceLumber: 'resourceLumber',
  resourceStone: 'resourceStone',
} satisfies Record<LabShatterPropKind, ObjectId>;

/** Fellable trees the lab places, one per oak spot in turn (oak first, then the nine kinds of the tree library). */
export const LAB_TREE_OBJECTS = [
  'oak',
  'tree_thin',
  'tree_cone',
  'tree_fat',
  'tree_tall',
  'tree_simple',
  'tree_detailed',
  'tree_kaykit_a',
  'tree_kaykit_b',
  'tree_kaykit_c',
] as const satisfies readonly ObjectId[];

/** The tree kind for oak spot `i`: the list in turn, so every variant appears once per ten spots. */
export function labTreeKind(i: number): ObjectId {
  return LAB_TREE_OBJECTS[i % LAB_TREE_OBJECTS.length]!;
}

/** Keg: a shatter def with `onBreak: 'keg'`. */
export const LAB_KEG_OBJECT = 'keg' satisfies ObjectId;

export const LAB_DECOR_OBJECT = {
  barrel: 'barrel',
  crate: 'crate',
  bench: 'bench',
  cart: 'stallCart',
  stall: 'stall',
  anvil: 'anvil',
  cow: 'cow',
  horse: 'horse',
  donkey: 'donkey',
  alpaca: 'alpaca',
} satisfies Record<LabDecorKind, ObjectId>;

export const LAB_SCENERY_OBJECT = {
  campfire: 'campfire',
  rock: 'rock',
} satisfies Record<LabSceneryKind, ObjectId>;

/** Scenery campfire logs: non-solid, scaled with the campfire ring. The shatter `campfireLogs` is solid and breakable. */
export const LAB_CAMPFIRE_LOGS_OBJECT = 'campfire-logs-scenery' satisfies ObjectId;

/** Topple ids equal the kind names: the collider row is looked up by id (TOPPLE_COLLIDER). */
export const LAB_TOPPLE_OBJECT = {
  gate: 'gate',
  target: 'target',
  flagBlue: 'flagBlue',
  flagRed: 'flagRed',
} satisfies Record<LabToppleKind, ObjectId>;

/** Town buildings are the non-breakable environment kits (the bare `watchtower`, `well`, `market` ids are the breakable collapse structures). */
export const LAB_TOWN_BUILDING_OBJECT = {
  watchtower: 'town-watchtower',
  well: 'town-well',
  market: 'town-market',
} satisfies Record<LabTownBuildingKind, ObjectId>;

export const LAB_TOWN_PROP_OBJECT = {
  crate: 'crate',
  barrelApples: 'barrelApples',
} satisfies Record<LabTownPropKind, ObjectId>;

export const LAB_STRUCTURE_OBJECT = {
  wall: 'wall',
  house: 'house',
  home_A: 'home_A',
  tent_large: 'tent_large',
  watchtower: 'watchtower',
  citadel: 'citadel',
  lumbermill: 'lumbermill',
  well: 'well',
  market: 'market',
  fence: 'fence',
} satisfies Record<LabStructureKind, ObjectId>;
