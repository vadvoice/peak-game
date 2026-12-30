// Quarry: a cut-stone yard with two wheelbarrows and two stone sacks on the corners, and two rocks (non-solid
// scenery) on the north and south faces. The pit slot is the yard centre, clear of every object.
import type { PlacedObject, PoiModule, PoiSlot, Rng } from '../types';

const HALF_M = 6;

export const quarry: PoiModule = {
  kind: 'quarry',
  implemented: true,
  build(rng: Rng, a) {
    const at = (x: number, z: number) => ({ x: a.x + x, z: a.z + z });
    const obj = (kind: PlacedObject['kind'], x: number, z: number): PlacedObject => ({ kind, ...at(x, z), rotY: 0 });
    // Which diagonal holds the barrows is drawn; the sacks take the other one.
    const barrowsNorth = rng() < 0.5;
    const z1 = barrowsNorth ? 4 : -4;
    const z2 = -z1;

    return {
      footprint: { halfXM: HALF_M, halfZM: HALF_M, insetM: 0 },
      slots: [{ id: 'pit', role: 'site', ...at(0, 0), rotY: 0 }] satisfies PoiSlot[],
      objects: [
        obj('wheelbarrow', -4.5, z1),
        obj('wheelbarrow', 4.5, z2),
        obj('sack', 4.5, z1),
        obj('sack', -4.5, z2),
        obj('rock', 0, -4.5),
        obj('rock', 0, 4.5),
      ],
    };
  },
};
