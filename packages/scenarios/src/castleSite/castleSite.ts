// The castle site planner (settlement-build-rules.md, Castle siting). One call gives the whole site as plain data:
// ring, citadel, yard, village, watch towers, palisade, bridge, road, trees, hill stones, flora and the garrison.
// Pure: no three, no Rapier, no apps/* imports. The authored yard, village and garrison data is drawn in the
// reference frame (CONFIG.castleSite.reference) and shifted to the centre asked for, so the same seed gives the same
// site shifted by the same offset. Every seeded layer draws from its own salt (rngFor).
import { CONFIG, type HubActivityPoi } from '@peak/game-config';
import { rngFor } from '../mission/math';
import type { LabCastlePiece, LabDecor, LabPoint, LabScenery, LabShatterProp, LabTopple } from '../lab';
import { palisadeRing } from './palisade';
import { watchTowerPoints } from './watchTowers';
import { castleTreePoints, roadsideTreePoints } from './trees';
import { planLabFlora, type FloraInput } from './flora';
import { planRocks } from './rocks';
import { planGarrison } from './garrison';
import { LAB_VILLAGE } from './village';
import { CASTLE_ORGANISMS, CASTLE_YARD } from './yard';
import { BRIDGE_BEARING, siteScale } from './siteShape';
import type { CastleSitePlan, SitePoint } from './types';

export type { CastleSitePlan, RockPlan, SitePoint } from './types';

/** One salt per seeded layer, so a layer's draws never depend on another layer's count. */
export const CASTLE_SALT = { rocks: 0x2f6b1d, flora: 0x7c3a95 } as const;

/** Float noise off the derived coordinates (3 + -12.8 and the like). */
const clean = (v: number): number => Math.round(v * 1e9) / 1e9;

const NORTH = -Math.PI / 2;
const SOUTH = Math.PI / 2;
const EAST = Math.PI;
const WEST = 0;

type Shift = { dx: number; dz: number };
function shift<T extends SitePoint>(p: T, s: Shift): T {
  return { ...p, x: clean(p.x + s.dx), z: clean(p.z + s.dz) };
}

/** The ring of kit units: four towers on the corners, then the back wall, south wall, east wall and west wall. */
function ringPieces(c: SitePoint): LabCastlePiece[] {
  const R = CONFIG.castleSite.ring;
  const h = R.halfM;
  const mid = (R.sidePieces - 1) / 2;
  const span = (i: number) => (i - mid) * R.pieceM;
  const P = (dx: number, dz: number) => ({ x: clean(c.x + dx), z: clean(c.z + dz) });
  const out: LabCastlePiece[] = [
    { kind: 'tower', ...P(-h, -h) },
    { kind: 'tower', ...P(h, -h) },
    { kind: 'tower', ...P(h, h) },
    { kind: 'tower', ...P(-h, h) },
  ];
  // Back wall (north) on its plinth; the middle piece is the back door.
  for (let i = 0; i < R.sidePieces; i++) {
    const at = P(span(i), -h);
    out.push(i === mid
      ? { kind: 'gate', ...at, rotY: NORTH, dark: true, lift: R.backLiftM }
      : { kind: 'straight', ...at, rotY: NORTH, lift: R.backLiftM });
  }
  // South wall: the front gate in the middle.
  for (let i = 0; i < R.sidePieces; i++) {
    const at = P(span(i), h);
    out.push(i === mid ? { kind: 'gate', ...at, rotY: SOUTH } : { kind: 'straight', ...at, rotY: SOUTH });
  }
  for (let i = 0; i < R.sidePieces; i++) out.push({ kind: 'straight', ...P(h, span(i)), rotY: EAST });
  for (let i = 0; i < R.sidePieces; i++) out.push({ kind: 'straight', ...P(-h, span(i)), rotY: WEST });
  return out;
}

/** Floor plan of a site centred on `centre`. Same seed, same plan; a moved centre moves every point by the same offset. */
export function planCastleSite(centre: SitePoint, seed: number = CONFIG.castleSite.seed, groundHalfM = Infinity): CastleSitePlan {
  const site = CONFIG.castleSite;
  const ref = site.reference;
  const s: Shift = { dx: centre.x - ref.x, dz: centre.z - ref.z };
  const c = { x: centre.x, z: centre.z };

  const ring = ringPieces(c);
  const citadel = { x: c.x, z: c.z };

  const yard = {
    shatterProps: CASTLE_YARD.shatterProps.map((p) => shift(p, s)) as LabShatterProp[],
    decor: CASTLE_YARD.decor.map((p) => shift(p, s)) as LabDecor[],
    scenery: CASTLE_YARD.scenery.map((p) => shift(p, s)) as LabScenery[],
    topples: CASTLE_YARD.topples.map((p) => shift(p, s)) as LabTopple[],
    tents: CASTLE_YARD.tents.map((p) => shift(p, s)) as LabPoint[],
    wells: CASTLE_YARD.wells.map((p) => shift(p, s)) as LabPoint[],
    markets: CASTLE_YARD.markets.map((p) => shift(p, s)) as LabPoint[],
  };

  const fields = LAB_VILLAGE.fields.map((f) => ({
    x0: clean(f.x0 + s.dx), z0: clean(f.z0 + s.dz), x1: clean(f.x1 + s.dx), z1: clean(f.z1 + s.dz),
  }));
  const posts = LAB_VILLAGE.posts.map((p) => shift(p, s)) as HubActivityPoi[];
  const villageHouses = LAB_VILLAGE.houses.map((p) => shift(p, s));
  const villageWells = LAB_VILLAGE.wells.map((p) => shift(p, s));
  const villageProps = LAB_VILLAGE.shatterProps.map((p) => shift(p, s)) as LabShatterProp[];
  const extent: SitePoint[] = [
    ...villageHouses, ...villageWells, ...villageProps, ...posts,
    ...fields.flatMap((f) => [{ x: f.x0, z: f.z0 }, { x: f.x1, z: f.z1 }]),
  ];
  const village = {
    centre: shift(LAB_VILLAGE.centre, s),
    houses: villageHouses,
    wells: villageWells,
    shatterProps: villageProps,
    fields,
    posts,
    villagers: LAB_VILLAGE.villagers,
    laneClearM: LAB_VILLAGE.laneClearM,
    laneStepM: LAB_VILLAGE.laneStepM,
    rect: {
      x0: Math.min(...extent.map((p) => p.x)),
      z0: Math.min(...extent.map((p) => p.z)),
      x1: Math.max(...extent.map((p) => p.x)),
      z1: Math.max(...extent.map((p) => p.z)),
    },
  };

  const watchTowers = watchTowerPoints(c);
  const palisade = palisadeRing(c);
  const k = siteScale(BRIDGE_BEARING);
  const bridge = { x: c.x, z0: c.z + site.bridgeStartM * k, z1: c.z + site.bridgeEndM * k, halfW: site.bridgeHalfWidthM };
  const road = {
    points: [{ x: c.x, z: c.z + site.road.outerM }, { x: c.x, z: c.z + site.road.innerM }],
    halfWidthM: site.road.halfWidthM,
    keepClearM: site.road.keepClearM,
  };

  const treeAvoid = [...villageHouses, ...villageWells, ...villageProps, ...yard.shatterProps, ...watchTowers];
  const inGround = (p: SitePoint) => Math.abs(p.x) <= groundHalfM && Math.abs(p.z) <= groundHalfM;
  const trees = [...castleTreePoints(c, treeAvoid), ...roadsideTreePoints(c, treeAvoid)].filter(inGround);

  const rocks = planRocks(c, rngFor(seed, CASTLE_SALT.rocks), watchTowers);

  // Flora keeps off everything placed on the site, the road and bridge (with their keep-clear), the palisade and the moat.
  const K = site.keepClear;
  const roadHalf = road.halfWidthM + road.keepClearM;
  const solid: SitePoint[] = [
    ...ring, citadel, ...watchTowers, ...yard.shatterProps, ...yard.decor, ...yard.scenery, ...yard.topples,
    ...yard.tents, ...yard.wells, ...yard.markets, ...villageHouses, ...villageWells, ...villageProps, ...trees,
  ];
  const fences: SitePoint[] = [...palisade.runs, palisade.gate];
  const blocked: FloraInput['blocked'] = (x, z) => {
    if (Math.abs(x - c.x) < roadHalf && z >= c.z + site.road.innerM && z <= c.z + site.road.outerM) return true;
    if (Math.abs(x - bridge.x) < bridge.halfW + K.bridgeM && z > bridge.z0 - K.moatMarginM && z < bridge.z1 + K.moatMarginM) return true;
    if (solid.some((p) => Math.hypot(p.x - x, p.z - z) < K.pointM)) return true;
    if (fences.some((p) => Math.hypot(p.x - x, p.z - z) < K.fenceM)) return true;
    const dc = Math.hypot(x - c.x, z - c.z);
    const kk = siteScale(Math.atan2(z - c.z, x - c.x));
    if (Math.abs(dc - site.palisade.radiusM) < K.palisadeBandM) return true;
    if (dc > (site.moat.radiusM - site.moat.halfWidthM - K.moatMarginM) * kk && dc < (site.moat.radiusM + site.moat.halfWidthM + K.moatMarginM) * kk) return true;
    return fields.some((f) => x > f.x0 - K.fieldMarginM && x < f.x1 + K.fieldMarginM && z > f.z0 - K.fieldMarginM && z < f.z1 + K.fieldMarginM);
  };
  const flora = planLabFlora({ centre: c, blocked, rand: rngFor(seed, CASTLE_SALT.flora) });

  const garrison = planGarrison({
    centre: c,
    ringHalfM: site.ring.halfM,
    watchTowers,
    firepit: shift(CASTLE_ORGANISMS.firepit.anchor, s),
  });

  return { seed, centre: c, ring, citadel, yard, village, watchTowers, palisade, bridge, road, trees, rocks, flora, garrison };
}
