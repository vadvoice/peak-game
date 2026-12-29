/**
 * Hostile chase, hit and telegraph decisions as plain numbers. The caller
 * owns the body, the animator and the events; these functions only decide.
 */

/** THREE.MathUtils.smoothstep with the same curve, so the visual tell is unchanged. */
export function smoothstep(x: number, min: number, max: number): number {
  if (x <= min) return 0;
  if (x >= max) return 1;
  const t = (x - min) / (max - min);
  return t * t * (3 - 2 * t);
}

function clampNum(v: number, lo: number, hi: number): number {
  return Math.min(Math.max(v, lo), hi);
}

export type RingInput = {
  selfX: number;
  selfZ: number;
  targetX: number;
  targetZ: number;
  /** Token-less flank slot the attacker is heading for. */
  slotX: number;
  slotZ: number;
  /** +1 or -1: which way the attacker circles. */
  side: number;
  moveSpeed: number;
  /** Ring radius to hold (already widened when the target is hurt). */
  ring: number;
};

export type RingResult = {
  x: number;
  z: number;
  /** Distance error to the ring; the caller uses |err| as look-ahead. */
  err: number;
};

/** Token-less circling: orbit the target, drift to the slot, and hold the ring distance. */
export function ringDesiredVelocity(i: RingInput): RingResult {
  const radialX = i.targetX - i.selfX;
  const radialZ = i.targetZ - i.selfZ;
  const dist = Math.hypot(radialX, radialZ);
  const radialLen = dist || 1;
  const dx = i.slotX - i.selfX;
  const dz = i.slotZ - i.selfZ;
  const slotDist = Math.hypot(dx, dz);
  const tx = -radialZ / radialLen;
  const tz = radialX / radialLen;
  const circle = i.moveSpeed * 0.62;
  let desiredX = tx * circle * i.side;
  let desiredZ = tz * circle * i.side;
  if (slotDist > 0.35) {
    desiredX += (dx / slotDist) * i.moveSpeed * 0.7;
    desiredZ += (dz / slotDist) * i.moveSpeed * 0.7;
  }
  const err = dist - i.ring;
  desiredX += (radialX / radialLen) * clampNum(err * 2.4, -i.moveSpeed, i.moveSpeed);
  desiredZ += (radialZ / radialLen) * clampNum(err * 2.4, -i.moveSpeed, i.moveSpeed);
  const mag = Math.hypot(desiredX, desiredZ) || 1;
  if (mag > i.moveSpeed) {
    desiredX = (desiredX / mag) * i.moveSpeed;
    desiredZ = (desiredZ / mag) * i.moveSpeed;
  }
  return { x: desiredX, z: desiredZ, err };
}

/** Stuck watchdog tuning (seconds and m/s). */
export type ChaseWatchTuning = {
  /** Desired speed above which a chase counts as trying to move. */
  desired: number;
  /** Real speed below which the chase counts as stuck. */
  speed: number;
  slideSec: number;
  homeSec: number;
};

export type ChaseWatch = {
  stuckSec: number;
  prevX: number;
  prevZ: number;
  /** Flips after each give-up so the next side-slide goes the other way. */
  slideSide: 1 | -1;
};

export function createChaseWatch(x: number, z: number): ChaseWatch {
  return { stuckSec: 0, prevX: x, prevZ: z, slideSide: 1 };
}

/** Desired chase with no progress → side-slide, then abandon to home. */
export function stepChaseWatch(
  w: ChaseWatch,
  x: number,
  z: number,
  dt: number,
  desiredSpeed: number,
  tune: ChaseWatchTuning,
): 'ok' | 'slide' | 'home' {
  const moved = Math.hypot(x - w.prevX, z - w.prevZ) / Math.max(dt, 1e-4);
  w.prevX = x;
  w.prevZ = z;
  if (desiredSpeed > tune.desired && moved < tune.speed) {
    w.stuckSec += dt;
  } else {
    w.stuckSec = 0;
  }
  if (w.stuckSec >= tune.homeSec) {
    w.stuckSec = 0;
    w.slideSide = w.slideSide === 1 ? -1 : 1;
    return 'home';
  }
  if (w.stuckSec >= tune.slideSec) return 'slide';
  return 'ok';
}

/** Dot of the blow direction against the guard's facing; positive when it lands in front. */
export function frontalDot(dirX: number, dirZ: number, yaw: number): number {
  return -(dirX * Math.sin(yaw) + dirZ * Math.cos(yaw));
}

/**
 * Where a hit sends the hostile: the caller applies the route.
 * stagger = reel (hit is heavy or landed during windup), chip = shield block,
 * hold = mid string, peace = duty/alert becomes alert, chase = chase reaction,
 * recover = reaction during recovery, none = no animation.
 */
export type HitRoute = 'stagger' | 'chip' | 'hold' | 'peace' | 'chase' | 'recover' | 'none';

export type HitDecisionInput = {
  damage: number;
  /** The hit carries a stagger (heavy hit). */
  stagger: boolean;
  phase: string;
  inString: boolean;
  blocking: boolean;
  canBlock: boolean;
  frontal: number;
  guardBlockDot: number;
  guardDamageScale: number;
};

export type HitDecision = {
  damage: number;
  chipBlock: boolean;
  /** Hit landed during windup: counter-hit. */
  counter: boolean;
  route: HitRoute;
};

export function decideHit(i: HitDecisionInput): HitDecision {
  const counter = i.phase === 'windup';
  const chipBlock =
    i.blocking &&
    i.canBlock &&
    !i.stagger &&
    !i.inString &&
    !counter &&
    i.frontal >= i.guardBlockDot;
  const damage = chipBlock ? i.damage * i.guardDamageScale : i.damage;
  let route: HitRoute = 'none';
  if (i.stagger || counter) route = 'stagger';
  else if (chipBlock) route = 'chip';
  else if (i.inString) route = 'hold';
  else if (i.phase === 'duty' || i.phase === 'alert') route = 'peace';
  else if (i.phase === 'chase') route = 'chase';
  else if (i.phase === 'recover') route = 'recover';
  return { damage, chipBlock, counter, route };
}
