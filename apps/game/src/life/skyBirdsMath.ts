// Pure orbit, heading, flap and altitude math for the ambient sky birds (no three.js, no DOM).
// skyBirds.ts applies these each frame; scripts/check-sky-birds.mjs asserts them.

/** Bob on top of the flight altitude (m) and its rate (Hz): a gentle rise and fall, never a jump. */
export const SKY_BOB_AMP_M = 0.6;
export const SKY_BOB_HZ = 0.3;
/** Seconds for the flock's shared centre to go once round its drift circle: slow enough to read as wandering. */
export const SKY_DRIFT_PERIOD_S = 150;
/** One flap-and-glide cycle (s): a few wingbeats, then a glide. */
export const SKY_CYCLE_S = 6;
/** Share of a cycle spent easing the flap amplitude in or out, so the wings never snap. */
export const SKY_RAMP = 0.12;
/** Bank into the turn: roll (rad) = angular speed (rad/s) * this (s), capped so the wings stay well off vertical. */
export const SKY_BANK_PER_OMEGA_S = 1.5;
export const SKY_BANK_MAX_RAD = 0.3;

export type Vec2 = { x: number; z: number };
export type OrbitState = {
  radius: number;
  /** Angular speed (rad/s), always positive: speed / radius. */
  omega: number;
  dir: 1 | -1;
  phase: number;
};
export type OrbitPose = { x: number; z: number; yaw: number; roll: number };

function smoothstep(e0: number, e1: number, x: number): number {
  const s = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return s * s * (3 - 2 * s);
}

/**
 * Orbit centre for one bird: the flock's shared centre plus a drift point on a circle of radius driftM/2,
 * plus the bird's fixed home offset (|home| <= driftM/2). The sum stays within the driftM circle.
 */
export function orbitCentre(centre: Vec2, driftM: number, home: Vec2, t: number, out: Vec2): Vec2 {
  const a = (2 * Math.PI * t) / SKY_DRIFT_PERIOD_S;
  const d = driftM * 0.5;
  out.x = centre.x + d * Math.cos(a) + home.x;
  out.z = centre.z + d * Math.sin(a) + home.z;
  return out;
}

/**
 * Position on the circular orbit, and the heading and bank. Travel direction is the orbit tangent
 * dir * (-sin a, cos a); yaw is the heading of the beak (+Z) about +Y; roll banks into the turn.
 */
export function birdPose(c: Vec2, o: OrbitState, t: number, out: OrbitPose): OrbitPose {
  const a = o.phase + o.dir * o.omega * t;
  const ca = Math.cos(a);
  const sa = Math.sin(a);
  out.x = c.x + o.radius * ca;
  out.z = c.z + o.radius * sa;
  out.yaw = Math.atan2(-o.dir * sa, o.dir * ca);
  out.roll = o.dir * Math.min(o.omega * SKY_BANK_PER_OMEGA_S, SKY_BANK_MAX_RAD);
  return out;
}

/** Flap amplitude 0..1: 1 for flapShare of each cycle, eased to 0 for the glide. */
export function flapAmp(t: number, offsetS: number, flapShare: number): number {
  const q = (((t + offsetS) / SKY_CYCLE_S) % 1 + 1) % 1;
  return Math.min(smoothstep(0, SKY_RAMP, q), 1 - smoothstep(flapShare - SKY_RAMP, flapShare, q));
}

/** Altitude above ground (m). `baseM` must sit SKY_BOB_AMP_M inside the config range so the bob stays in it. */
export function altitudeAbove(baseM: number, t: number, bobPhase: number): number {
  return baseM + SKY_BOB_AMP_M * Math.sin(2 * Math.PI * SKY_BOB_HZ * t + bobPhase);
}
