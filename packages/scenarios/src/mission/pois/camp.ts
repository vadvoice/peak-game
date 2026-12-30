// Camp: a night stop off the road. A campfire on the centre (non-solid scenery), a tent in front of it, two barrels
// in the front corners, a crate and a sack in the rear corners. No slot: the fire stands on the centre.
import type { PlacedObject, PoiModule, PoiSlot } from '../types';

const HALF_M = 6;

export const camp: PoiModule = {
  kind: 'camp',
  implemented: true,
  build(_rng, a) {
    const at = (x: number, z: number) => ({ x: a.x + x, z: a.z + z });
    const obj = (kind: PlacedObject['kind'], x: number, z: number): PlacedObject => ({ kind, ...at(x, z), rotY: 0 });

    return {
      footprint: { halfXM: HALF_M, halfZM: HALF_M, insetM: 0 },
      slots: [] satisfies PoiSlot[],
      objects: [
        obj('campfire', 0, 0),
        obj('tent', 0, 4),
        obj('barrel', -4.5, -4),
        obj('barrel', 4.5, -4),
        obj('crate', 4.5, 4),
        obj('sack', -4.5, 4),
      ],
    };
  },
};
