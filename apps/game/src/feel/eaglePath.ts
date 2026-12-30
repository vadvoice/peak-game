import { EAGLE_TUNING } from '@peak/game-config';

/**
 * Diving Eagle path: pure math, no three.js, no DOM, no physics. The eagle flies in behind the hero,
 * circles once, climbs above him, folds its wings and dives onto the target. Angles: `yaw` is the
 * heading about +Y (atan2(dx, dz), matches a three.js rotation.y on a +Z-forward model); `pitch` is
 * nose-down positive (matches rotation.x on the same model). Lengths in m, times in s.
 */

const S = EAGLE_TUNING.strike;
const FLAP_HZ = EAGLE_TUNING.model.flapHz;

export type EaglePhase = 'approach' | 'circle' | 'climb' | 'fold' | 'dive' | 'impact';

export type EaglePhaseAt = { phase: EaglePhase; progress: number };

export type EaglePoint = { x: number; y: number; z: number };

export type EaglePose = EaglePoint & {
  phase: EaglePhase;
  /** Heading about +Y (rad). */
  yaw: number;
  /** Nose-down positive (rad). */
  pitch: number;
  /** 0..1 wing beat strength; the caller accumulates flap phase at `flapHz` while this is > 0. */
  flapAmp: number;
  /** Trident fold, 0 = wings open, 1 = folded. */
  fold: number;
};

/** Phase order and durations (s). Impact is the instant after the last phase. */
export const EAGLE_PHASE_SEC: Readonly<Record<Exclude<EaglePhase, 'impact'>, number>> = {
  approach: S.approachSec,
  circle: S.circleSec,
  climb: S.climbSec,
  fold: S.foldSec,
  dive: S.diveSec,
};

const ORDER: readonly Exclude<EaglePhase, 'impact'>[] = ['approach', 'circle', 'climb', 'fold', 'dive'];

/** Total strike time from cast to impact (s). */
export const EAGLE_STRIKE_SEC = ORDER.reduce((sum, p) => sum + EAGLE_PHASE_SEC[p], 0);

/** Phase and progress (0..1) at `elapsedSec` since cast. Fills `out`, returns its phase. */
export function phaseAt(elapsedSec: number, out: EaglePhaseAt): EaglePhase {
  let start = 0;
  for (const phase of ORDER) {
    const end = start + EAGLE_PHASE_SEC[phase];
    if (elapsedSec < end) {
      out.phase = phase;
      out.progress = (elapsedSec - start) / EAGLE_PHASE_SEC[phase];
      return phase;
    }
    start = end;
  }
  out.phase = 'impact';
  out.progress = 1;
  return 'impact';
}

const clamp01 = (t: number): number => (t < 0 ? 0 : t > 1 ? 1 : t);
const smooth = (t: number): number => t * t * (3 - 2 * t);
const easeOutCubic = (t: number): number => 1 - (1 - t) ** 3;

// Scratch for the numeric heading; reused so the per-frame call allocates nothing.
const _a: EaglePoint = { x: 0, y: 0, z: 0 };
const _b: EaglePoint = { x: 0, y: 0, z: 0 };

/**
 * Raw position of one phase at progress `p` (no clamp of its own). Entry direction `e` is behind
 * the hero; the circle starts at the entry point and loops once around him.
 */
function place(
  phase: EaglePhase,
  p: number,
  hero: EaglePoint,
  ex: number,
  ez: number,
  target: EaglePoint,
  out: EaglePoint,
): void {
  const R = S.circleRadiusM;
  if (phase === 'approach') {
    const s = smooth(p);
    const ox = hero.x + ex * S.approachFromM;
    const oz = hero.z + ez * S.approachFromM;
    const sx = hero.x + ex * R;
    const sz = hero.z + ez * R;
    out.x = ox + (sx - ox) * s;
    out.z = oz + (sz - oz) * s;
    out.y = hero.y + S.approachAltM + (S.circleAltM - S.approachAltM) * s;
  } else if (phase === 'circle') {
    // One full loop; theta 0 is the entry point, so the loop closes on its own start.
    const th = p * Math.PI * 2;
    const c = Math.cos(th);
    const sn = Math.sin(th);
    out.x = hero.x + R * (c * ex - sn * ez);
    out.z = hero.z + R * (c * ez + sn * ex);
    out.y = hero.y + S.circleAltM;
  } else if (phase === 'climb') {
    const s = easeOutCubic(p);
    const k = R * (1 - s);
    out.x = hero.x + ex * k;
    out.z = hero.z + ez * k;
    out.y = hero.y + S.circleAltM + (S.climbAltM - S.circleAltM) * s;
  } else if (phase === 'impact') {
    out.x = target.x;
    out.y = target.y;
    out.z = target.z;
  } else {
    // fold hovers at the apex; dive runs apex -> target with the speed ramping from rest.
    const apexX = hero.x;
    const apexY = hero.y + S.climbAltM;
    const apexZ = hero.z;
    const s = phase === 'dive' ? p * p : 0;
    out.x = apexX + (target.x - apexX) * s;
    out.y = apexY + (target.y - apexY) * s;
    out.z = apexZ + (target.z - apexZ) * s;
  }
}

/**
 * Full pose at (phase, progress). `facing` is the hero's unit XZ look direction; `target` is the
 * dive end (a hostile's position or the ground point ahead). Writes into `out`.
 */
export function eaglePoseAt(
  phase: EaglePhase,
  progress: number,
  hero: EaglePoint,
  facing: { x: number; z: number },
  target: EaglePoint,
  out: EaglePose,
): void {
  const len = Math.hypot(facing.x, facing.z);
  const fx = len > 1e-6 ? facing.x / len : 0;
  const fz = len > 1e-6 ? facing.z / len : 1;
  // Entry direction: behind the hero, so the eagle comes in from his back.
  const ex = -fx;
  const ez = -fz;

  const p = clamp1(progress);
  place(phase, p, hero, ex, ez, target, out);
  out.phase = phase;

  // Heading from a short central difference inside the same phase (clamped at the ends).
  const h = 1e-3;
  const pa = clamp1(p + h);
  const pb = clamp1(p - h);
  place(phase, pa, hero, ex, ez, target, _a);
  place(phase, pb, hero, ex, ez, target, _b);
  let vx = _a.x - _b.x;
  let vy = _a.y - _b.y;
  let vz = _a.z - _b.z;
  let speed = Math.hypot(vx, vy, vz);
  if (speed < 1e-9) {
    // Hovering or landed: point at the target, else along the hero's facing.
    vx = target.x - out.x;
    vy = target.y - out.y;
    vz = target.z - out.z;
    speed = Math.hypot(vx, vy, vz);
    if (speed < 1e-6) {
      vx = fx;
      vy = 0;
      vz = fz;
    }
  }
  out.yaw = Math.atan2(vx, vz);
  out.pitch = Math.atan2(-vy, Math.hypot(vx, vz));

  // Wings: flap through the climb, fade out as they fold, stay folded on the dive.
  const fold = phase === 'fold' ? smooth(p) : phase === 'dive' || phase === 'impact' ? 1 : 0;
  out.fold = fold;
  out.flapAmp = phase === 'dive' || phase === 'impact' ? 0 : phase === 'fold' ? 1 - fold : 1;
}

function clamp1(t: number): number {
  return clamp01(t);
}

/** Flap phase rate while flying (rad/s). The caller integrates it. */
export const EAGLE_FLAP_RAD_PER_SEC = FLAP_HZ * Math.PI * 2;

/**
 * Strike gate: one cast at a time, and the cooldown starts when the blast lands (not at cast).
 * Mutates `g`; pure otherwise.
 */
export type StrikeGate = { active: boolean; cooldownSec: number };

export const createStrikeGate = (): StrikeGate => ({ active: false, cooldownSec: 0 });

export const canStrike = (g: StrikeGate): boolean => !g.active && g.cooldownSec <= 0;

/** Marks a cast as running. False (and no change) when busy or on cooldown. */
export function beginStrike(g: StrikeGate): boolean {
  if (!canStrike(g)) return false;
  g.active = true;
  return true;
}

/** Blast landed: the cast ends and the cooldown starts. */
export function landStrike(g: StrikeGate, cooldownSec: number): void {
  g.active = false;
  g.cooldownSec = cooldownSec;
}

export function tickStrikeGate(g: StrikeGate, dt: number): void {
  if (g.cooldownSec > 0) g.cooldownSec = Math.max(0, g.cooldownSec - dt);
}
