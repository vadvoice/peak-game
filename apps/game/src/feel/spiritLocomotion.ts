/**
 * Pure locomotion for the berserk giant: a 1D blend of idle / walk / walkBack on the hero's
 * ground motion, one shared gait phase that drives both walk loops, and the targets for the
 * heavy body (hip turn on strafe, forward lean on acceleration). No three, no DOM, so
 * `check-berserk` can assert it. berserkSpirit.ts owns the clips and the springs.
 */

export type LocoBlend = { idle: number; walk: number; walkBack: number };

export const LOCO_IDLE: LocoBlend = { idle: 1, walk: 0, walkBack: 0 };

/**
 * Target weights for the hero's move. `speedMps` is the hero's fixed-step ground speed; `fwd` is
 * the move's component along facing (-1 back .. 1 forward; 0 = pure strafe, which blends to idle).
 * Weights always sum to 1: walk and walkBack cannot both be on.
 */
export function locoTarget(speedMps: number, fwd: number, walkMps: number, backMps: number): LocoBlend {
  const f = Math.max(-1, Math.min(1, fwd));
  const walk = Math.max(0, f) * Math.min(1, speedMps / walkMps);
  const walkBack = Math.max(0, -f) * Math.min(1, speedMps / backMps);
  return { idle: 1 - walk - walkBack, walk, walkBack };
}

/** Exponential ease of the weights toward a target (rate in 1/s). Linear, so the sum stays 1. */
export function easeLoco(cur: LocoBlend, target: LocoBlend, dt: number, rate: number): LocoBlend {
  const k = 1 - Math.exp(-rate * dt);
  const idle = cur.idle + (target.idle - cur.idle) * k;
  const walk = cur.walk + (target.walk - cur.walk) * k;
  const walkBack = cur.walkBack + (target.walkBack - cur.walkBack) * k;
  const sum = Math.max(1e-6, idle + walk + walkBack);
  return { idle: idle / sum, walk: walk / sum, walkBack: walkBack / sum };
}

/**
 * Shared gait phase (0..1 of one loop), advanced by the distance walked. `loopM` is the distance
 * one loop of the walk clip covers at the authored pace (metres). Walk and walkBack both use it,
 * so the feet stay on the ground at any speed.
 */
export function advanceGait(phase: number, speedMps: number, loopM: number, dt: number): number {
  if (loopM <= 0 || dt <= 0) return phase;
  const p = phase + (speedMps * dt) / loopM;
  return p - Math.floor(p);
}

/** Clip time for a loop at gait `phase`, with the clip's own foot offset (0..1 of the loop). */
export function loopTime(phase: number, duration: number, offsetFrac: number): number {
  const p = phase + offsetFrac;
  return (p - Math.floor(p)) * duration;
}

/** True when a gait phase step from `prev` to `cur` (wrapping at 1) passes a foot contact at `frac`. */
export function footfallCrossed(prev: number, cur: number, frac: number): boolean {
  return prev <= cur ? prev < frac && frac <= cur : frac > prev || frac <= cur;
}

/** Hip turn toward the move on strafe, clamped. Pure backward (fwd only) does not turn the hips. */
export function hipYawTarget(localX: number, localZ: number, maxRad: number): number {
  return Math.max(-maxRad, Math.min(maxRad, Math.atan2(localX, Math.abs(localZ))));
}

/** Forward lean from acceleration along facing (m/s^2; positive = speeding up forward). */
export function leanTarget(accelFwd: number, accelRef: number, maxRad: number): number {
  return Math.max(-1, Math.min(1, accelFwd / accelRef)) * maxRad;
}
