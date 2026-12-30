// Landmarks: steppe burial mounds with standing stones, ruins and abandoned camps. Each is a small group of shipped
// kit pieces round one anchor; the anchor and every piece pass openSpot. Static pieces, no collider.
import { CONFIG, MISSION_LIFE } from '@peak/game-config';
import { between, mm, pick, pickInt } from '../math';
import type { FeaturePiece, MapSpec, Rng } from '../types';
import { FEATURE_AREA, clearOf, drawCount, openSpot, radiusOf, regionWeight } from './rules';

export type LandmarkKind = 'burial' | 'ruin' | 'abandoned_camp';

/** Piece key to a shipped model under apps/game/public/models/. Keys not listed load from nature/<key>.glb. */
export const LANDMARK_ASSETS: Record<string, string> = {
  mound: 'nature/cliff_half_rock.glb',
  stone: 'nature/rock_tallA.glb',
  stoneB: 'nature/rock_tallC.glb',
  wall: 'destruction/post/wall-narrow.glb',
  rubble: 'destruction/post/rocks-large.glb',
  tent: 'props/tent.gltf',
  barrel: 'props/Barrel.gltf',
  sack: 'props/sack.gltf',
  wheelbarrow: 'props/wheelbarrow.gltf',
  campfire: 'nature/campfire_logs.glb',
};

/** One piece of a landmark, relative to its anchor (m) and turned with the landmark. */
type Member = { piece: string; dx: number; dz: number; rot: number };

const TAU = Math.PI * 2;
const SHAPES: Record<LandmarkKind, (rng: Rng) => Member[]> = {
  burial: (rng) => {
    const c = MISSION_LIFE.landmarks.stones;
    const n = pickInt(rng, c.count[0], c.count[1]);
    const out: Member[] = [{ piece: 'mound', dx: 0, dz: 0, rot: rng() * TAU }];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + between(rng, -0.3, 0.3);
      const r = between(rng, c.ringM[0], c.ringM[1]);
      out.push({ piece: pick(rng, ['stone', 'stoneB']), dx: Math.cos(a) * r, dz: Math.sin(a) * r, rot: rng() * TAU });
    }
    return out;
  },
  ruin: (rng) => {
    const c = MISSION_LIFE.landmarks.ruin;
    const n = pickInt(rng, c.walls[0], c.walls[1]);
    const r = between(rng, c.arcRadiusM[0], c.arcRadiusM[1]);
    const a0 = rng() * TAU;
    // Walls sit end to end: the arc step spans one wall plus the gap, so neighbours touch but do not overlap.
    const span = 2 * CONFIG.missionFeatures.footprintM.wall + CONFIG.missionFeatures.footprintGapM;
    const step = 2 * Math.asin(Math.min(1, span / (2 * r)));
    const out: Member[] = [];
    for (let i = 0; i < n; i++) {
      const a = a0 + i * step;
      out.push({ piece: 'wall', dx: Math.cos(a) * r, dz: Math.sin(a) * r, rot: -a });
    }
    const rubble = pickInt(rng, c.rubble[0], c.rubble[1]);
    for (let i = 0; i < rubble; i++) {
      const a = rng() * TAU;
      const rr = between(rng, 1.5, r);
      out.push({ piece: 'rubble', dx: Math.cos(a) * rr, dz: Math.sin(a) * rr, rot: rng() * TAU });
    }
    return out;
  },
  // Fixed layout: cold fire in the middle, tent and goods round it.
  abandoned_camp: () => [
    { piece: 'campfire', dx: 0, dz: 0, rot: 0 },
    { piece: 'tent', dx: -2.6, dz: -1.2, rot: 0.4 },
    { piece: 'barrel', dx: 2.2, dz: 1.4, rot: 0 },
    { piece: 'sack', dx: 1.6, dz: -2.4, rot: 0 },
    { piece: 'wheelbarrow', dx: -1.4, dz: 2.6, rot: 0 },
  ],
};

function planLandmark(kind: LandmarkKind, spec: MapSpec, rng: Rng, taken: readonly FeaturePiece[]): FeaturePiece[] {
  const c = MISSION_LIFE.landmarks;
  const open = openSpot(spec, c.roadClearM);
  const count = drawCount(rng, c.count[kind], regionWeight(spec.regionId, c.weights[kind]));
  const out: FeaturePiece[] = [];
  for (let k = 0; k < count; k++) {
    for (let t = 0; t < c.attempts; t++) {
      const ax = between(rng, -FEATURE_AREA.halfWidthM, FEATURE_AREA.halfWidthM);
      const az = between(rng, FEATURE_AREA.minZ, FEATURE_AREA.maxZ);
      const turn = rng() * TAU;
      const cos = Math.cos(turn);
      const sin = Math.sin(turn);
      const placed: FeaturePiece[] = SHAPES[kind](rng).map((m) => ({
        x: mm(ax + m.dx * cos - m.dz * sin),
        z: mm(az + m.dx * sin + m.dz * cos),
        piece: m.piece,
        rotY: mm(turn + m.rot),
      }));
      // Each piece keeps clear of earlier layers, earlier landmarks and earlier pieces of this landmark.
      const ok = placed.every(
        (p, i) =>
          open(p.x, p.z) &&
          out.every((o) => Math.hypot(o.x - p.x, o.z - p.z) >= c.clearM) &&
          clearOf([...taken, ...out, ...placed.slice(0, i)], p.x, p.z, radiusOf(p.piece)),
      );
      if (ok) {
        out.push(...placed);
        break;
      }
    }
  }
  return out;
}

export const planBurial = (spec: MapSpec, rng: Rng, taken: readonly FeaturePiece[]): FeaturePiece[] => planLandmark('burial', spec, rng, taken);
export const planRuin = (spec: MapSpec, rng: Rng, taken: readonly FeaturePiece[]): FeaturePiece[] => planLandmark('ruin', spec, rng, taken);
export const planAbandonedCamp = (spec: MapSpec, rng: Rng, taken: readonly FeaturePiece[]): FeaturePiece[] =>
  planLandmark('abandoned_camp', spec, rng, taken);
