// Ponds: small shallow water discs in the open. Marsh: lily pads scattered on a pond (only near a pond).
// Tunables live in CONFIG.missionWater. The builder (apps/game build/water.ts) makes one disc per pond.
import { CONFIG } from '@peak/game-config';
import { between, dist, distPointPolyline, mm, pickInt } from '../math';
import type { FeaturePiece, MapSpec, Rng } from '../types';
import { FEATURE_AREA, clearOf, openSpot, radiusOf } from './rules';

/** Piece name for a pond. Not a kit file: the builder draws it as a water disc. */
export const POND_PIECE = 'pond';
/** Lily pad pieces: shipped kit files under models/nature/ (lily_small.glb, lily_large.glb). */
export const LILY_PIECES = ['lily_small', 'lily_large'] as const;
export function planPonds(spec: MapSpec, rng: Rng, taken: readonly FeaturePiece[]): FeaturePiece[] {
  const c = CONFIG.missionWater.pond;
  const fc = CONFIG.missionFeatures;
  const r = c.radiusM;
  const want = pickInt(rng, c.count[0], c.count[1]);
  // The disc edge, not the centre, must clear the road, so the road margin grows by the radius.
  const open = openSpot(spec, c.roadClearM + r);
  const points = [spec.start, ...spec.objects, ...spec.garrison, ...spec.pois.flatMap((p) => p.slots)];
  const out: FeaturePiece[] = [];
  for (let t = 0; t < c.attempts && out.length < want; t++) {
    const x = between(rng, -FEATURE_AREA.halfWidthM, FEATURE_AREA.halfWidthM);
    const z = between(rng, FEATURE_AREA.minZ, FEATURE_AREA.maxZ);
    const p = { x, z };
    if (!open(x, z)) continue;
    if (spec.river && distPointPolyline(p, spec.river.centreline) < spec.river.halfWidthM + c.riverClearM + r) continue;
    // Yard and settlement rules as in openSpot, with the disc radius added.
    const inYard = spec.pois.some(
      (q) => Math.abs(x - q.x) <= q.footprint.halfXM + fc.yardMarginM + r && Math.abs(z - q.z) <= q.footprint.halfZM + fc.yardMarginM + r,
    );
    if (inYard) continue;
    const inSettlement = spec.pois.some((q) => dist(p, q) < Math.hypot(q.footprint.halfXM, q.footprint.halfZM) + fc.settlementPadM + r);
    if (inSettlement) continue;
    if (points.some((o) => dist(p, o) < fc.pointClearM + r)) continue;
    if (out.some((o) => dist(o, p) < c.spacingM)) continue;
    if (!clearOf([...taken, ...out], x, z, r)) continue;
    out.push({ x, z, piece: POND_PIECE, rotY: 0 });
  }
  return out;
}

/** Marsh: lily pads on a pond. Each pond rolls once for a marsh; a marsh short of padCount[0] pads is dropped. */
export function planMarshes(spec: MapSpec, rng: Rng, taken: readonly FeaturePiece[]): FeaturePiece[] {
  const c = CONFIG.missionWater.marsh;
  // Pads float on the disc, which already clears road, river, yards and settlements; openSpot re-checks them.
  const open = openSpot(spec, 0);
  // Pads may sit inside their own pond disc, so the disc itself is not a blocker.
  const solid = taken.filter((p) => p.piece !== POND_PIECE);
  const out: FeaturePiece[] = [];
  for (const pond of taken.filter((p) => p.piece === POND_PIECE)) {
    if (rng() >= c.chance) continue;
    const want = pickInt(rng, c.padCount[0], c.padCount[1]);
    const start = out.length;
    for (let t = 0; t < c.attempts && out.length - start < want; t++) {
      const a = rng() * Math.PI * 2;
      const d = c.radiusM * Math.sqrt(rng());
      const x = mm(pond.x + d * Math.cos(a));
      const z = mm(pond.z + d * Math.sin(a));
      if (!open(x, z)) continue;
      if (out.some((o) => dist(o, { x, z }) < c.spacingM)) continue;
      if (!clearOf([...solid, ...out], x, z, radiusOf('lily_small'))) continue;
      const piece = rng() < c.largeChance ? 'lily_large' : 'lily_small';
      out.push({ x, z, piece, rotY: between(rng, 0, Math.PI * 2) });
    }
    if (out.length - start < c.padCount[0]) out.length = start;
  }
  return out;
}
