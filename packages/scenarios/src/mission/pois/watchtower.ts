// Watchtower outpost: a lone sectioned watchtower on the centre, with two barrels and two crates on the corners.
// No slot: the tower stands on the centre, and a slot there would clash with it under POINT_SPACING_M.
import type { PlacedObject, PoiModule } from '../types';

const HALF_M = 6;

export const watchtower: PoiModule = {
  kind: 'watchtower',
  implemented: true,
  build(_rng, a) {
    const at = (x: number, z: number) => ({ x: a.x + x, z: a.z + z });
    const obj = (kind: PlacedObject['kind'], x: number, z: number): PlacedObject => ({ kind, ...at(x, z), rotY: 0 });

    return {
      footprint: { halfXM: HALF_M, halfZM: HALF_M, insetM: 0 },
      slots: [],
      objects: [
        obj('watchtower', 0, 0),
        obj('barrel', -4.5, -4),
        obj('barrel', 4.5, -4),
        obj('crate', -4.5, 4),
        obj('crate', 4.5, 4),
      ],
    };
  },
};
