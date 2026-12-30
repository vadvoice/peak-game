// Khutir: a homestead with two houses around a well and two crates or apple barrels in the corners.
// Layout offsets are local to the anchor. Lot slots mark where the houses stand.
import type { PlacedObject, PoiModule, PoiSlot } from '../types';

const HALF_M = 6;
// Houses sit 3.1 m from the well and the corner stock 3.4 m from the houses (POINT_SPACING_M).
const HOUSE = 2.2;
const CORNERS: readonly (readonly [number, number])[] = [
  [-4.6, -4.6],
  [4.6, -4.6],
  [4.6, 4.6],
  [-4.6, 4.6],
];

export const khutir: PoiModule = {
  kind: 'khutir',
  implemented: true,
  build(rng, a) {
    const at = (x: number, z: number): { x: number; z: number } => ({ x: a.x + x, z: a.z + z });
    const obj = (kind: PlacedObject['kind'], x: number, z: number): PlacedObject => ({
      kind,
      ...at(x, z),
      rotY: 0,
    });
    const slot = (id: string, role: PoiSlot['role'], x: number, z: number): PoiSlot => ({
      id,
      role,
      ...at(x, z),
      rotY: 0,
    });

    // Two different corners get the loose stock.
    const first = Math.floor(rng() * 4);
    const second = (first + 1 + Math.floor(rng() * 3)) % 4;
    const stock = (): PlacedObject['kind'] => (rng() < 0.5 ? 'crate' : 'barrelApples');

    return {
      footprint: { halfXM: HALF_M, halfZM: HALF_M, insetM: 0 },
      slots: [
        slot('well', 'well', 0, 0),
        slot('lot.a', 'lot', -HOUSE, HOUSE),
        slot('lot.b', 'lot', HOUSE, -HOUSE),
      ],
      objects: [
        obj('well', 0, 0),
        obj('house', -HOUSE, HOUSE),
        obj('house', HOUSE, -HOUSE),
        obj(stock(), CORNERS[first][0], CORNERS[first][1]),
        obj(stock(), CORNERS[second][0], CORNERS[second][1]),
      ],
    };
  },
};
