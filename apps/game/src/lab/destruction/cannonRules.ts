import type { CannonPose, HeroDrive } from './cannonContract';

/**
 * Pure hero-hand state machine and cannon motion maths for the lab cannon. No three.js, no Rapier.
 * E is the only action key. W/S and A/D are read by the caller as signed axes (fwd, turn).
 */

/** free: nothing held. picking/loading/grip/aim are timed or attached actions. */
export type HandMode = 'free' | 'picking' | 'loading' | 'grip' | 'aim';
/** `ball` is the carried ball (in both hands). `t` is the pickup or load timer. */
export type HandState = { mode: HandMode; ball: boolean; t: number };

export type HandInput = {
  dt: number;
  pickupSec: number;
  loadSec: number;
  /** E press edge this step (fresh press only). */
  tap: boolean;
  /** E is down this step (load hold). */
  held: boolean;
  /** Jump, attack, dash, horn or order this step. */
  interrupt: boolean;
  /** Any WASD key down (cancels a load). */
  moving: boolean;
  /** +1 W, -1 S, 0 neither. */
  fwd: number;
  nearPile: boolean;
  nearCannon: boolean;
  nearRear: boolean;
  loaded: boolean;
  downed: boolean;
};

export type HandOut = {
  pose: CannonPose;
  /** 0..1 progress of the pickup or load, else 0. */
  progress: number;
  /** A load finished this step: the caller marks the cannon loaded. */
  loaded: boolean;
  /** A shot was fired this step: the caller spawns the ball and unloads. */
  fired: boolean;
};

export function createHandState(): HandState {
  return { mode: 'free', ball: false, t: 0 };
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/**
 * One fixed step of the hand. Each state reads the step's edges once; a state entered this step
 * does not act on the same step's tap (fresh-press rule). Pickup is input-locked.
 */
export function stepHand(s: HandState, e: HandInput): HandOut {
  let loaded = false;
  let fired = false;
  if (e.downed) {
    s.mode = 'free';
    s.ball = false;
    s.t = 0;
  } else if (s.mode === 'picking') {
    s.t += e.dt;
    if (s.t >= e.pickupSec) {
      s.mode = 'free';
      s.ball = true;
      s.t = 0;
    }
  } else if (s.mode === 'loading') {
    if (e.interrupt) {
      s.mode = 'free';
      s.ball = false;
      s.t = 0;
    } else if (e.moving || !e.held || !e.nearCannon) {
      // Progress resets, the ball stays in hand. A new hold needs a fresh tap.
      s.mode = 'free';
      s.t = 0;
    } else {
      s.t += e.dt;
      if (s.t >= e.loadSec) {
        loaded = true;
        s.mode = 'free';
        s.ball = false;
        s.t = 0;
      }
    }
  } else if (s.mode === 'grip') {
    if (e.interrupt || e.tap || !e.nearCannon) s.mode = 'free';
  } else if (s.mode === 'aim') {
    if (e.interrupt || !e.nearCannon) s.mode = 'free';
    else if (e.tap) {
      fired = true;
      s.mode = 'free';
    }
  } else if (s.ball) {
    if (e.interrupt) {
      s.ball = false;
    } else if (e.tap) {
      if (!e.nearCannon) s.ball = false;
      else if (!e.loaded) {
        s.mode = 'loading';
        s.t = 0;
      }
    }
  } else if (e.tap) {
    if (e.nearPile && !e.loaded) {
      s.mode = 'picking';
      s.t = 0;
    } else if (e.nearRear && !e.loaded) {
      s.mode = 'grip';
    } else if (e.nearCannon && e.loaded) {
      s.mode = 'aim';
    }
  }

  let pose: CannonPose = 'none';
  let progress = 0;
  if (s.mode === 'picking') {
    pose = 'pickup';
    progress = clamp01(s.t / e.pickupSec);
  } else if (s.mode === 'loading') {
    pose = 'load';
    progress = clamp01(s.t / e.loadSec);
  } else if (s.mode === 'grip') {
    pose = e.fwd > 0 ? 'push' : e.fwd < 0 ? 'pull' : 'grip';
  } else if (s.ball) {
    pose = 'carry';
  }
  return { pose, progress, loaded, fired };
}

/** Barrel elevation step (dir +1 raises, -1 lowers), rate-limited and clamped to the band. */
export function stepElevation(
  curDeg: number,
  dir: number,
  rateDegPerSec: number,
  dt: number,
  minDeg: number,
  maxDeg: number,
): number {
  return Math.min(maxDeg, Math.max(minDeg, curDeg + dir * rateDegPerSec * dt));
}

/** Barrel yaw step (dir +1 or -1), rate-limited. Radians. */
export function stepTurn(cur: number, dir: number, rateRad: number, dt: number): number {
  return cur + dir * rateRad * dt;
}

/**
 * Cannon displacement for one step along the barrel's flat direction. fwd +1 pushes (W), -1
 * pulls (S). Zero when idle or blocked; the caller decides blocked (box, hero, hero distance).
 */
export function stepPush(
  yaw: number,
  fwd: number,
  pushMps: number,
  pullMps: number,
  dt: number,
  blocked: boolean,
): { x: number; z: number } {
  if (blocked || fwd === 0) return { x: 0, z: 0 };
  const d = fwd > 0 ? pushMps * dt : -pullMps * dt;
  return { x: Math.sin(yaw) * d, z: Math.cos(yaw) * d };
}

/** Hero stand point behind the cannon centre on the barrel axis; `offset` is the stand distance. */
export function rearPoint(
  x: number,
  z: number,
  yaw: number,
  offset: number,
): { x: number; z: number } {
  return { x: x - Math.sin(yaw) * offset, z: z - Math.cos(yaw) * offset };
}

/**
 * Hero drive while gripping (push/pull) or aiming (speed 0). Null in any other state. The hero
 * walks to the rear point; pulling plays the legs backwards.
 */
export function driveFor(
  mode: HandMode,
  fwd: number,
  cannon: { x: number; z: number; yaw: number },
  rearOffset: number,
  pushMps: number,
  pullMps: number,
): HeroDrive | null {
  if (mode !== 'grip' && mode !== 'aim') return null;
  const rp = rearPoint(cannon.x, cannon.z, cannon.yaw, rearOffset);
  const speedMps = mode === 'grip' ? (fwd > 0 ? pushMps : fwd < 0 ? pullMps : 0) : 0;
  return { x: rp.x, z: rp.z, yaw: cannon.yaw, speedMps, backwards: mode === 'grip' && fwd < 0 };
}

/** Camera yaw for aiming: from behind the barrel, swung by a side offset (radians in, out). */
export function aimCamYaw(barrelYaw: number, sideDeg: number): number {
  return barrelYaw + Math.PI + (sideDeg * Math.PI) / 180;
}
