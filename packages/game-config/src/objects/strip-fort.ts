// Strip fort and castle library entries. Owned by the fort worker; merged in index.ts.
import type { ObjectDef } from './types';

export const STRIP_FORT_OBJECTS = {} satisfies Record<string, ObjectDef>;
