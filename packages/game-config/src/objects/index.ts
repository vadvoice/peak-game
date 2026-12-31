import type { ObjectDef } from './types';
import { SHATTER_OBJECTS } from './shatter';
import { SCENERY_OBJECTS } from './scenery';
import { STRUCTURE_OBJECTS } from './structures';
import { STRIP_HUB_OBJECTS } from './strip-hub';
import { STRIP_FORT_OBJECTS } from './strip-fort';
import { STRIP_NATURE_OBJECTS } from './strip-nature';

export type { BreakageSpec, HeightSpec, ObjectDef } from './types';
export { objectDefProblems, assertObjectLibrary } from './validate';
export { OBJECT_TAGS, type ObjectTag } from './tags';
export { COMPOSITIONS, RELATION_M, compositionProblems, compositionGaps, type Composition, type PartRule } from './compositions';

/** The one library. Ids are unique across families (a duplicate id is a test failure). */
export const OBJECT_LIBRARY = {
  ...SHATTER_OBJECTS,
  ...SCENERY_OBJECTS,
  ...STRUCTURE_OBJECTS,
  ...STRIP_HUB_OBJECTS,
  ...STRIP_FORT_OBJECTS,
  ...STRIP_NATURE_OBJECTS,
} satisfies Record<string, ObjectDef>;

export type ObjectId = keyof typeof OBJECT_LIBRARY;

export const OBJECT_FAMILIES = {
  shatter: SHATTER_OBJECTS,
  scenery: SCENERY_OBJECTS,
  structures: STRUCTURE_OBJECTS,
  stripHub: STRIP_HUB_OBJECTS,
  stripFort: STRIP_FORT_OBJECTS,
  stripNature: STRIP_NATURE_OBJECTS,
} as const;
