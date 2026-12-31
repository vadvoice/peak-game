// Is the hero inside a lab citadel? Drives the indoor camera. Mirrors blender-peak-chunk-castle-tower.py:
// inner half-size 3.4 m, deck at 10.8 m above the base. Citadels are unrotated in the lab.
const INNER_HALF_M = 3.4;
const DECK_TOP_M = 10.8;

/** `baseY`: the ground under the citadel (the hill sampler); 0 on the flat floor. */
export type CitadelOrigin = { x: number; z: number; baseY?: number };

/** True while the hero stands inside any citadel's walls and below its deck. */
export function heroInsideCitadel(x: number, y: number, z: number, origins: readonly CitadelOrigin[]): boolean {
  return origins.some((o) => {
    const base = o.baseY ?? 0;
    if (y < base || y >= base + DECK_TOP_M) return false;
    return Math.abs(x - o.x) < INNER_HALF_M && Math.abs(z - o.z) < INNER_HALF_M;
  });
}
