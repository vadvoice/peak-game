/** Pure helpers for the skill wheel (no DOM): slice picking, gum spring, snap, sparks. */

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

/**
 * Where a node is pulled to while the cursor is on its way: toward the cursor by gain, capped.
 * Writes into out (no allocation).
 */
export function gumTarget(
  cursorX: number,
  cursorY: number,
  nodeX: number,
  nodeY: number,
  gain: number,
  maxPx: number,
  out: { x: number; y: number },
): void {
  const dx = cursorX - nodeX;
  const dy = cursorY - nodeY;
  const d = Math.hypot(dx, dy);
  if (d < 1e-6) {
    out.x = 0;
    out.y = 0;
    return;
  }
  const len = Math.min(d * gain, maxPx);
  out.x = (dx / d) * len;
  out.y = (dy / d) * len;
}

/** Damped spring step toward (tx, ty). Mutates g; semi-implicit Euler. */
export function stepGum(g: Gum, tx: number, ty: number, dt: number, k: number, damp: number): void {
  g.vx += ((tx - g.ox) * k - g.vx * damp) * dt;
  g.vy += ((ty - g.oy) * k - g.vy * damp) * dt;
  g.ox += g.vx * dt;
  g.oy += g.vy * dt;
}

export function withinSnap(cursorX: number, cursorY: number, nodeX: number, nodeY: number, snapPx: number): boolean {
  const dx = cursorX - nodeX;
  const dy = cursorY - nodeY;
  return dx * dx + dy * dy <= snapPx * snapPx;
}

/** Preallocated particle pool: parallel typed arrays, no per-frame allocation. */
export type SparkPool = {
  /** Spawn n sparks at (x, y), each flying in a random direction at up to speedPx. */
  emit: (x: number, y: number, n: number, speedPx: number, lifeSec: number) => void;
  update: (dt: number) => void;
  /** Alive sparks, used to decide whether the overlay still needs drawing. */
  alive: () => number;
  /** Draw alive sparks as small squares; alpha follows life. Restores globalAlpha. */
  draw: (ctx: CanvasRenderingContext2D, color: string) => void;
};

export function createSparkPool(max: number): SparkPool {
  const x = new Float32Array(max);
  const y = new Float32Array(max);
  const vx = new Float32Array(max);
  const vy = new Float32Array(max);
  const life = new Float32Array(max);
  const maxLife = new Float32Array(max);
  let next = 0;
  let count = 0;
  return {
    emit(px, py, n, speedPx, lifeSec) {
      for (let i = 0; i < n; i++) {
        const j = next;
        next = (next + 1) % max;
        const a = Math.random() * TAU;
        const s = speedPx * (0.4 + 0.6 * Math.random());
        x[j] = px;
        y[j] = py;
        vx[j] = Math.cos(a) * s;
        vy[j] = Math.sin(a) * s;
        life[j] = lifeSec;
        maxLife[j] = lifeSec;
      }
      count = 0;
      for (let j = 0; j < max; j++) if (life[j] > 0) count++;
    },
    update(dt) {
      let alive = 0;
      for (let j = 0; j < max; j++) {
        if (life[j] <= 0) continue;
        life[j] -= dt;
        if (life[j] <= 0) continue;
        alive++;
        const drag = Math.max(0, 1 - 4 * dt);
        vx[j] *= drag;
        vy[j] *= drag;
        x[j] += vx[j] * dt;
        y[j] += vy[j] * dt;
      }
      count = alive;
    },
    alive: () => count,
    draw(ctx, color) {
      ctx.fillStyle = color;
      for (let j = 0; j < max; j++) {
        if (life[j] <= 0) continue;
        ctx.globalAlpha = life[j] / maxLife[j];
        ctx.fillRect(x[j] - 1.5, y[j] - 1.5, 3, 3);
      }
      ctx.globalAlpha = 1;
    },
  };
}
