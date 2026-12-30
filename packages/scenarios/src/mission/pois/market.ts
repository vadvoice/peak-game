// Market: a trading square with the lab's market building at the centre, two stalls and two crates on the corners.
// No slot: the market stands on the centre, and a slot there would clash with it under POINT_SPACING_M.
import type { PlacedObject, PoiModule } from '../types';

const HALF_M = 6;

export const market: PoiModule = {
  kind: 'market',
  implemented: true,
  build(_rng, a) {
    const at = (x: number, z: number) => ({ x: a.x + x, z: a.z + z });
    const obj = (kind: PlacedObject['kind'], x: number, z: number): PlacedObject => ({ kind, ...at(x, z), rotY: 0 });

    return {
      footprint: { halfXM: HALF_M, halfZM: HALF_M, insetM: 0 },
      slots: [],
      objects: [
        obj('market', 0, 0),
        obj('stall', -4.5, -4),
        obj('stall', 4.5, 4),
        obj('crate', 4.5, -4),
        obj('crate', -4.5, 4),
      ],
    };
  },
};
