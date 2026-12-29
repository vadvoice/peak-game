/** What the hero's hands and body are doing for a carried or gripped object this step. */
export type CannonPose =
  | 'none'
  | 'pickup'
  | 'carry'
  | 'load'
  | 'ram'
  | 'push'
  | 'pull'
  | 'grip'
  | 'light'
  | 'flinch'
  | 'crank'
  | 'traverse';

/**
 * Hero drive while gripping. The hero walks to (x, z) at `speedMps`, facing `yaw`.
 * `backwards` is true while pulling (S): the legs play backwards.
 */
export type HeroDrive = { x: number; z: number; yaw: number; speedMps: number; backwards: boolean };

/**
 * Pure hero-hand state machine and cannon motion maths for the lab cannon. No three.js, no Rapier.
 * E is the only action key. W/S and A/D are read by the caller as signed axes (fwd, turn).
 */

/** free: nothing held. picking/loading/grip/aim/fuse are timed or attached actions. fuse: linstock lit, shot after fuseSec. */
export type HandMode = 'free' | 'picking' | 'loading' | 'grip' | 'aim' | 'fuse';
/** `ball` is the carried ball (in both hands). `t` is the pickup or load timer. */
export type HandState = { mode: HandMode; ball: boolean; t: number };

export type HandInput = {
  dt: number;
  pickupSec: number;
  loadSec: number;
  fuseSec: number;
  fireHoldSec: number;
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
    // t is -1 from the entry press until E is released once; a release arms the hold.
    if (e.interrupt || !e.nearCannon) {
      s.mode = 'free';
      s.t = 0;
    } else if (!e.held) {
      s.t = 0;
    } else if (s.t >= 0) {
      s.t += e.dt;
      if (s.t >= e.fireHoldSec) {
        s.mode = 'fuse';
        s.t = 0;
      }
    }
  } else if (s.mode === 'fuse') {
    // Committed: a lit fuse ignores interrupts and reach. Downed cancels it (no shot).
    s.t += e.dt;
    if (s.t >= e.fuseSec) {
      fired = true;
      s.mode = 'free';
      s.t = 0;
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
      s.t = -1;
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
  } else if (s.mode === 'fuse') {
    pose = 'light';
    progress = clamp01(s.t / e.fuseSec);
  } else if (s.mode === 'grip') {
    pose = e.fwd > 0 ? 'push' : e.fwd < 0 ? 'pull' : 'grip';
  } else if (s.ball) {
    pose = 'carry';
  }
  return { pose, progress, loaded, fired };
}

/**
 * One step of a weighted barrel axis (elevation or traverse; the units are the caller's). Velocity
 * ramps toward dir * top at accel per second, and brakes to zero when dir is 0. It never passes
 * top and never reverses while braking, so the barrel stops without overshoot.
 */
export function stepAxis(
  cur: number,
  dir: number,
  vel: number,
  accel: number,
  top: number,
  dt: number,
): { pos: number; vel: number } {
  const target = Math.sign(dir) * top;
  const maxDv = accel * dt;
  const diff = target - vel;
  const nextVel = Math.abs(diff) <= maxDv ? target : vel + Math.sign(diff) * maxDv;
  return { pos: cur + nextVel * dt, vel: nextVel };
}

/** Ratchet clicks crossed moving from prev to next, one per whole `step` (same units as the inputs). */
export function detentCrossings(prev: number, next: number, step: number): number {
  return Math.abs(Math.floor(next / step) - Math.floor(prev / step));
}

/** Fraction 0..1 through the current detent, for the hero's crank or handspike pose. */
export function detentPhase(value: number, step: number): number {
  return ((value / step) % 1 + 1) % 1;
}

/** A flight that hit a destructible ploughs on while it has pierces left; anything else bursts. */
export function piercesThrough(pierces: number, pierceMax: number, hitsDestructible: boolean): boolean {
  return hitsDestructible && pierces < pierceMax;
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

/** Gunner stands this far (m) beside the rear point, on the hero's right: out of the recoil line. */
export const GUNNER_SIDE_M = 0.6;

/**
 * Hero drive. Gripping (push/pull) walks the hero to the rear point, legs follow the cannon.
 * Aiming and the fuse walk to the gunner spot beside the breech at push speed, then stand.
 * Null in any other state.
 */
export function driveFor(
  mode: HandMode,
  fwd: number,
  cannon: { x: number; z: number; yaw: number },
  rearOffset: number,
  pushMps: number,
  pullMps: number,
): HeroDrive | null {
  if (mode !== 'grip' && mode !== 'aim' && mode !== 'fuse') return null;
  const rp = rearPoint(cannon.x, cannon.z, cannon.yaw, rearOffset);
  if (mode === 'grip') {
    // Idle grip still walks back to the rear point, so a turn does not leave the hero behind.
    const speedMps = fwd < 0 ? pullMps : pushMps;
    return { x: rp.x, z: rp.z, yaw: cannon.yaw, speedMps, backwards: fwd < 0 };
  }
  const x = rp.x + Math.cos(cannon.yaw) * GUNNER_SIDE_M;
  const z = rp.z - Math.sin(cannon.yaw) * GUNNER_SIDE_M;
  return { x, z, yaw: cannon.yaw, speedMps: pushMps, backwards: false };
}

/** Camera yaw for aiming: from behind the barrel, swung by a side offset (radians in, out). */
export function aimCamYaw(barrelYaw: number, sideDeg: number): number {
  return barrelYaw + Math.PI + (sideDeg * Math.PI) / 180;
}

/** A ballistic point: position (m) and velocity (m/s). */
export type Ball = { x: number; y: number; z: number; vx: number; vy: number; vz: number };

/** One fixed-step ballistic update (semi-implicit Euler). Flight and aim preview both use it. */
export function stepBall(b: Ball, dt: number, gravity: number): void {
  b.vy += gravity * dt;
  b.x += b.vx * dt;
  b.y += b.vy * dt;
  b.z += b.vz * dt;
}

/** Unit barrel direction for a yaw (hero facing basis, +Z at yaw 0) and elevation in radians. */
export function barrelDir(yaw: number, elev: number): { x: number; y: number; z: number } {
  const c = Math.cos(elev);
  return { x: Math.sin(yaw) * c, y: Math.sin(elev), z: Math.cos(yaw) * c };
}
