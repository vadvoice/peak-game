// Strip hub library entries. Owned by the hub worker; merged in index.ts.
import type { ObjectDef } from './types';

export const STRIP_HUB_OBJECTS = {} satisfies Record<string, ObjectDef>;
