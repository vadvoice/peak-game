// The castle site's outline: a radius scale by bearing from the castle centre. The hill, the moat, the water
// ribbon and the bridge all read it, so the rings keep their order (flat top, hill foot, moat) at every bearing.
// Pure: no three or Rapier, so the tests can import it.
import { CONFIG } from '@peak/game-config';

/** Radius scale at `theta` (rad from +x, counter-clockwise toward +z). 1 means the round design radius. */
export function siteScale(theta: number): number {
  const { h2, h3, h5 } = CONFIG.castleSite.outlineAmp;
  return 1 + h2 * Math.sin(2 * theta + 0.7) + h3 * Math.sin(3 * theta + 2.1) + h5 * Math.sin(5 * theta + 0.4);
}

/** Bridge bearing: the +z side of the castle, where the deck crosses the moat. */
export const BRIDGE_BEARING = Math.PI / 2;
