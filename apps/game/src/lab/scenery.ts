// Non-solid scenery for the lab layout's `scenery` key: a campfire (ring plus logs) and a rock.
// Library objects only, so the hero and hostiles walk through them.
import type { LabScenery } from '@peak/scenarios';
import { placeObject, type PlaceObjectDeps, type PlacedObject } from '../objects/placeObject';
import { LAB_CAMPFIRE_LOGS_OBJECT, LAB_SCENERY_OBJECT } from '../objects/labKinds';
import { createFlameOnly } from '../world/campfire';

/** Adds the scenery through the library. A campfire is two library objects: the ring and its logs. */
export async function placeScenery(deps: PlaceObjectDeps, list: readonly LabScenery[]): Promise<PlacedObject[]> {
  const out: PlacedObject[] = [];
  for (const s of list) {
    if (s.kind === 'rock') {
      out.push(await placeObject(deps, LAB_SCENERY_OBJECT.rock, s, {}));
    } else {
      const ring = await placeObject(deps, LAB_SCENERY_OBJECT.campfire, s, {});
      // The flame ticks with the ring, so the lab's frame loop keeps it flickering.
      const fire = createFlameOnly(deps.parent, s.x, s.z);
      out.push({ ...ring, update: (dt: number) => { ring.update(dt); fire.update(); } });
      out.push(await placeObject(deps, LAB_CAMPFIRE_LOGS_OBJECT, s, { scaleRef: ring }));
    }
  }
  return out;
}
