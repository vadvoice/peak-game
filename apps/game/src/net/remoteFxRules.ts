/**
 * Pure rules for remote hero visuals: the off-screen update skip, the heavy-effect cap and
 * the replicated-tick edge. No three.js, so the node self-check can run them.
 */

/** Heroes nearest the viewer that get heavy effects (large debris, strong landings). Shortcut: a local constant; move to CONFIG.net when tuned. */
export const HEAVY_HERO_COUNT = 2;

/** An off-screen hero skips its skinned update until this much time has built up (a low-rate step). */
export function skipOffscreenUpdate(inView: boolean, animAcc: number, stepSec: number): boolean {
  return !inView && animAcc < stepSec;
}

/** Ids of the `count` nearest heroes. Same order as chaosBudget's nearest-first tiebreak; ties break by id. */
export function heavyHeroIds(dists: ReadonlyArray<{ id: string; dist: number }>, count = HEAVY_HERO_COUNT): Set<string> {
  const sorted = [...dists].sort((a, b) => a.dist - b.dist || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return new Set(sorted.slice(0, Math.max(0, count)).map((d) => d.id));
}

/** A replicated server tick is a new event when it is set and differs from the last one seen (0 = never). */
export function newTick(seen: number, tick: number): boolean {
  return tick > 0 && tick !== seen;
}

/** Blade kinds: the steel strings and the spirit's sword. Every other blow kind is blunt (kicks, slam). */
const BLADE_KINDS: ReadonlySet<string> = new Set([
  'saberSlice', 'saberSpin', 'saberChop', 'axeSlice', 'axeSpin', 'axeChop', 'spiritSlash',
]);

/** The layer event for a replicated blow kind (a COOP_ACTIONS name). */
export function hitEventOf(kind: string): 'hitBlade' | 'hitBlunt' {
  return BLADE_KINDS.has(kind) ? 'hitBlade' : 'hitBlunt';
}

/** Distance from the local hero's ground point to (x, z); 0 when the hero's position is not known. */
export function distanceFrom(from: { x: number; z: number } | null, x: number, z: number): number {
  return from ? Math.hypot(x - from.x, z - from.z) : 0;
}

/** A blow may play its sound unless one already played for the same target within windowMs. */
export function shouldPlayBlowSound(lastStampMs: number, nowMs: number, windowMs: number): boolean {
  return nowMs - lastStampMs >= windowMs;
}
