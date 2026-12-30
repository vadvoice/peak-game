// Pure maths for the mission layer: seeded RNG, rounding, distances. No engine imports.
import type { Rng, Vec2 } from './types';

/** Mulberry32 over `seed` mixed with `attempt`. Same inputs give the same stream. */
export function rngFor(seed: number, attempt: number): Rng {
  let a = (seed ^ Math.imul(attempt, 0x9e3779b9)) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Rounds to millimetres so JSON output stays short and stable. */
export const mm = (v: number): number => Math.round(v * 1000) / 1000;

export const between = (rng: Rng, lo: number, hi: number): number => mm(lo + rng() * (hi - lo));
export const pickInt = (rng: Rng, lo: number, hi: number): number => lo + Math.floor(rng() * (hi - lo + 1));
export const pick = <T>(rng: Rng, items: readonly T[]): T => items[Math.floor(rng() * items.length)];

export function shuffle<T>(rng: Rng, items: readonly T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export const dist = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.z - b.z);

export function distPointSegment(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len2 = dx * dx + dz * dz;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.z - (a.z + t * dz));
}

export function distPointPolyline(p: Vec2, pts: readonly Vec2[]): number {
  let best = Infinity;
  for (let i = 0; i + 1 < pts.length; i++) best = Math.min(best, distPointSegment(p, pts[i], pts[i + 1]));
  return best;
}

const EPS = 1e-9;

/** Point where segment ab crosses segment cd (both ends inclusive), or null. */
function segmentCrossing(a: Vec2, b: Vec2, c: Vec2, d: Vec2): Vec2 | null {
  const rx = b.x - a.x;
  const rz = b.z - a.z;
  const sx = d.x - c.x;
  const sz = d.z - c.z;
  const den = rx * sz - rz * sx;
  if (Math.abs(den) < EPS) return null;
  const qx = c.x - a.x;
  const qz = c.z - a.z;
  const t = (qx * sz - qz * sx) / den;
  const u = (qx * rz - qz * rx) / den;
  if (t < -EPS || t > 1 + EPS || u < -EPS || u > 1 + EPS) return null;
  return { x: a.x + t * rx, z: a.z + t * rz };
}

/** Distinct points where polyline p crosses polyline q. */
export function polylineCrossings(p: readonly Vec2[], q: readonly Vec2[]): Vec2[] {
  const out: Vec2[] = [];
  for (let i = 0; i + 1 < p.length; i++) {
    for (let j = 0; j + 1 < q.length; j++) {
      const c = segmentCrossing(p[i], p[i + 1], q[j], q[j + 1]);
      if (c && !out.some((o) => dist(o, c) < 1e-3)) out.push(c);
    }
  }
  return out;
}

/** x of a polyline that is monotone in z, at height z (linear between vertices). */
export function xAtZ(pts: readonly Vec2[], z: number): number {
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    if ((z - a.z) * (z - b.z) <= 0 && a.z !== b.z) return a.x + ((z - a.z) * (b.x - a.x)) / (b.z - a.z);
  }
  throw new Error(`xAtZ: z ${z} outside the polyline`);
}

/** Unit direction of the polyline segment nearest to p. */
export function nearestSegmentDir(pts: readonly Vec2[], p: Vec2): Vec2 {
  let best = Infinity;
  let dir: Vec2 = { x: 1, z: 0 };
  for (let i = 0; i + 1 < pts.length; i++) {
    const d = distPointSegment(p, pts[i], pts[i + 1]);
    if (d < best) {
      best = d;
      const len = dist(pts[i], pts[i + 1]) || 1;
      dir = { x: (pts[i + 1].x - pts[i].x) / len, z: (pts[i + 1].z - pts[i].z) / len };
    }
  }
  return dir;
}

/** Closest distance from a polyline to an axis-aligned rectangle (sampled every 0.25 m along the line). */
export function distPolylineRect(pts: readonly Vec2[], cx: number, cz: number, hx: number, hz: number): number {
  let best = Infinity;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const n = Math.max(1, Math.ceil(dist(a, b) / 0.25));
    for (let k = 0; k <= n; k++) {
      const x = a.x + ((b.x - a.x) * k) / n;
      const z = a.z + ((b.z - a.z) * k) / n;
      best = Math.min(best, Math.hypot(Math.max(Math.abs(x - cx) - hx, 0), Math.max(Math.abs(z - cz) - hz, 0)));
    }
  }
  return best;
}
