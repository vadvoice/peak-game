// Lord's residence and trade yard for the lab castle (ring centre (3, -150), citadel at its centre).
// Data only: each list is appended to the destruction scene in lab.ts, so earlier breakable ids keep their index.
// Geometry: towers 8 m square on the ring corners (x -15.4 / 21.4, z -168.4 / -131.6); walls on the lines between them.
// Bailey (inside the walls): x -11.4..17.4, z -164.4..-135.6, less the corner towers and the citadel (x -1..7, z -154..-146).
// The gate lane (x 1.5..4.5) runs from the front gate (z -134) to the citadel door (z -146) and out south; it stays clear.
// Organisms (market, forge, firepit) are built from parts per objects/compositions.ts (ADR-007); their groups are
// listed after the loose pieces in CASTLE_YARD. Checked by apps/game/src/lab/labCastleYard.test.ts.
import type { LabDecor, LabPoint, LabScenery, LabShatterProp, LabTopple } from '../lab';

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
  { kind: 'bench', x: 12, z: -153 },
  { kind: 'barrel', x: 15.5, z: -143 },
  { kind: 'barrelApples', x: 11, z: -142 },
  { kind: 'sack', x: 14.5, z: -159 },
  { kind: 'farmCrateApple', x: -0.5, z: -138.5 },
  { kind: 'sack', x: -3, z: -138.5 },
  { kind: 'crateBBig', x: 1.5, z: -160 },
  { kind: 'crateBSmall', x: 4.5, z: -161.5 },
  { kind: 'sack', x: -9.5, z: -150.5 },
];

/** Outside the front gate: the waiting cart and the crates beside the lane. */
const GATE_SHATTER: LabShatterProp[] = [
  { kind: 'crateLongA', x: 8, z: -123 },
  { kind: 'crateOpen', x: -6, z: -120 },
  { kind: 'stallCart', x: -10, z: -123 },
];

/** Paddock east of the ring and the stable's sacks south-west. */
const PADDOCK_SHATTER: LabShatterProp[] = [
  { kind: 'bucketWater', x: 26, z: -144 },
  { kind: 'sack', x: 34, z: -144 },
  { kind: 'farmCrateApple', x: 27, z: -164 },
  { kind: 'sack', x: -25, z: -136 },
];

/** Traders' camp west of the ring. */
const CAMP_SHATTER: LabShatterProp[] = [
  { kind: 'barrel', x: -23.5, z: -158 },
  { kind: 'resourceLumber', x: -30, z: -144 },
  { kind: 'resourceStone', x: -23, z: -141.5 },
];

/** Loose scenery and animals: the stable's and paddock's animals (walk-through, no collider), and a rock in the camp. */
const LOOSE_DECOR: LabDecor[] = [
  { kind: 'cow', x: 28, z: -154, rotY: 0.4 },
  { kind: 'alpaca', x: 32, z: -150, rotY: 2.0 },
  { kind: 'horse', x: 30, z: -160, rotY: -0.6 },
  { kind: 'horse', x: -22, z: -130, rotY: 1.0 },
  { kind: 'donkey', x: -17, z: -124, rotY: 2.4 },
];
const LOOSE_SCENERY: LabScenery[] = [{ kind: 'rock', x: -31, z: -153 }];

/** Market: the anchor is the market point (north-west bailey, by the citadel). Crates and fruit ring it; three plain barrels form a flat triangle (side 2.4 m). */
const MARKET: YardGroup = {
  anchor: { x: -3, z: -159 },
  shatter: [
    { kind: 'crateABig', x: -6.5, z: -154.5 },
    { kind: 'barrelApples', x: -7, z: -162 },
    { kind: 'barrel', x: -8.8, z: -157 },
    { kind: 'barrel', x: -6.4, z: -157 },
    { kind: 'barrel', x: -7.6, z: -159.1 },
  ],
  decor: [],
  scenery: [],
};

/** Forge: the anchor is the anvil. Two water buckets and the wheelbarrow stand close round it. */
const FORGE: YardGroup = {
  anchor: { x: -8, z: -140 },
  shatter: [
    { kind: 'bucketWater', x: -3, z: -144.5 },
    { kind: 'bucketWater', x: -8, z: -144.5 },
    { kind: 'wheelbarrow', x: -5.5, z: -141.5 },
  ],
  decor: [{ kind: 'anvil', x: -8, z: -140 }],
  scenery: [],
};

/** Lord's table: the anchor is the table. Two chairs and a stool sit beside it, all facing it. */
const LORDS_TABLE_AT: LabPoint = { x: 12, z: -150 };
const LORDS_TABLE: YardGroup = {
  anchor: LORDS_TABLE_AT,
  shatter: [
    { kind: 'table', x: 12, z: -150 },
    seat('chair', 10, -150, LORDS_TABLE_AT),
    seat('chair', 14, -150, LORDS_TABLE_AT),
    seat('stool', 12, -146.5, LORDS_TABLE_AT),
  ],
  decor: [],
  scenery: [],
};

/** Firepit: the anchor is the campfire. Three seats in a 4.5 m ring, all facing the fire; logs and a bucket close by. */
const FIREPIT: YardGroup = {
  anchor: { x: -24, z: -147 },
  shatter: [
    seat('chair', -19.5, -147, { x: -24, z: -147 }),
    seat('chair', -21.2, -150.8, { x: -24, z: -147 }),
    seat('stool', -21.2, -143.2, { x: -24, z: -147 }),
    { kind: 'bucketEmpty', x: -28, z: -142 },
    { kind: 'campfireLogs', x: -26, z: -143 },
  ],
  decor: [],
  scenery: [{ kind: 'campfire', x: -24, z: -147 }],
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
    { kind: 'flagBlue', x: -4, z: -127 },
    { kind: 'flagRed', x: 10, z: -127 },
  ] satisfies LabTopple[],
  /** Walk-in tent in the camp, 9 m west of the fire, opening facing it (lab `tent_large`, breakable). */
  tents: [{ x: -33, z: -147, rotY: Math.PI / 2 }] satisfies LabPoint[],
  /** Well in the bailey's west side (collapse structure, sand disc). */
  wells: [{ x: 11.5, z: -159.5 }] satisfies LabPoint[],
  /** The market anchor (its point is the market's). */
  markets: [CASTLE_ORGANISMS.market.anchor],
};
