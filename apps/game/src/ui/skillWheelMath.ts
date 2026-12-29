/** Pure helpers for the skill wheel (no DOM): slice picking, cursor spring, grow-in ease. */

const TAU = Math.PI * 2;

/**
 * Slice under a cursor offset from the wheel centre, or -1 inside the deadzone.
 * Slice 0 is centred on straight up; slices run clockwise (screen y points down).
 */
export function sliceIndexAt(dx: number, dy: number, count: number, deadzonePx: number): number {
  if (dx * dx + dy * dy < deadzonePx * deadzonePx) return -1;
  let a = Math.atan2(dx, -dy);
  if (a < 0) a += TAU;
  const sector = TAU / count;
  return Math.floor(((a + sector / 2) % TAU) / sector);
}

/** Clockwise-from-up angle of slice i's centre, in radians. */
export function sliceAngle(i: number, count: number): number {
  return (i * TAU) / count;
}

/** Clamp a point to a disc of radius maxPx around the origin. */
export function clampRadius(x: number, y: number, maxPx: number): { x: number; y: number } {
  const d = Math.hypot(x, y);
  if (d <= maxPx || d < 1e-6) return { x, y };
  const k = maxPx / d;
  return { x: x * k, y: y * k };
}

export type Gum = { ox: number; oy: number; vx: number; vy: number };

export function createGum(): Gum {
  return { ox: 0, oy: 0, vx: 0, vy: 0 };
}

/** Damped spring step toward (tx, ty). Mutates g; semi-implicit Euler. */
export function stepGum(g: Gum, tx: number, ty: number, dt: number, k: number, damp: number): void {
  g.vx += ((tx - g.ox) * k - g.vx * damp) * dt;
  g.vy += ((ty - g.oy) * k - g.vy * damp) * dt;
  g.ox += g.vx * dt;
  g.oy += g.vy * dt;
}

/** Ease-out with a small overshoot: 0 → 1, passing 1 briefly. Used for the wheel's grow-in. */
export function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  const u = t - 1;
  return 1 + c3 * u * u * u + c1 * u * u;
}

/** Ease-out cubic: 0 → 1, no overshoot. Used for the wheel's rotation settle. */
export function easeOutCubic(t: number): number {
  const u = 1 - t;
  return 1 - u * u * u;
}
