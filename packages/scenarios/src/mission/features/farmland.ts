// Farmland: rectangular fields of crop rows (some fallow), with fence runs round the edge.
// Rows run along the field's local u axis; the field is rotated by `a`.
import { CONFIG } from '@peak/game-config';
import { between, mm, pick } from '../math';
import type { FeaturePiece, MapSpec, Rng } from '../types';
import { FEATURE_AREA, clearOf, drawCount, openSpot, radiusOf, regionWeight } from './rules';

export const FARMLAND_WEIGHTS: Record<string, number> = { steppe: 1, 'forest-steppe': 0.5 };
const CROPS = ['crops_wheatStageA', 'crops_wheatStageB', 'crops_cornStageC', 'crops_leafsStageB'];
const FALLOW = 'crops_dirtRow';
const FENCE = 'fence_simple';

type Field = { cx: number; cz: number; a: number; hu: number; hv: number };

/** Field-local (u, v) to world (x, z), as the planner rounds it. */
function worldXZ(f: Field, u: number, v: number): [number, number] {
  return [mm(f.cx + u * Math.cos(f.a) - v * Math.sin(f.a)), mm(f.cz + u * Math.sin(f.a) + v * Math.cos(f.a))];
}

export function planFarmland(spec: MapSpec, rng: Rng, taken: readonly FeaturePiece[]): FeaturePiece[] {
  const c = CONFIG.missionFeatures.farm;
  const open = openSpot(spec, c.roadClearM);
  const fields = drawCount(rng, c.count, regionWeight(spec.regionId, FARMLAND_WEIGHTS));
  const out: FeaturePiece[] = [];
  const placed: Array<{ x: number; z: number; r: number }> = [];
  for (let f = 0; f < fields; f++) {
    for (let t = 0; t < c.attempts; t++) {
      const field: Field = {
        cx: between(rng, -FEATURE_AREA.halfWidthM, FEATURE_AREA.halfWidthM),
        cz: between(rng, FEATURE_AREA.minZ, FEATURE_AREA.maxZ),
        a: between(rng, 0, Math.PI),
        hu: between(rng, c.fieldHalfM[0], c.fieldHalfM[1]),
        hv: between(rng, c.fieldHalfM[0], c.fieldHalfM[1]),
      };
      const r = Math.hypot(field.hu, field.hv);
      if (placed.some((o) => Math.hypot(o.x - field.cx, o.z - field.cz) < o.r + r + c.fieldGapM)) continue;
      // The spawn stands clear of every field: a field round the start would leave a bare patch under the hero.
      if (Math.hypot(field.cx - spec.start.x, field.cz - spec.start.z) < r + CONFIG.missionFeatures.heroClearM) continue;
      const pieces = fieldPieces(rng, field, open, [...taken, ...out]);
      if (pieces.length < c.minPieces) continue;
      placed.push({ x: field.cx, z: field.cz, r });
      out.push(...pieces);
      break;
    }
  }
  return out;
}

function fieldPieces(rng: Rng, f: Field, open: (x: number, z: number) => boolean, others: readonly FeaturePiece[]): FeaturePiece[] {
  const c = CONFIG.missionFeatures.farm;
  const cos = Math.cos(f.a);
  const sin = Math.sin(f.a);
  const out: FeaturePiece[] = [];
  const add = (u: number, v: number, piece: string) => {
    const x = mm(f.cx + u * cos - v * sin);
    const z = mm(f.cz + u * sin + v * cos);
    if (open(x, z)) out.push({ x, z, piece, rotY: mm(f.a) });
  };
  // A fence panel runs along its edge: the model's long (x) axis turns to the edge, so the sign of the turn is flipped.
  // Side edges (along v) turn a quarter more. A panel that would land on a placed piece is skipped (corners repeat).
  const fence = (x: number, z: number, rotY: number) => {
    // Only fence panels are checked here: the field's own crops sit inside the fence, not against it.
    if (open(x, z) && clearOf([...others, ...out.filter((p) => p.piece === FENCE)], x, z, radiusOf(FENCE))) out.push({ x, z, piece: FENCE, rotY: mm(rotY) });
  };
  const crop = pick(rng, CROPS);
  for (let v = -f.hv + c.rowSpacingM / 2; v < f.hv; v += c.rowSpacingM) {
    const piece = rng() < c.fallowChance ? FALLOW : crop;
    for (let u = -f.hu; u < f.hu; u += c.pieceSpacingM) add(u, v, piece);
  }
  if (rng() < c.fenceChance) {
    const turnU = -f.a;
    const turnV = -f.a - Math.PI / 2;
    for (let u = -f.hu; u <= f.hu; u += c.fenceSpacingM) {
      fence(...worldXZ(f, u, -f.hv), turnU);
      fence(...worldXZ(f, u, f.hv), turnU);
    }
    for (let v = -f.hv; v <= f.hv; v += c.fenceSpacingM) {
      fence(...worldXZ(f, -f.hu, v), turnV);
      fence(...worldXZ(f, f.hu, v), turnV);
    }
  }
  return out;
}
