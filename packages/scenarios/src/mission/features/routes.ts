// Traveller loops: an out-and-back walk along one shoulder of the road. Pure: no three.js, no apps/* imports.
import { dist } from '../math';
import type { MapSpec, Rng, RouteSpec, Vec2 } from '../types';
import { openSpot } from './rules';

/** The road offset `offM` to `side` (+1 or -1, relative to the walking direction), with mitred joints. */
function shoulderLine(road: readonly Vec2[], side: number, offM: number): Vec2[] {
  const normal = (a: Vec2, b: Vec2): Vec2 => {
    const l = dist(a, b) || 1;
    return { x: (-(b.z - a.z) / l) * side, z: ((b.x - a.x) / l) * side };
  };
  return road.map((v, i) => {
    const prev = road[i - 1];
    const next = road[i + 1];
    const n1 = prev ? normal(prev, v) : normal(v, next!);
    const n2 = next ? normal(v, next) : n1;
    const mx = n1.x + n2.x;
    const mz = n1.z + n2.z;
    const ml = Math.hypot(mx, mz);
    if (ml < 1e-9) return { x: v.x + n1.x * offM, z: v.z + n1.z * offM };
    const ux = mx / ml;
    const uz = mz / ml;
    const k = offM / (ux * n1.x + uz * n1.z); // mitre: the offset stays offM from both segments
    return { x: v.x + ux * k, z: v.z + uz * k };
  });
}

/** Resamples a polyline every `stepM` metres. Points closer than `minM` to the last kept one are dropped (no slivers, so a heading is well defined). */
function densify(line: readonly Vec2[], stepM = 1, minM = 0.05): Vec2[] {
  const out: Vec2[] = [line[0]!];
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i]!;
    const b = line[i + 1]!;
    const n = Math.max(1, Math.round(dist(a, b) / stepM));
    for (let k = 1; k <= n; k++) {
      const p = { x: a.x + ((b.x - a.x) * k) / n, z: a.z + ((b.z - a.z) * k) / n };
      if (dist(p, out[out.length - 1]!) >= minM) out.push(p);
    }
  }
  return out;
}

/** Start points tried per loop before the group falls back to standing still. */
const WINDOW_TRIES = 16;

/**
 * A loop of `lenM` metres along the shoulder at `offM` to `side`, somewhere on the road. Null when any point
 * of the stretch is not open (yard, settlement, river bed, spec point, too close to the road) or the road is too short.
 * shortcut: the loop is out-and-back, so a walker turns on the spot at each end; upgrade to a smooth turn when visible.
 */
export function planRoute(spec: MapSpec, rng: Rng, side: number, offM: number, lenM: number): Vec2[] | null {
  const pts = densify(shoulderLine(spec.road.points, side, offM));
  const n = Math.round(lenM);
  if (pts.length <= n + 1) return null;
  const open = openSpot(spec, 0.5);
  // A few start points along the road; the first stretch that is open end to end wins.
  for (let tries = 0; tries < WINDOW_TRIES; tries += 1) {
    const i0 = Math.floor(rng() * (pts.length - n));
    const win = pts.slice(i0, i0 + n + 1);
    if (!win.every((p) => open(p.x, p.z))) continue;
    // Out along the window, then back; the closing edge runs from the last point to the first.
    return [...win, ...win.slice(1, -1).reverse()];
  }
  return null;
}

/** Position (x, z) and heading (rotY, model forward is +z) of a routed piece `t` seconds after its spawn. */
export function pointOnRoute(route: RouteSpec, t: number): { x: number; z: number; rotY: number } {
  const pts = route.points;
  const n = pts.length;
  let total = 0;
  for (let i = 0; i < n; i++) total += dist(pts[i]!, pts[(i + 1) % n]!);
  let s = (((route.startM + route.speedMps * t) % total) + total) % total;
  for (let i = 0; i < n; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % n]!;
    const len = dist(a, b);
    if (len > 0 && s <= len) {
      const f = s / len;
      return { x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f, rotY: Math.atan2(b.x - a.x, b.z - a.z) };
    }
    s -= len;
  }
  return { x: pts[0]!.x, z: pts[0]!.z, rotY: 0 };
}
