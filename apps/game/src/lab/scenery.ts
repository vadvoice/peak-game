// Non-solid scenery for the lab layout's `scenery` key: a campfire (ring plus logs) and a rock.
// Library objects only, so the hero and hostiles walk through them.
import type { LabScenery } from '@peak/scenarios';
import { placeObject, type PlaceObjectDeps, type PlacedObject } from '../objects/placeObject';
import { LAB_CAMPFIRE_LOGS_OBJECT, LAB_SCENERY_OBJECT } from '../objects/labKinds';

/** Adds the scenery through the library. A campfire is two library objects: the ring and its logs. */
export async function placeScenery(deps: PlaceObjectDeps, list: readonly LabScenery[]): Promise<PlacedObject[]> {
  const out: PlacedObject[] = [];
  for (const s of list) {
    if (s.kind === 'rock') {
      out.push(await placeObject(deps, LAB_SCENERY_OBJECT.rock, s, {}));
    } else {
      const ring = await placeObject(deps, LAB_SCENERY_OBJECT.campfire, s, {});
      out.push(ring);
      out.push(await placeObject(deps, LAB_CAMPFIRE_LOGS_OBJECT, s, { scaleRef: ring }));
    }
  }
  return out;
}
