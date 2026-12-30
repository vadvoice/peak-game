// Woodcut: a clearing with four oaks on the corners (felled by the lab's Fell break) and two lumber crates
// on the north and south faces. The yard slot is the clearing centre, clear of every object.
import type { PlacedObject, PoiModule, PoiSlot } from '../types';

const HALF_M = 6;

export const woodcut: PoiModule = {
  kind: 'woodcut',
  implemented: true,
  build(_rng, a) {
    const at = (x: number, z: number) => ({ x: a.x + x, z: a.z + z });
    const obj = (kind: PlacedObject['kind'], x: number, z: number): PlacedObject => ({ kind, ...at(x, z), rotY: 0 });

    return {
      footprint: { halfXM: HALF_M, halfZM: HALF_M, insetM: 0 },
      slots: [{ id: 'yard', role: 'site', ...at(0, 0), rotY: 0 }] satisfies PoiSlot[],
      objects: [
        obj('oak', -4.5, -4),
        obj('oak', 4.5, -4),
        obj('oak', -4.5, 4),
        obj('oak', 4.5, 4),
        obj('crate', 0, -4.5),
        obj('crate', 0, 4.5),
      ],
    };
  },
};
