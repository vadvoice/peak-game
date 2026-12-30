// Ford: where the road crosses the river. A footprint over the crossing, longer than the bed along the road
// (z half size) and narrow across it (x half size: the road's half width), so side points of interest keep
// clear of it. Holds no objects; the generator places it at the crossing.
import type { PoiModule } from '../types';

export const FORD_HALF_M = 6;
const FORD_HALF_ACROSS_M = 2.5;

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
