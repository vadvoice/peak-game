import type { BrainDef } from '../machine';
import type { WanderTuning } from './types';

/** Wander NPC (traveller or wildlife): idle, walk to a goal inside a leash around home, flee the hero when near. */
export type WanderCtx = {
  t: WanderTuning;
  /** Injected so checks can be deterministic. Pass Math.random in the app. */
  rand: () => number;
  homeX: number;
  homeZ: number;
  goalX: number;
  goalZ: number;
  idleLeft: number;
  /** Percepts, set by the app before each step. Hero starts at infinity (no flee) until the app sets it. */
  x: number;
  z: number;
  heroX: number;
  heroZ: number;
  /** Intents, read by the app after each step. */
  vx: number;
  vz: number;
  faceX: number;
  faceZ: number;
};

const TAU = Math.PI * 2;

export function createWanderCtx(t: WanderTuning, rand: () => number, x: number, z: number): WanderCtx {
  const c: WanderCtx = {
    t, rand, homeX: x, homeZ: z, goalX: x, goalZ: z, idleLeft: 0,
    x, z, heroX: Number.POSITIVE_INFINITY, heroZ: Number.POSITIVE_INFINITY,
    vx: 0, vz: 0, faceX: 0, faceZ: 0,
  };
  c.idleLeft = idleFor(c);
  return c;
}

function idleFor(c: WanderCtx): number {
  const [lo, hi] = c.t.idleSec;
  return lo + c.rand() * (hi - lo);
}

/** A goal uniform over the leash disc around home. */
function pickGoal(c: WanderCtx): void {
  const a = c.rand() * TAU;
  const d = Math.sqrt(c.rand()) * c.t.leashM;
  c.goalX = c.homeX + Math.cos(a) * d;
  c.goalZ = c.homeZ + Math.sin(a) * d;
}

function heroDist(c: WanderCtx): number {
  return Math.hypot(c.heroX - c.x, c.heroZ - c.z);
}

function idleTick(c: WanderCtx, dt: number): string | void {
  c.vx = 0;
  c.vz = 0;
  c.idleLeft -= dt;
  if (c.idleLeft > 0) return;
  pickGoal(c);
  return 'walk';
}

function walkTick(c: WanderCtx): string | void {
  const dx = c.goalX - c.x;
  const dz = c.goalZ - c.z;
  const dist = Math.hypot(dx, dz);
  c.faceX = dx;
  c.faceZ = dz;
  if (dist <= c.t.arriveR) {
    c.vx = 0;
    c.vz = 0;
    c.idleLeft = idleFor(c);
    return 'idle';
  }
  c.vx = (dx / dist) * c.t.walkSpeed;
  c.vz = (dz / dist) * c.t.walkSpeed;
}

/** Runs straight away from the hero until clear of reach plus margin, then idles (the resume). */
function fleeTick(c: WanderCtx): string | void {
  const { fleeRadiusM, fleeMarginM, fleeSpeed } = c.t;
  let dx = c.x - c.heroX;
  let dz = c.z - c.heroZ;
  let d = Math.hypot(dx, dz);
  if (d >= fleeRadiusM + fleeMarginM) {
    c.vx = 0;
    c.vz = 0;
    c.idleLeft = idleFor(c);
    return 'idle';
  }
  // Standing on the hero: any direction is away.
  if (d < 1e-4) {
    dx = 1;
    dz = 0;
    d = 1;
  }
  c.vx = (dx / d) * fleeSpeed;
  c.vz = (dz / d) * fleeSpeed;
  c.faceX = c.vx;
  c.faceZ = c.vz;
}

export const WANDER_BRAIN: BrainDef<WanderCtx> = {
  initial: 'idle',
  interrupt: (c) => (heroDist(c) < c.t.fleeRadiusM ? 'flee' : null),
  states: {
    idle: { tick: idleTick },
    walk: { tick: walkTick },
    flee: { tick: fleeTick },
  },
};
