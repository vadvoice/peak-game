// Ponds: small shallow water discs in the open. Marsh (lily pads) is not planned: no lily model is shipped.
// Tunables live in CONFIG.missionWater. The builder (apps/game build/water.ts) makes one disc per pond.
import { CONFIG } from '@peak/game-config';
import { between, dist, distPointPolyline, pickInt } from '../math';
import type { FeaturePiece, MapSpec, Rng } from '../types';
import { FEATURE_AREA, openSpot } from './rules';

/** Piece name for a pond. Not a kit file: the builder draws it as a water disc. */
export const POND_PIECE = 'pond';

export function planPonds(spec: MapSpec, rng: Rng): FeaturePiece[] {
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
    out.push({ x, z, piece: POND_PIECE, rotY: 0 });
  }
  return out;
}
