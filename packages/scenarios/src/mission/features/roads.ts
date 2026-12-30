// Roads layer: a bridge on each ford, a signpost on the approach to each point of interest, and loose stones
// on the road before the fort gate (paved stretch). Pure planning; the builder (apps/game build/roads.ts) turns
// the pieces into scene objects and skips any piece with no shipped model.
import { CONFIG } from '@peak/game-config';
import { between, dist, distPointPolyline, mm, pickInt } from '../math';
import type { FeaturePiece, FeatureKind, MapSpec, Rng, Vec2 } from '../types';
import { GATE_CLEAR_M } from '../gen/constants';
import { FEATURE_AREA } from './rules';

export const ROAD_KINDS: readonly FeatureKind[] = ['bridge', 'signpost', 'paved'];
export const isRoadKind = (kind: FeatureKind): boolean => ROAD_KINDS.includes(kind);

/** Kenney nature-kit names; the bridge and sign files are not shipped yet, so the builder skips them. */
export const BRIDGE_PIECE = 'bridge_stoneRound';
export const SIGN_PIECE = 'sign';
export const STONE_PIECES = ['rock_smallA', 'rock_smallB'] as const;

// shortcut: tunables live here, not in CONFIG; move to CONFIG.missionFeatures.roads when the layer is playtested.
const ROADS = {
  /** Signpost: distance along the road from the point, and off the road edge. */
  signBackM: [6, 40] as const,
  signOffM: [3, 5] as const,
  signAttempts: 40,
  /** Fixed scan along the road when the random draws miss (metres each way, 1 m steps). */
  signScanM: 60,
  /** Paved stretch: road arc length before the gate, and stone count. */
  pavedNearM: 6,
  pavedFarM: 20,
  stones: [10, 16] as const,
  stoneAttempts: 6,
  /** Loose stones keep this gap from each other (m). */
  stoneGapM: 0.8,
};

const TAU = Math.PI * 2;

/** Arc length from the road's start to the point on it nearest `p`. */
function arcOf(pts: readonly Vec2[], p: Vec2): number {
  let best = Infinity;
  let at = 0;
  let acc = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const t = Math.min(1, Math.max(0, ((p.x - a.x) * (b.x - a.x) + (p.z - a.z) * (b.z - a.z)) / (len * len)));
    const d = dist(p, { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
    if (d < best) {
      best = d;
      at = acc + t * len;
    }
    acc += len;
  }
  return at;
}

/** The road point at arc length `s` (clamped to the road), with the unit direction of its segment. */
function arcAt(pts: readonly Vec2[], s: number): { x: number; z: number; dx: number; dz: number } {
  let left = Math.max(0, s);
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    if (left <= len || i === pts.length - 2) {
      const t = Math.min(1, left / len);
      return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, dx: (b.x - a.x) / len, dz: (b.z - a.z) / len };
    }
    left -= len;
  }
  throw new Error('road has fewer than two points');
}

/** One bridge per ford, centred on the crossing, its long axis along the road. */
export function planBridges(spec: MapSpec): FeaturePiece[] {
  return spec.pois
    .filter((p) => p.kind === 'ford')
    .map((f) => {
      const r = arcAt(spec.road.points, arcOf(spec.road.points, f));
      return { x: f.x, z: f.z, piece: BRIDGE_PIECE, rotY: mm(Math.atan2(r.dx, r.dz)) };
    });
}

/**
 * A sign is small and sits on the verge, so it may stand inside a settlement radius; it keeps off every yard,
 * the river bed, the road edge by `signOffM[0]`, and every spec point (as the other features do).
 */
function signSpot(spec: MapSpec): (x: number, z: number) => boolean {
  const fc = CONFIG.missionFeatures;
  const hw = spec.road.halfWidthM;
  const points: Vec2[] = [spec.start, ...spec.objects, ...spec.garrison, ...spec.pois.flatMap((p) => p.slots)];
  return (x, z) => {
    const p = { x, z };
    if (distPointPolyline(p, spec.road.points) < hw + ROADS.signOffM[0]) return false;
    if (spec.river && distPointPolyline(p, spec.river.centreline) < spec.river.halfWidthM + fc.riverMarginM) return false;
    for (const q of spec.pois) {
      if (Math.abs(x - q.x) <= q.footprint.halfXM + fc.yardMarginM && Math.abs(z - q.z) <= q.footprint.halfZM + fc.yardMarginM) return false;
    }
    return points.every((o) => dist(o, p) >= fc.pointClearM);
  };
}

/**
 * One signpost per point of interest: on the verge, on the start side of the point (else past it), on the side
 * the point lies on, off the road edge by `signOffM`. Random draws first; if none fits, a fixed scan.
 */
export function planSignposts(spec: MapSpec, rng: Rng): FeaturePiece[] {
  const hw = spec.road.halfWidthM;
  const open = signSpot(spec);
  const out: FeaturePiece[] = [];
  for (const poi of spec.pois) {
    const at = arcOf(spec.road.points, poi);
    // Verge side (+1 or -1) of the road at arc `s` that faces the point.
    const sideToward = (s: number): number => {
      const r = arcAt(spec.road.points, s);
      return (poi.x - r.x) * -r.dz + (poi.z - r.z) * r.dx < 0 ? -1 : 1;
    };
    // The sign at arc `s` on verge `side`, `offM` past the road edge; null when the spot does not fit.
    const signAt = (s: number, side: number, offM: number): FeaturePiece | null => {
      const r = arcAt(spec.road.points, s);
      const x = mm(r.x - r.dz * side * (hw + offM));
      const z = mm(r.z + r.dx * side * (hw + offM));
      if (!open(x, z)) return null;
      return { x, z, piece: SIGN_PIECE, rotY: mm(Math.atan2(r.dx, r.dz)) };
    };
    let placed: FeaturePiece | null = null;
    for (let t = 0; t < ROADS.signAttempts && !placed; t++) {
      // Start side first (the approach); past the point only when no start-side spot is open.
      const dir = t < ROADS.signAttempts / 2 ? -1 : 1;
      const s = at + dir * between(rng, ROADS.signBackM[0], ROADS.signBackM[1]);
      const own = sideToward(s);
      const offM = between(rng, ROADS.signOffM[0], ROADS.signOffM[1]);
      placed = signAt(s, own, offM) ?? signAt(s, -own, offM);
    }
    for (let k = 0; k <= ROADS.signScanM && !placed; k++) {
      for (const dir of [-1, 1]) {
        for (const side of [-1, 1]) placed ??= signAt(at + dir * k, side, ROADS.signOffM[0]);
      }
    }
    if (placed) out.push(placed);
  }
  return out;
}

/** Loose stones on the road between `pavedNearM` and `pavedFarM` before the fort gate. Stones may lie on the road. */
export function planPaved(spec: MapSpec, rng: Rng): FeaturePiece[] {
  const pts = spec.road.points;
  const gateArc = arcOf(pts, spec.objective.gate);
  const lo = Math.max(0, gateArc - ROADS.pavedFarM);
  const hi = Math.max(lo, gateArc - ROADS.pavedNearM);
  const hw = spec.road.halfWidthM;
  const river = spec.river;
  const n = pickInt(rng, ROADS.stones[0], ROADS.stones[1]);
  const out: FeaturePiece[] = [];
  for (let i = 0; i < n; i++) {
    for (let t = 0; t < ROADS.stoneAttempts; t++) {
      const r = arcAt(pts, between(rng, lo, hi));
      const across = between(rng, -hw * 0.8, hw * 0.8);
      const x = mm(r.x - r.dz * across);
      const z = mm(r.z + r.dx * across);
      if (!pavedSpot(spec, x, z, river)) continue;
      if (out.some((o) => dist(o, { x, z }) < ROADS.stoneGapM)) continue;
      out.push({ x, z, piece: STONE_PIECES[i % STONE_PIECES.length]!, rotY: mm(rng() * TAU) });
      break;
    }
  }
  return out;
}

/** Stones may sit on the road but not in a yard, a settlement radius, the river bed, the gate's clear space or a spec point. */
function pavedSpot(spec: MapSpec, x: number, z: number, river: MapSpec['river']): boolean {
  const cfg = FEATURE_AREA;
  if (Math.abs(x) > cfg.halfWidthM || z < cfg.minZ || z > cfg.maxZ) return false;
  const p = { x, z };
  if (river && distPointPolyline(p, river.centreline) < river.halfWidthM + 1) return false;
  if (dist(p, spec.objective.gate) < GATE_CLEAR_M) return false;
  return true;
}

