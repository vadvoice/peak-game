// Fort: a palisade yard with its gate on the south face (toward the road), two rear watchtowers,
// two kegs by the gate, one barrel, and six garrison posts. Gate and posts are slots, so the generator
// and validator read the same positions.
// Local numbers are fitted to the strip's palisade (apps/game/src/world/missionGen.ts): wall centreline
// half sizes, half of a 0.545 m fence thickness, and the 0.3 m body clearance that check-mission-gen uses.
import type { PlacedObject, PoiModule, PoiSlot, Rng } from '../types';
import { between } from '../math';

const HALF_X_M: readonly [number, number] = [12.8, 13.8];
const DEPTH_M: readonly [number, number] = [10.5, 11.5];
const WALL_HALF_THICK_M = 0.2725;
const BODY_CLEAR_M = 0.3;
const INSET_M = WALL_HALF_THICK_M + BODY_CLEAR_M;
const POST_GRID: readonly (readonly [number, number])[] = [
  [-1, -1],
  [1, -1],
  [-1, 0],
  [1, 0],
  [-1, 1],
  [1, 1],
];

export const fort: PoiModule = {
  kind: 'fort',
  implemented: true,
  build(rng: Rng, a) {
    const halfXM = between(rng, HALF_X_M[0], HALF_X_M[1]);
    const halfZM = between(rng, DEPTH_M[0], DEPTH_M[1]) / 2;
    const at = (x: number, z: number) => ({ x: a.x + x, z: a.z + z });
    const obj = (kind: PlacedObject['kind'], x: number, z: number): PlacedObject => ({ kind, ...at(x, z), rotY: 0 });

    // Posts sit in a 2 x 3 grid inside the inset, so every garrison unit is inside by construction.
    // Rows are 3.04 m or more apart in z and the columns sit clear of the watchtowers and kegs (POINT_SPACING_M).
    const px = (halfXM - INSET_M) * 0.55;
    const pz = (halfZM - INSET_M) * 0.65;
    const slots: PoiSlot[] = [{ id: 'gate', role: 'gate', ...at(0, -halfZM), rotY: 0 }];
    POST_GRID.forEach(([sx, sz], i) => {
      slots.push({ id: `post.${i}`, role: 'post', ...at(sx * px, sz * pz), rotY: 0 });
    });

    // Watchtowers at the rear corners; kegs by the gate, clear of the 3.25 m road corridor and the posts;
    // the barrel stands in the middle of the yard, between the two post columns.
    const objects: PlacedObject[] = [
      obj('watchtower', -(halfXM - 2.5), halfZM - 2.5),
      obj('watchtower', halfXM - 2.5, halfZM - 2.5),
      obj('keg', -3.5, -halfZM + 1.5),
      obj('keg', 3.5, -halfZM + 1.5),
      obj('barrel', 0, between(rng, 0.5, 1.5)),
    ];

    return { footprint: { halfXM, halfZM, insetM: INSET_M }, slots, objects };
  },
};
