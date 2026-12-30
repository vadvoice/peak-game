// Travellers: small groups walking the road shoulder, each member facing along the road. No collider. Up to
// MISSION_LIFE.travellers.routedMax members walk an out-and-back loop (route on the piece); the rest stand still.
import { MISSION_LIFE } from '@peak/game-config';
import { between, mm, nearestSegmentDir } from '../math';
import type { FeaturePiece, MapSpec, Rng, Vec2 } from '../types';
import { clearOf, drawCount, openSpot, radiusOf, regionWeight } from './rules';
import { planRoute, pointOnRoute } from './routes';

/** Group kinds: region weight per kind, and the pieces each group places (cart first, then the walkers). */
export const TRAVELLER_GROUPS: Record<string, { weights: Record<string, number>; members: (rng: Rng) => string[] }> = {
  peddler: { weights: { steppe: 1, 'forest-steppe': 0.6 }, members: () => ['peddler_cart', 'peddler'] },
  pilgrim: { weights: { steppe: 0.6, 'forest-steppe': 1 }, members: () => ['pilgrim'] },
  refugees: {
    weights: { steppe: 0.5, 'forest-steppe': 0.8 },
    members: (rng) => Array.from({ length: 2 + Math.floor(rng() * 2) }, () => 'refugee'),
  },
};

/** Piece key to a shipped model under apps/game/public/models/. Read by the builder and the checks. */
export const TRAVELLER_ASSETS: Record<string, string> = {
  peddler: 'characters/Rogue.glb',
  pilgrim: 'characters/Rogue_Hooded.glb',
  refugee: 'characters/Barbarian.glb',
  peddler_cart: 'props/Stall_Cart_Empty.gltf',
};

/** A random point on the road, with the unit direction of its segment. */
function roadSample(rng: Rng, road: readonly Vec2[]): { x: number; z: number; dx: number; dz: number } {
  const i = Math.floor(rng() * (road.length - 1));
  const a = road[i]!;
  const b = road[i + 1]!;
  const t = rng();
  const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
  return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, dx: (b.x - a.x) / len, dz: (b.z - a.z) / len };
}

export function planTravellers(spec: MapSpec, rng: Rng, taken: readonly FeaturePiece[]): FeaturePiece[] {
  const c = MISSION_LIFE.travellers;
  const open = openSpot(spec, 0.5);
  const out: FeaturePiece[] = [];
  let routed = 0;
  for (const group of Object.values(TRAVELLER_GROUPS)) {
    const groups = drawCount(rng, c.count, regionWeight(spec.regionId, group.weights));
    for (let g = 0; g < groups; g++) {
      // Anchor beside the road on a random side; members stand along the road from it. A bad anchor is redrawn.
      for (let t = 0; t < 12; t++) {
        const r = roadSample(rng, spec.road.points);
        const side = rng() < 0.5 ? -1 : 1;
        const off = spec.road.halfWidthM + between(rng, c.shoulderM[0], c.shoulderM[1]);
        const nx = -r.dz * side;
        const nz = r.dx * side;
        const facing = rng() < 0.5 ? 1 : -1; // walking toward or away from the road's end
        const members = group.members(rng);
        if (routed + members.length <= c.routedMax) {
          const loop = planRoute(spec, rng, side, off, between(rng, c.routeLengthM[0], c.routeLengthM[1]));
          if (loop) {
            // Members walk the same loop, one member gap apart (single file).
            const walkers = members.map((piece, k) => {
              const route = { points: loop, speedMps: c.routeSpeedMps, startM: k * c.memberGapM };
              const at = pointOnRoute(route, 0);
              return { x: at.x, z: at.z, piece, rotY: at.rotY, route };
            });
            // Guard the start points as the placed members are guarded; a loop that collides falls back to a placed group.
            if (walkers.every((w, i) => clearOf([...taken, ...out, ...walkers.slice(0, i)], w.x, w.z, radiusOf(w.piece)))) {
              out.push(...walkers);
              routed += members.length;
              break;
            }
          }
        }
        const placed: FeaturePiece[] = [];
        members.forEach((piece, k) => {
          const along = (k - (members.length - 1) / 2) * c.memberGapM;
          const x = mm(r.x + nx * off + r.dx * along);
          const z = mm(r.z + nz * off + r.dz * along);
          if (!open(x, z)) return;
          if (out.some((o) => Math.hypot(o.x - x, o.z - z) < c.spacingM)) return;
          if (placed.some((o) => Math.hypot(o.x - x, o.z - z) < c.spacingM)) return;
          if (!clearOf([...taken, ...out, ...placed], x, z, radiusOf(piece))) return;
          // Faces along the segment it actually stands beside (a member can pass a bend).
          const d = nearestSegmentDir(spec.road.points, { x, z });
          placed.push({ x, z, piece, rotY: Math.atan2(d.x * facing, d.z * facing) });
        });
        if (placed.length === members.length) {
          out.push(...placed);
          break;
        }
      }
    }
  }
  return out;
}
