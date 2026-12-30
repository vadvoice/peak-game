// Ford: where the road crosses the river. A footprint over the crossing, longer than the bed along the road
// (z half size) and narrow across it (x half size: the road's half width), so side points of interest keep
// clear of it. Holds no objects; the generator places it at the crossing.
import type { PoiModule, PoiSlot } from '../types';

export const FORD_HALF_M = 6;
const FORD_HALF_ACROSS_M = 2.5;
// Garrison posts for a ford that holds the gate (a template with no fort): four corners of the footprint,
// each 4.5 m or more from the crossing and from the other posts (POINT_SPACING_M).
const POST_X_M = 2;
const POST_Z_M = 4.5;

export const ford: PoiModule = {
  kind: 'ford',
  implemented: true,
  build(_rng, a) {
    return {
      footprint: { halfXM: FORD_HALF_ACROSS_M, halfZM: FORD_HALF_M, insetM: 0 },
      slots: [{ id: 'crossing', role: 'ford', x: a.x, z: a.z, rotY: 0 }],
      objects: [],
    };
  },
};

/** The four garrison posts of a ford that holds the gate. Added by the generator only for a template with no fort. */
export function fordPosts(a: { x: number; z: number }): PoiSlot[] {
  return [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ].map(([sx, sz], i) => ({ id: `post.${i}`, role: 'post', x: a.x + sx * POST_X_M, z: a.z + sz * POST_Z_M, rotY: 0 }));
}
