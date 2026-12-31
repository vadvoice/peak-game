import type { ObjectDef } from './types';
import { SHATTER_OBJECTS } from './shatter';
import { SCENERY_OBJECTS } from './scenery';
import { STRUCTURE_OBJECTS } from './structures';

export type { BreakageSpec, HeightSpec, ObjectDef } from './types';
export { objectDefProblems, assertObjectLibrary } from './validate';

/** The one library. Ids are unique across families (a duplicate id is a test failure). */
export const OBJECT_LIBRARY = { ...SHATTER_OBJECTS, ...SCENERY_OBJECTS, ...STRUCTURE_OBJECTS } satisfies Record<string, ObjectDef>;

export type ObjectId = keyof typeof OBJECT_LIBRARY;

export const OBJECT_FAMILIES = { shatter: SHATTER_OBJECTS, scenery: SCENERY_OBJECTS, structures: STRUCTURE_OBJECTS } as const;
