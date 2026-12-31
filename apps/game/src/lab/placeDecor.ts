import { placeObject, type PlaceObjectDeps, type PlacedObject } from '../objects/placeObject';
import { LAB_DECOR_OBJECT } from '../objects/labKinds';
import type { LabDecor } from './config';

/** Places the shipped decor through the library. Breakable by default (the library's flag); the castle kit passes `breakable: false`. */
export async function placeDecor(
  deps: PlaceObjectDeps,
  list: readonly LabDecor[],
  opts: { breakable?: boolean } = {},
): Promise<PlacedObject[]> {
  return Promise.all(list.map((d) => placeObject(deps, LAB_DECOR_OBJECT[d.kind], d, opts)));
}
