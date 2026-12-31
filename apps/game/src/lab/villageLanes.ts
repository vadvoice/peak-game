// Lanes for the castle village: the lane grid (sim brain/npc/lanes.ts) built from the village plan. Solids are the
// houses, the well, the props and the castle trees; blocked are the wheat fields and the moat band. Pure: no three.
import { CONFIG } from '@peak/game-config';
import { buildLaneGraph, type LaneGraph, type LaneSolid } from '@peak/sim';
import { siteScale, type CastleSitePlan } from '@peak/scenarios';

type Village = CastleSitePlan['village'];

/** Clearance (m) the lanes keep off a house block: about a villager's body radius. */
const HOUSE_MARGIN_M = 0.5;

/** Collision radius (m) of a village prop by kind: the wagon and the barrel are not the same size as a sack. */
export function propRadiusM(kind: string): number {
  if (kind === 'wagon') return 2.4;
  if (kind === 'barrel') return 0.8;
  if (kind === 'bucketWater') return 0.6;
  return 1.1;
}

/** A fence run: a segment of runLengthM (times stretch) centred on (x, z), along its yaw (atan2(dx, dz) = rotY). */
export type FenceSeg = { x: number; z: number; rotY?: number; stretch?: number };

/** Circles that cover each fence segment (spacing 1 m, radius 0.6 m), so the lanes keep off the whole run. */
export function fenceSolids(fences: readonly FenceSeg[]): LaneSolid[] {
  const out: LaneSolid[] = [];
  for (const f of fences) {
    const len = CONFIG.castleSite.palisade.runLengthM * (f.stretch ?? 1);
    const n = Math.max(1, Math.ceil(len));
    const dx = Math.sin(f.rotY ?? 0);
    const dz = Math.cos(f.rotY ?? 0);
    for (let i = 0; i < n; i++) {
      const t = -len / 2 + ((i + 0.5) * len) / n;
      out.push({ x: f.x + dx * t, z: f.z + dz * t, r: 0.6 });
    }
  }
  return out;
}

/** Every solid a villager must keep off: houses, the well, the props, the castle trees and the fences. */
export function villageSolids(
  v: Village,
  trees: readonly { x: number; z: number }[],
  fences: readonly FenceSeg[],
): LaneSolid[] {
  return [
    ...v.houses.map((h) => ({ x: h.x, z: h.z, r: CONFIG.castleSite.villageHouseRadiusM })),
    ...v.wells.map((w) => ({ x: w.x, z: w.z, r: 1.2 })),
    ...v.shatterProps.map((p) => ({ x: p.x, z: p.z, r: propRadiusM(p.kind) })),
    ...trees.map((t) => ({ x: t.x, z: t.z, r: 0.9 })),
    ...fenceSolids(fences),
  ];
}

/** Lane graph over the village rectangle (padded by the grid step), without wheat or moat. */
export function villageLanes(
  v: Village,
  trees: readonly { x: number; z: number }[],
  castle: { x: number; z: number },
  fences: readonly FenceSeg[],
  /** Extra blocked test (the runtime's physics): true where a body would not fit. */
  physicallyBlocked: (x: number, z: number) => boolean = () => false,
): LaneGraph {
  const moat = CONFIG.castleSite.moat;
  const inField = (x: number, z: number) =>
    v.fields.some((f) => x > f.x0 - 0.5 && x < f.x1 + 0.5 && z > f.z0 - 0.5 && z < f.z1 + 0.5);
  const inMoat = (x: number, z: number) => {
    const dx = x - castle.x;
    const dz = z - castle.z;
    const k = siteScale(Math.atan2(dz, dx));
    const d = Math.hypot(dx, dz);
    return d > (moat.radiusM - moat.halfWidthM - 1) * k && d < (moat.radiusM + moat.halfWidthM + 1) * k;
  };
  // A house is a 4 x 6 m block: the circle alone leaves its corners inside a lane leg.
  const half = CONFIG.castleSite.villageHouseHalfM;
  const inHouse = (x: number, z: number) =>
    v.houses.some((h) => Math.abs(x - h.x) < half.x + HOUSE_MARGIN_M && Math.abs(z - h.z) < half.z + HOUSE_MARGIN_M);
  const r = v.rect;
  const pad = v.laneStepM;
  return buildLaneGraph({
    box: { x0: r.x0 - pad, z0: r.z0 - pad, x1: r.x1 + pad, z1: r.z1 + pad },
    solids: villageSolids(v, trees, fences),
    blocked: (x, z) => inField(x, z) || inMoat(x, z) || inHouse(x, z) || physicallyBlocked(x, z),
    stepM: v.laneStepM,
    clearM: v.laneClearM,
  });
}
