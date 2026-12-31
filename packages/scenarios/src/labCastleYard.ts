// Lord's residence and trade yard for the lab castle (ring centre (3, -50), citadel at its centre).
// Data only: each list is appended to the destruction scene in lab.ts, so earlier breakable ids keep their index.
// Geometry: towers 8 m square on the ring corners (x -13 / 19, z -66 / -34); walls on the lines between them.
// Bailey (inside the walls): x -11.4..17.4, z -64.4..-35.6, less the corner towers and the citadel (x -1..7, z -54..-46).
// The gate lane (x 1.5..4.5) runs from the front gate (z -34) to the citadel door (z -46) and out south; it stays clear.
// Organisms (market, forge, firepit) are built from parts per objects/compositions.ts (ADR-007); their groups are
// listed after the loose pieces in CASTLE_YARD. Checked by apps/game/src/lab/labCastleYard.test.ts.
import type { LabDecor, LabPoint, LabScenery, LabShatterProp, LabTopple } from './lab';

/** One organism's pieces. `anchor` is the point the organism's relations are measured from. */
export type YardGroup = { anchor: LabPoint; shatter: LabShatterProp[]; decor: LabDecor[]; scenery: LabScenery[] };

/**
 * A seat that faces `to`. Chairs and stools sit facing their local +z (seats/seats.ts), and a shatter prop's
 * `rotY` turns that front, so the yaw is the bearing from the seat to the anchor.
 */
const seat = (kind: 'chair' | 'stool', x: number, z: number, to: LabPoint): LabShatterProp => ({
  kind,
  x,
  z,
  rotY: Math.atan2(to.x - x, to.z - z),
});

/** Loose pieces: the stores in the bailey, the gate carts, the paddock and the camp. */
const BAILEY_SHATTER: LabShatterProp[] = [
  { kind: 'bench', x: 12, z: -53 },
  { kind: 'barrel', x: 15.5, z: -43 },
  { kind: 'barrelApples', x: 11, z: -42 },
  { kind: 'sack', x: 14.5, z: -59 },
  { kind: 'farmCrateApple', x: -0.5, z: -38.5 },
  { kind: 'sack', x: -3, z: -38.5 },
  { kind: 'crateBBig', x: 1.5, z: -60 },
  { kind: 'crateBSmall', x: 4.5, z: -61.5 },
  { kind: 'sack', x: -9.5, z: -50.5 },
];

/** Outside the front gate: the waiting cart and the crates beside the lane. */
const GATE_SHATTER: LabShatterProp[] = [
  { kind: 'crateLongA', x: 8, z: -23 },
  { kind: 'crateOpen', x: -6, z: -20 },
  { kind: 'stallCart', x: -10, z: -23 },
];

/** Paddock east of the ring and the stable's sacks south-west. */
const PADDOCK_SHATTER: LabShatterProp[] = [
  { kind: 'bucketWater', x: 26, z: -44 },
  { kind: 'sack', x: 34, z: -44 },
  { kind: 'farmCrateApple', x: 27, z: -64 },
  { kind: 'sack', x: -25, z: -36 },
];

/** Traders' camp west of the ring. */
const CAMP_SHATTER: LabShatterProp[] = [
  { kind: 'barrel', x: -23.5, z: -58 },
  { kind: 'resourceLumber', x: -30, z: -44 },
  { kind: 'resourceStone', x: -23, z: -41.5 },
];

/** Loose scenery and animals: the stable's and paddock's animals (walk-through, no collider), and a rock in the camp. */
const LOOSE_DECOR: LabDecor[] = [
  { kind: 'cow', x: 28, z: -54, rotY: 0.4 },
  { kind: 'alpaca', x: 32, z: -50, rotY: 2.0 },
  { kind: 'horse', x: 30, z: -60, rotY: -0.6 },
  { kind: 'horse', x: -22, z: -30, rotY: 1.0 },
  { kind: 'donkey', x: -17, z: -24, rotY: 2.4 },
];
const LOOSE_SCENERY: LabScenery[] = [{ kind: 'rock', x: -31, z: -53 }];

/** Market: the anchor is the market point (north-west bailey, by the citadel). Crates and fruit ring it; three plain barrels form a flat triangle (side 2.4 m). */
const MARKET: YardGroup = {
  anchor: { x: -3, z: -59 },
  shatter: [
    { kind: 'crateABig', x: -6.5, z: -54.5 },
    { kind: 'barrelApples', x: -7, z: -62 },
    { kind: 'barrel', x: -8.8, z: -57 },
    { kind: 'barrel', x: -6.4, z: -57 },
    { kind: 'barrel', x: -7.6, z: -59.1 },
  ],
  decor: [],
  scenery: [],
};

/** Forge: the anchor is the anvil. Two water buckets and the wheelbarrow stand close round it. */
const FORGE: YardGroup = {
  anchor: { x: -8, z: -40 },
  shatter: [
    { kind: 'bucketWater', x: -3, z: -44.5 },
    { kind: 'bucketWater', x: -8, z: -44.5 },
    { kind: 'wheelbarrow', x: -5.5, z: -41.5 },
  ],
  decor: [{ kind: 'anvil', x: -8, z: -40 }],
  scenery: [],
};

/** Lord's table: the anchor is the table. Two chairs and a stool sit beside it, all facing it. */
const LORDS_TABLE_AT: LabPoint = { x: 12, z: -50 };
const LORDS_TABLE: YardGroup = {
  anchor: LORDS_TABLE_AT,
  shatter: [
    { kind: 'table', x: 12, z: -50 },
    seat('chair', 10, -50, LORDS_TABLE_AT),
    seat('chair', 14, -50, LORDS_TABLE_AT),
    seat('stool', 12, -46.5, LORDS_TABLE_AT),
  ],
  decor: [],
  scenery: [],
};

/** Firepit: the anchor is the campfire. Three seats in a 4.5 m ring, all facing the fire; logs and a bucket close by. */
const FIREPIT: YardGroup = {
  anchor: { x: -24, z: -47 },
  shatter: [
    seat('chair', -19.5, -47, { x: -24, z: -47 }),
    seat('chair', -21.2, -50.8, { x: -24, z: -47 }),
    seat('stool', -21.2, -43.2, { x: -24, z: -47 }),
    { kind: 'bucketEmpty', x: -28, z: -42 },
    { kind: 'campfireLogs', x: -26, z: -43 },
  ],
  decor: [],
  scenery: [{ kind: 'campfire', x: -24, z: -47 }],
};

export const CASTLE_ORGANISMS: { market: YardGroup; forge: YardGroup; firepit: YardGroup; lordsTable: YardGroup } = {
  market: MARKET,
  forge: FORGE,
  firepit: FIREPIT,
  lordsTable: LORDS_TABLE,
};

const ORGANISMS = [CASTLE_ORGANISMS.market, CASTLE_ORGANISMS.forge, CASTLE_ORGANISMS.firepit, CASTLE_ORGANISMS.lordsTable];

/** Flat lists for lab.ts. Loose pieces first (old order), then the organism pieces. */
export const CASTLE_YARD = {
  shatterProps: [
    ...BAILEY_SHATTER,
    ...GATE_SHATTER,
    ...PADDOCK_SHATTER,
    ...CAMP_SHATTER,
    ...ORGANISMS.flatMap((o) => o.shatter),
  ],
  decor: [...LOOSE_DECOR, ...ORGANISMS.flatMap((o) => o.decor)],
  scenery: [...LOOSE_SCENERY, ...ORGANISMS.flatMap((o) => o.scenery)],
  /** Flags flanking the front gate lane, outside. */
  topples: [
    { kind: 'flagBlue', x: -4, z: -27 },
    { kind: 'flagRed', x: 10, z: -27 },
  ] satisfies LabTopple[],
  /** Walk-in tent in the camp, 9 m west of the fire, opening facing it (lab `tent_large`, breakable). */
  tents: [{ x: -33, z: -47, rotY: Math.PI / 2 }] satisfies LabPoint[],
  /** Well in the bailey's west side (collapse structure, sand disc). */
  wells: [{ x: 11.5, z: -59.5 }] satisfies LabPoint[],
  /** The market anchor (its point is the market's). */
  markets: [CASTLE_ORGANISMS.market.anchor],
};
