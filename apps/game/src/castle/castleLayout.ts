import type { LabDecorKind, LabScenery, LabShatterPropKind } from '@peak/scenarios';
import { CONFIG } from '@peak/game-config';

/**
 * Strip castle layout: pure geometry, no three.js. The coverage map (terrain, moat, causeway),
 * the clearing test and the builder all read this one description.
 *
 * Rings are concentric about `CONFIG.castle.centre`. Angle 0 is +X (east): the gate faces the
 * main road, and the causeway runs straight from the outer gate to the road.
 *
 * Every lab element is placed somewhere here: decor, scenery, shatter props, breakable structures
 * (keep, gatehouses, barracks, lumbermill, houses), flags, the wood gate, cannons and the archery
 * target. Kit placement is the builder's job.
 */

export type CastlePoint = { x: number; z: number };
export type CastlePiece = CastlePoint & { rotY: number };
export type CastleWallSegment = CastlePiece & { lengthM: number };
/** A tower stack: `keep` is the breakable lab castle kit, `stack` the static castle-kit stack. */
export type CastleTower = CastlePiece & { heightM: number; kind: 'stack' | 'keep' };
/** Lab kit pieces the castle places through the lab's own helpers. */
export type CastleLabPiece = CastlePiece & { kind: 'well' | 'market' | 'crate' | 'barrelApples' };
export type CastleBreakable = CastlePiece & { kind: 'watchtower' | 'home_A' | 'lumbermill' | 'wall' | 'fence' };
/** Live oak (lab fell-tree) and training dummy: both placed through the lab's own helpers. */
export type CastleTree = CastlePoint & { yaw: number };
export type CastleDummy = CastlePoint;
/** Explosive keg (lab keg), a shatter barrel whose break blasts. */
export type CastleKeg = CastlePiece;
/** Floor weapon the hero can take (the lab's floor weapon), and garrison hostiles. */
export type CastleWeapon = CastlePoint & { kind: 'light' | 'heavy' };
export type CastleFlag = CastlePiece & { kind: 'flagRed' | 'flagBlue'; heightM: number };
export type CastleDecor = CastlePiece & { kind: LabDecorKind };
export type CastleScenery = CastlePiece & { kind: LabScenery['kind'] };
export type CastleShatter = CastlePiece & { kind: LabShatterPropKind };

export type CastleLayout = {
  centre: CastlePoint;
  /** Angular half width of the moat gap at the gate (rad). */
  moatGapRad: number;
  /** Both wall rings, gate gaps left open. */
  walls: CastleWallSegment[];
  /** Keep (breakable lab castle kit), corner towers and mid-wall towers (static castle-kit stacks). */
  towers: CastleTower[];
  /** Lab library kit: the well and market, crates and barrels. */
  lab: CastleLabPiece[];
  /** Breakable lab structures: gatehouses, barracks, and the lumbermill beside the houses. */
  breakables: CastleBreakable[];
  /** Breakable peasant dwellings on a ring beyond the moat. */
  houses: CastlePiece[];
  flags: CastleFlag[];
  decor: CastleDecor[];
  scenery: CastleScenery[];
  shatter: CastleShatter[];
  /** Open wood gate in the outer gap (its door is hidden, as the fort's gate is). */
  gateDoor: CastlePiece;
  /** Greybox cannons inside the inner wall, facing the gate. */
  cannons: CastlePiece[];
  /** Archery target inside the outer wall. */
  target: CastlePiece;
  /** Oaks outside the village (lab fell-tree) and training dummies in the bailey. */
  oaks: CastleTree[];
  dummies: CastleDummy[];
  /** Explosive kegs in the bailey, floor weapons, and the garrison's hostile spawns. */
  kegs: CastleKeg[];
  weapons: CastleWeapon[];
  hostiles: CastlePoint[];
  /** Straight causeway from the outer gate to the road. */
  causeway: { a: CastlePoint; b: CastlePoint };
};


/** Every lab shatter kind not placed in the courtyard or bailey: one per slot on the flat ring between the moat and the houses. */
const SHATTER_RING_KINDS: readonly LabShatterPropKind[] = [
  'crate',
  'chair',
  'table',
  'stall',
  'stallCart',
  'wagon',
  'farmCrateApple',
  'bench',
  'crateABig',
  'crateASmall',
  'crateBBig',
  'crateBSmall',
  'crateLongA',
  'crateOpen',
  'sack',
  'pallet',
  'wheelbarrow',
  'weaponRack',
  'ladder',
  'bucketEmpty',
  'bucketWater',
  'bucketArrows',
  'tent',
  'barrel',
  'crateLongB',
  'crateLongC',
  'crateLongEmpty',
  'campfireLogs',
  'resourceLumber',
  'resourceStone',
];

const TAU = Math.PI * 2;

export function wrapAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

/**
 * Yaw for a piece on the ring at angle `th`: its local +Z (front) faces the centre, so its local +X
 * lies along the ring tangent. Walls use it for the tangent, houses for the front.
 */
export function inwardYaw(th: number): number {
  return Math.atan2(-Math.cos(th), -Math.sin(th));
}

function ringWalls(cx: number, cz: number, R: number, segM: number, gateHalfM: number): CastleWallSegment[] {
  const n = Math.max(8, Math.round((TAU * R) / segM));
  const dTh = TAU / n;
  // Chord length with a 4% overlap so neighbouring straight segments meet without a seam.
  const lengthM = 2 * R * Math.sin(dTh / 2) * 1.04;
  const gapRad = gateHalfM / R + dTh / 2;
  const out: CastleWallSegment[] = [];
  for (let i = 0; i < n; i++) {
    const th = wrapAngle((i + 0.5) * dTh);
    if (Math.abs(th) < gapRad) continue;
    out.push({
      x: cx + R * Math.cos(th),
      z: cz + R * Math.sin(th),
      rotY: inwardYaw(th),
      lengthM,
    });
  }
  return out;
}

/** Builds the layout. `roadX` is the main road's centreline x (the strip's road). */
export function buildCastleLayout(roadX: number): CastleLayout {
  const c = CONFIG.castle;
  const cx = c.centre.x;
  const cz = c.centre.z;
  const at = (R: number, th: number): CastlePoint => ({
    x: cx + R * Math.cos(th),
    z: cz + R * Math.sin(th),
  });
  /** A point on a ring, with the piece's front facing the centre. */
  const onRing = (R: number, th: number, extra: Partial<CastlePiece> = {}): CastlePiece => ({
    ...at(R, th),
    rotY: inwardYaw(th),
    ...extra,
  });

  const walls = [
    ...ringWalls(cx, cz, c.innerWallR, c.wallSegM, c.gateHalfM),
    ...ringWalls(cx, cz, c.outerWallR, c.wallSegM, c.gateHalfM),
  ];

  // Towers: four corners, two mid-wall towers, and the keep (breakable; its height is the lab kit's).
  const towers: CastleTower[] = [];
  for (let k = 0; k < 4; k++) {
    const th = Math.PI / 4 + (k * Math.PI) / 2;
    towers.push({ ...at(c.outerWallR, th), rotY: 0, heightM: c.towerHeightM, kind: 'stack' });
  }
  for (const th of [Math.PI / 2, -Math.PI / 2]) {
    towers.push({ ...at(c.innerWallR, th), rotY: 0, heightM: c.towerHeightM * 0.8, kind: 'stack' });
  }
  towers.push({ x: cx, z: cz, rotY: 0, heightM: c.keepHeightM, kind: 'keep' });

  // Flags on the keep and the four corner towers (red and blue alternate).
  const flags: CastleFlag[] = [
    { kind: 'flagRed', x: cx, z: cz, rotY: 0, heightM: c.keepHeightM + c.keepTerrace.heightM },
  ];
  towers.slice(0, 4).forEach((t, i) => {
    flags.push({ kind: i % 2 ? 'flagBlue' : 'flagRed', x: t.x, z: t.z, rotY: 0, heightM: t.heightM });
  });

  // Breakable lab structures: gatehouses flank the gate; barracks stand between the rings.
  const breakables: CastleBreakable[] = [];
  for (const sign of [1, -1]) {
    const th = (sign * (c.gateHalfM + 1.8)) / c.outerWallR;
    breakables.push({ kind: 'watchtower', ...onRing(c.outerWallR, th) });
  }
  for (const th of [2.1, -2.1]) {
    breakables.push({ kind: 'home_A', ...onRing(17, th) });
  }

  // Library kit in the courtyard: well and market by the keep, crates and barrels off the gate lane.
  const lab: CastleLabPiece[] = [
    { kind: 'well', x: cx - 5.5, z: cz + 5, rotY: 0 },
    { kind: 'market', x: cx - 6, z: cz - 5, rotY: inwardYaw(Math.PI) },
    { kind: 'crate', x: cx + 5, z: cz + 4, rotY: 0.3 },
    { kind: 'crate', x: cx + 6.5, z: cz + 2.2, rotY: 1.1 },
    { kind: 'barrelApples', x: cx + 5, z: cz - 4.5, rotY: 0 },
  ];

  // Peasant dwellings beyond the moat, spread round the ring except the gate sector. The
  // lumbermill takes the north slot; houses too close to it give way.
  const { count, ringM, gateSkipRad } = c.houses;
  const millAt = onRing(ringM, Math.PI / 2);
  breakables.push({ kind: 'lumbermill', ...millAt });
  const houses: CastlePiece[] = [];
  const span = TAU - 2 * gateSkipRad;
  for (let i = 0; i < count; i++) {
    const th = wrapAngle(gateSkipRad + ((i + 0.5) * span) / count);
    const p = onRing(ringM, th);
    if (p.x > roadX - 6) continue;
    if (Math.hypot(p.x - millAt.x, p.z - millAt.z) < 9) continue;
    houses.push(p);
  }

  // Decor in the courtyard and the bailey. Solid props collide; animals are walk-through.
  const decor: CastleDecor[] = [
    { kind: 'anvil', ...onRing(9.5, 2.9) },
    { kind: 'bench', ...onRing(9.5, -1.4) },
    { kind: 'cart', ...onRing(9.5, 1.2) },
    { kind: 'stall', ...onRing(9.5, -2.9) },
    { kind: 'barrel', ...onRing(17, 0.9) },
    { kind: 'crate', ...onRing(17, 1.9) },
    { kind: 'cow', ...onRing(17, -1.5) },
    { kind: 'horse', ...onRing(17, 1.4) },
    { kind: 'donkey', ...onRing(17, 3.6) },
    { kind: 'alpaca', ...onRing(17, 2.8) },
  ];

  // Shatter props: a stool in the courtyard, a bucket and a barrel in the bailey.
  const shatter: CastleShatter[] = [
    { kind: 'stool', x: cx + 3, z: cz - 7.5, rotY: 0.4 },
    { kind: 'bucket', ...onRing(14, 2.0) },
    { kind: 'barrelApples', ...onRing(15, -1.0) },
  ];
  // The rest of the lab's shatter kinds share a flat ring at 31 m (between the moat and the houses).
  const ringN = SHATTER_RING_KINDS.length;
  const ringSpan = TAU - 2 * gateSkipRad;
  SHATTER_RING_KINDS.forEach((kind, i) => {
    const th = wrapAngle(gateSkipRad + ((i + 0.5) * ringSpan) / ringN);
    const p = onRing(31, th);
    if (p.x <= roadX - 6) shatter.push({ kind, ...p });
  });

  // Scenery off the walls: a campfire and rocks beyond the village.
  const scenery: CastleScenery[] = [
    { kind: 'campfire', ...onRing(41, -1.0) },
    { kind: 'rock', ...onRing(41, -2.6) },
  ];

  // Greybox cannons inside the inner wall, either side of the gate lane; the target in the bailey.
  const cannons: CastlePiece[] = [
    { x: cx + 9, z: cz + 3.6, rotY: 0 },
    { x: cx + 9, z: cz - 3.6, rotY: 0 },
  ];
  const target = onRing(17, -0.6);
  const oaks: CastleTree[] = [
    { ...at(41, -2.0), yaw: 0.3 },
    { ...at(41, 3.2), yaw: 1.7 },
  ];
  const dummies: CastleDummy[] = [at(14, -2.2), at(14, 3.0)];
  const kegs: CastleKeg[] = [onRing(19, -2.5), onRing(19, 0.2)];
  const weapons: CastleWeapon[] = [
    { kind: 'light', ...at(12, 1.9) },
    { kind: 'heavy', ...at(12, -2.6) },
  ];
  const hostiles: CastlePoint[] = [at(15, 2.6), at(15, -1.9), at(15, 0.6)];

  // Breakable wall and palisade runs lab-style: a wall section in the bailey, a fence run on the village edge.
  breakables.push({ kind: 'wall', ...onRing(17, 2.5) });
  breakables.push({ kind: 'fence', ...onRing(41, 1.2) });

  // Open wood gate in the outer gap.
  const gateDoor = onRing(c.outerWallR, 0);

  return {
    centre: { x: cx, z: cz },
    moatGapRad: (c.causeway.halfWidthM + 0.5) / c.moat.radiusM,
    walls,
    towers,
    lab,
    breakables,
    houses,
    flags,
    decor,
    scenery,
    shatter,
    gateDoor,
    cannons,
    target,
    oaks,
    dummies,
    kegs,
    weapons,
    hostiles,
    causeway: { a: at(c.outerWallR - 1, 0), b: { x: roadX, z: cz } },
  };
}

let cached: CastleLayout | null = null;

/** The strip's castle layout (road at x = 0), built once. */
export function stripCastleLayout(): CastleLayout {
  if (!cached) cached = buildCastleLayout(0);
  return cached;
}

/** True inside the castle's clear disc: no trees, rocks or grass there (see playCorridor). */
export function inCastleClear(x: number, z: number): boolean {
  const { centre, clearRadiusM } = CONFIG.castle;
  return Math.hypot(x - centre.x, z - centre.z) < clearRadiusM;
}
