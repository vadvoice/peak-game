import type { HostileDutyPoi, HostileSpawn } from '@peak/game-config';
import { CASTLE_YARD } from './labCastleYard';
import { LAB_VILLAGE } from './labVillage';

export type LabSceneId = 'destruction' | 'stress';

/** `rotY`: heading in radians (0 = default). Used by wall runs and any piece that must face a way. */
export type LabPoint = { x: number; z: number; rotY?: number };

/** `yaw`: barrel heading at spawn (0 points down +z, π/2 points down +x). Defaults to 0. */
export type LabCannonPoint = LabPoint & { pile: LabPoint; yaw?: number };

/** Destructible shipped props (chunk sets in `public/data/destruction`) placed at free ground. */
export type LabShatterPropKind =
  | 'crate'
  | 'barrelApples'
  | 'stool'
  | 'chair'
  | 'table'
  | 'stall'
  | 'stallCart'
  | 'wagon'
  | 'farmCrateApple'
  | 'bench'
  | 'bucket'
  // Hexagon pack pieces: intact + chunk sets, scaled to propHeight at runtime (placePilotProps).
  | 'crateABig'
  | 'crateASmall'
  | 'crateBBig'
  | 'crateBSmall'
  | 'crateLongA'
  | 'crateOpen'
  | 'sack'
  | 'pallet'
  | 'wheelbarrow'
  | 'weaponRack'
  | 'ladder'
  | 'bucketEmpty'
  | 'bucketWater'
  | 'bucketArrows'
  | 'tent'
  // Batch A (camp and trade) and batch B (quarry): appended so the earlier shatter ids stay put.
  | 'barrel'
  | 'crateLongB'
  | 'crateLongC'
  | 'crateLongEmpty'
  | 'campfireLogs'
  | 'resourceLumber'
  | 'resourceStone';
/** Runtime list of every shatter kind (the coverage test walks it; the union above stays the type). */
export const LAB_SHATTER_PROP_KINDS = [
  'crate', 'barrelApples', 'stool', 'chair', 'table', 'stall', 'stallCart', 'wagon', 'farmCrateApple', 'bench', 'bucket',
  'crateABig', 'crateASmall', 'crateBBig', 'crateBSmall', 'crateLongA', 'crateOpen', 'sack', 'pallet', 'wheelbarrow',
  'weaponRack', 'ladder', 'bucketEmpty', 'bucketWater', 'bucketArrows', 'tent',
  'barrel', 'crateLongB', 'crateLongC', 'crateLongEmpty', 'campfireLogs', 'resourceLumber', 'resourceStone',
] as const satisfies readonly LabShatterPropKind[];
/** `rotY`: heading in radians about +y. Defaults to 0. */
export type LabShatterProp = LabPoint & { kind: LabShatterPropKind; rotY?: number };

/** Props that topple (struck until HP is gone, then fall about a base hinge). */
export type LabToppleKind = 'gate' | 'target' | 'flagBlue' | 'flagRed';
export const LAB_TOPPLE_KINDS = ['gate', 'target', 'flagBlue', 'flagRed'] as const satisfies readonly LabToppleKind[];
export type LabTopple = LabPoint & { kind: LabToppleKind; rotY?: number };

/** Castle kit units (non-breakable solids, `placeLabCastle`). `rotY` turns a wall run to face its side. */
export type LabCastleKind = 'straight' | 'corner' | 'gate' | 'tower';
/** `dark`: a black-stained gate (the back door). `lift`: metres the piece stands above the ground (the back wall's plinth). */
export type LabCastlePiece = LabPoint & { kind: LabCastleKind; dark?: boolean; lift?: number };

/** Passive dummy; `y` is the capsule-centre offset above the feet. */
export type LabDummy = LabPoint & { y: number };

/** Library buildings the town places with colliders (`placeLabTown`). */
export type LabTownBuildingKind = 'watchtower' | 'well' | 'market';
/** Non-destructible library props the town scatters as cover. */
export type LabTownPropKind = 'crate' | 'barrelApples';
export const LAB_TOWN_BUILDING_KINDS = ['watchtower', 'well', 'market'] as const satisfies readonly LabTownBuildingKind[];
export const LAB_TOWN_PROP_KINDS = ['crate', 'barrelApples'] as const satisfies readonly LabTownPropKind[];

export type LabTownPiece<K> = LabPoint & { kind: K; rotY?: number };

export type LabTown = {
  buildings: readonly LabTownPiece<LabTownBuildingKind>[];
  props: readonly LabTownPiece<LabTownPropKind>[];
  /** Duty POIs the town guards use (patrol corners and their posts). */
  posts: readonly HostileDutyPoi[];
  /** Patrol loop order, by post id. */
  patrolRoute: readonly string[];
};

/** Ready-to-use shipped models that make the village look lived in. */
export type LabDecorKind =
  | 'barrel'
  | 'crate'
  | 'bench'
  | 'cart'
  | 'stall'
  | 'anvil'
  | 'cow'
  | 'horse'
  | 'donkey'
  | 'alpaca';
export const LAB_DECOR_KINDS = ['barrel', 'crate', 'bench', 'cart', 'stall', 'anvil', 'cow', 'horse', 'donkey', 'alpaca'] as const satisfies readonly LabDecorKind[];

/** `solid`: a prop with a collider (the hero bumps into it); animals stay walk-through decor. */
export type LabDecor = LabPoint & { kind: LabDecorKind; rotY?: number };

/** Non-solid scenery: no collider, the hero walks through it. `campfire` is Kenney stones and logs; `rock` is a shipped rock. */
export type LabSceneryKind = 'campfire' | 'rock';
export const LAB_SCENERY_KINDS = ['campfire', 'rock'] as const satisfies readonly LabSceneryKind[];
export type LabScenery = LabPoint & { kind: LabSceneryKind; rotY?: number };

/** The village data (labVillage.ts): a centre, its houses, well, shatter props and wheat fields. */
export type LabVillage = {
  centre: LabPoint;
  houses: readonly LabPoint[];
  wells: readonly LabPoint[];
  shatterProps: readonly LabShatterProp[];
  fields: readonly { x0: number; z0: number; x1: number; z1: number }[];
};

export type LabSceneConfig = {
  chromeTitle: string;
  groundHalfExtentM: number;
  hero: { x: number; z: number; yaw: number };
  oaks: readonly LabPoint[];
  barrels: readonly LabPoint[];
  /** Explosive barrels. */
  kegs: readonly LabPoint[];
  /** Destructible shipped props (crates, apple barrel, furniture); break like barrels. */
  shatterProps: readonly LabShatterProp[];
  walls: readonly LabPoint[];
  houses: readonly LabPoint[];
  /** Destructible watchtowers (the lab's sectioned tower; see `Watchtower_Sections`). */
  towers: readonly LabPoint[];
  /** Citadel: a walkable 8 m keep of block pieces (see `Castle_Tower_Sections`, citadel.support.json). Optional. */
  citadels?: readonly LabPoint[];
  /** Toppling props: wood gate, archery target, flags. Optional. */
  topples?: readonly LabTopple[];
  /** Palisade runs: one fence.support.json run per point, centred on it. Optional. */
  fences?: readonly LabPoint[];
  /** Walk-in breakable tents (the lab's `tent_large` structure). Optional. */
  tents?: readonly LabPoint[];
  /** Destructible lumbermills (the lab's sectioned mill; see `Lumbermill_Sections`). Optional. */
  mills?: readonly LabPoint[];
  /** Destructible wells (the lab's sectioned well; see `Well_Sections`). Optional. */
  wells?: readonly LabPoint[];
  /** Floor weapons the hero can take (light or heavy, as the strip's loot). Optional. */
  weapons?: readonly { kind: 'light' | 'heavy'; x: number; z: number }[];
  /** Destructible markets (the lab's sectioned market; see `Market_Sections`). Optional. */
  markets?: readonly LabPoint[];
  /** Destructible blue Hexagon homes (the lab's sectioned home_A; see `Home_A_Sections`). Optional. */
  homesA?: readonly LabPoint[];
  /** Castle ring of kit units (gate, towers, walls), non-breakable solids. Optional. Appended after the other keys. */
  castle?: readonly LabCastlePiece[];
  /** Library buildings and cover props around a well (optional). */
  town?: LabTown;
  /** Village south of the castle ring: centre and wheat fields for the runtime (optional). Its houses, well and props are also listed above. */
  village?: LabVillage;
  /** Greybox cannons with their ball pile (optional; destruction scene only). */
  cannons?: readonly LabCannonPoint[];
  dummies: readonly LabDummy[];
  /** Village life: shipped props and animals (optional). */
  decor?: readonly LabDecor[];
  /** Non-solid scenery (campfires, rocks) from shipped models; no colliders. Optional. Appended last, so no key above moved. */
  scenery?: readonly LabScenery[];
  hostiles: readonly HostileSpawn[];
  /** Hostiles skip duty and chase at once; otherwise they wait until the hero comes near. */
  hostilesAggroOnSpawn: boolean;
};

/** Town square around the well, east of the cannon and kegs. Patrol corners sit on a loop round the well. */
const TOWN_WELL: LabPoint = { x: 22, z: 2 };
const TOWN_POSTS: readonly HostileDutyPoi[] = [
  { id: 'town_nw', kind: 'patrol', x: 16, z: -3, faceYaw: 0.87, durationSec: [0.6, 1.4] },
  { id: 'town_ne', kind: 'patrol', x: 28, z: -3, faceYaw: -0.87, durationSec: [0.6, 1.4] },
  { id: 'town_se', kind: 'patrol', x: 28, z: 7, faceYaw: -2.27, durationSec: [0.6, 1.4] },
  { id: 'town_sw', kind: 'patrol', x: 16, z: 7, faceYaw: 2.27, durationSec: [0.6, 1.4] },
  // West of the cannon: the three guards already on the pad keep to their own posts.
  { id: 'west_shield', kind: 'post', x: -11, z: -2, faceYaw: Math.PI / 2, durationSec: [4, 8] },
  { id: 'west_brute', kind: 'post', x: -13, z: 4, faceYaw: Math.PI / 2, durationSec: [4, 8] },
  { id: 'west_raider', kind: 'post', x: -10, z: 9, faceYaw: Math.PI / 2, durationSec: [4, 8] },
];
const TOWN_PATROL_ROUTE = ['town_nw', 'town_ne', 'town_se', 'town_sw'] as const;
const TOWN: LabTown = {
  buildings: [],
  props: [],
  posts: TOWN_POSTS,
  patrolRoute: TOWN_PATROL_ROUTE,
};
const TOWN_GUARD = { followPatrolRoute: true, schedule: ['patrol'] as const, posts: TOWN_POSTS, patrolRoute: TOWN_PATROL_ROUTE };

/** Evenly spaced grid centred on x, growing toward -z (the spawn camera's view). */
function grid(cols: number, rows: number, z: number, dx: number, dz: number): LabPoint[] {
  return Array.from({ length: cols * rows }, (_, i) => ({
    x: ((i % cols) - (cols - 1) / 2) * dx,
    z: z - Math.floor(i / cols) * dz,
  }));
}

export const LAB_SCENES = {
  destruction: {
    chromeTitle: 'Lab — destruction, cannon, combat & town',
    groundHalfExtentM: 240,
    hero: { x: 0, z: -6, yaw: 0 },
    // Oaks: the west grove and the north-east line are fellable; the rest keep clear of the cannon lane.
    oaks: [
      { x: -7, z: 3 },
      { x: -20, z: -6 },
      { x: -22, z: 10 },
      { x: 10, z: -17 },
      { x: 24, z: -19 },
      { x: 36, z: -15 },
      { x: 36, z: -2 },
      // Three more so every tree variant shows; clear of the cannon lane, the houses and the fence run.
      { x: -24, z: -24 },
      { x: 14, z: 24 },
      { x: -34, z: 26 },
    ],
    barrels: [{ x: 2.5, z: 1.5 }, { x: 14, z: 0 }, { x: 31.5, z: -6 }, { x: 31, z: 12 }],
    kegs: [{ x: 5, z: 3 }, { x: 5, z: 6.5 }, { x: 5, z: 10 }],
    /** Town crates and apple barrel moved out of the solid cover; stool, chair and table on open ground. */
    shatterProps: [
      { kind: 'crate', x: 26, z: -1 },
      { kind: 'crate', x: 30, z: 0 },
      { kind: 'barrelApples', x: 26, z: 11 },
      // Apple crate moved out of the town props: breakable like the other crates.
      { kind: 'farmCrateApple', x: 18, z: 11 },
      { kind: 'stool', x: 6, z: -10 },
      { kind: 'chair', x: 30, z: 16 },
      { kind: 'table', x: -4, z: -18 },
      // Village stall and cart moved here from decor (breakable); wagon on open ground NW of the houses.
      { kind: 'stall', x: 23, z: -4, rotY: Math.PI },
      { kind: 'stallCart', x: 31, z: 8, rotY: 0.5 },
      { kind: 'wagon', x: 14, z: -12 },
      // Town benches and bucket moved from decor and town cover: breakable like the crates.
      { kind: 'bench', x: 19, z: 5 },
      { kind: 'bench', x: 25, z: 5 },
      { kind: 'bucket', x: 21, z: 6 },
      // Hexagon pack pieces: deterministic grid south of the town (x -24..0, z 22..30), clear of the cannon lane and the hero start.
      { kind: 'crateABig', x: -24, z: 22 },
      { kind: 'crateASmall', x: -18, z: 22 },
      { kind: 'crateBBig', x: -12, z: 22 },
      { kind: 'crateBSmall', x: -6, z: 22 },
      { kind: 'crateLongA', x: 0, z: 22 },
      { kind: 'crateOpen', x: -24, z: 26 },
      { kind: 'sack', x: -18, z: 26 },
      { kind: 'pallet', x: -12, z: 26 },
      { kind: 'wheelbarrow', x: -6, z: 26 },
      { kind: 'weaponRack', x: 0, z: 26 },
      { kind: 'ladder', x: -24, z: 30 },
      { kind: 'bucketEmpty', x: -18, z: 30 },
      { kind: 'bucketWater', x: -12, z: 30 },
      { kind: 'bucketArrows', x: -6, z: 30 },
      { kind: 'tent', x: 0, z: 30 },
      // Batch A and B: a row south-east of the Hexagon grid (z 36), clear of the cannon lane and the hero start.
      // Breaks beyond CONFIG.destructionPilot.chaos.farM from the hero get chips only, so these stay inside it.
      { kind: 'barrel', x: -21, z: 30 },
      { kind: 'crateLongB', x: -15.5, z: 33 },
      { kind: 'crateLongC', x: -12, z: 36 },
      { kind: 'crateLongEmpty', x: -6, z: 36 },
      { kind: 'campfireLogs', x: 0, z: 36 },
      { kind: 'resourceLumber', x: 6, z: 36 },
      { kind: 'resourceStone', x: 12, z: 36 },
      // Castle yard (labCastleYard.ts), appended so every earlier shatter id keeps its index.
      ...CASTLE_YARD.shatterProps,
      // Village props (labVillage.ts), appended after the castle yard.
      ...LAB_VILLAGE.shatterProps,
    ],
    // West field, clear of the cannon lane (z≈0, x -15..0) and the hero start. Palisade run ~25 m north-south, its gate at the north end.
    fences: [{ x: -30, z: -12 }],
    // Castle camp: a walk-in tent west of the campfire, opening facing the fire (labCastleYard.ts).
    tents: CASTLE_YARD.tents,
    topples: [
      { kind: 'gate', x: -30, z: -28 },
      { kind: 'target', x: -34, z: 14 },
      { kind: 'flagBlue', x: -36, z: -2 },
      { kind: 'flagRed', x: 36, z: -26 },
      ...CASTLE_YARD.topples,
    ],
    // Village south of the castle ring (labVillage.ts): appended after the castle yard, so earlier shatter ids keep their index.
    village: LAB_VILLAGE,
    walls: [{ x: 0, z: 12 }],
    /** Destructible houses (the lab's own pieces): the walk-in cottage and the two town izbas. */
    houses: [{ x: 0, z: 0 }, { x: 17, z: -7 }, { x: 27, z: -7 }, ...LAB_VILLAGE.houses],
    towers: [{ x: 34, z: 8 }],
    // Citadel at the centre of the castle ring (3, -150), inside its walls; the ring's south gate faces the hero. Built to size, so placement takes position only.
    citadels: [{ x: 3, z: -150 }],
    // Baked to 5.5 m and quarter-turn yaw in the asset, so placement takes position only.
    mills: [{ x: 12, z: 14 }],
    // Floor weapons beside the hero start (the strip's loot weapons, lab-placed).
    weapons: [
      { kind: 'light', x: -3.2, z: -9.5 },
      { kind: 'heavy', x: 3.2, z: -9.5 },
    ],
    // Baked to 2 m in the asset, so placement takes position only.
    wells: [TOWN_WELL, ...CASTLE_YARD.wells, ...LAB_VILLAGE.wells],
    // Baked to 3.6 m in the asset, so placement takes position only.
    markets: [{ x: 22, z: 13 }, ...CASTLE_YARD.markets],
    // Baked to 4.5 m in the asset, so placement takes position only. Far south-east and north-east, clear of the hero start and every other point.
    homesA: [{ x: 26, z: 28 }, { x: 31, z: -24 }],
    // Castle ring: 36.8 m square centred (3, -150). The ring sits 100 m north of the pad (moved 100 m north from (3, -50)).
    // Towers (8 m) sit on the corners, 36.8 m apart centre to centre; 3.2 m wall pieces fill the sides between the tower
    // edges (the south side has the gate in the middle, the back wall has the back door). Clear of the lab points by at
    // least 1 m (see lab-layout.test.ts).
    castle: [
      { kind: 'tower', x: -15.4, z: -168.4 },
      { kind: 'tower', x: 21.4, z: -168.4 },
      { kind: 'tower', x: 21.4, z: -131.6 },
      { kind: 'tower', x: -15.4, z: -131.6 },
      // Back wall: raised on a plinth (lift), so the back door passage sits above the steps outside.
      { kind: 'straight', x: -9.8, z: -168.4, rotY: -Math.PI / 2, lift: 0.8 },
      { kind: 'straight', x: -6.6, z: -168.4, rotY: -Math.PI / 2, lift: 0.8 },
      { kind: 'straight', x: -3.4, z: -168.4, rotY: -Math.PI / 2, lift: 0.8 },
      { kind: 'straight', x: -0.2, z: -168.4, rotY: -Math.PI / 2, lift: 0.8 },
      { kind: 'gate', x: 3, z: -168.4, rotY: -Math.PI / 2, dark: true, lift: 0.8 },
      { kind: 'straight', x: 6.2, z: -168.4, rotY: -Math.PI / 2, lift: 0.8 },
      { kind: 'straight', x: 9.4, z: -168.4, rotY: -Math.PI / 2, lift: 0.8 },
      { kind: 'straight', x: 12.6, z: -168.4, rotY: -Math.PI / 2, lift: 0.8 },
      { kind: 'straight', x: 15.8, z: -168.4, rotY: -Math.PI / 2, lift: 0.8 },
      { kind: 'straight', x: -9.8, z: -131.6, rotY: Math.PI / 2 },
      { kind: 'straight', x: -6.6, z: -131.6, rotY: Math.PI / 2 },
      { kind: 'straight', x: -3.4, z: -131.6, rotY: Math.PI / 2 },
      { kind: 'straight', x: -0.2, z: -131.6, rotY: Math.PI / 2 },
      { kind: 'gate', x: 3, z: -131.6, rotY: Math.PI / 2 },
      { kind: 'straight', x: 6.2, z: -131.6, rotY: Math.PI / 2 },
      { kind: 'straight', x: 9.4, z: -131.6, rotY: Math.PI / 2 },
      { kind: 'straight', x: 12.6, z: -131.6, rotY: Math.PI / 2 },
      { kind: 'straight', x: 15.8, z: -131.6, rotY: Math.PI / 2 },
      { kind: 'straight', x: 21.4, z: -162.8, rotY: Math.PI },
      { kind: 'straight', x: 21.4, z: -159.6, rotY: Math.PI },
      { kind: 'straight', x: 21.4, z: -156.4, rotY: Math.PI },
      { kind: 'straight', x: 21.4, z: -153.2, rotY: Math.PI },
      { kind: 'straight', x: 21.4, z: -150, rotY: Math.PI },
      { kind: 'straight', x: 21.4, z: -146.8, rotY: Math.PI },
      { kind: 'straight', x: 21.4, z: -143.6, rotY: Math.PI },
      { kind: 'straight', x: 21.4, z: -140.4, rotY: Math.PI },
      { kind: 'straight', x: 21.4, z: -137.2, rotY: Math.PI },
      { kind: 'straight', x: -15.4, z: -162.8, rotY: 0 },
      { kind: 'straight', x: -15.4, z: -159.6, rotY: 0 },
      { kind: 'straight', x: -15.4, z: -156.4, rotY: 0 },
      { kind: 'straight', x: -15.4, z: -153.2, rotY: 0 },
      { kind: 'straight', x: -15.4, z: -150, rotY: 0 },
      { kind: 'straight', x: -15.4, z: -146.8, rotY: 0 },
      { kind: 'straight', x: -15.4, z: -143.6, rotY: 0 },
      { kind: 'straight', x: -15.4, z: -140.4, rotY: 0 },
      { kind: 'straight', x: -15.4, z: -137.2, rotY: 0 },
    ],
    town: TOWN,
    // 15 m west of the walk-in house (0, 0), muzzle pointing straight at it (+x). The ball pile sits on the same 15 m circle, beside the carriage and off the line of fire.
    cannons: [{ x: -15, z: 0, pile: { x: -14.926, z: 1.49 }, yaw: Math.PI / 2 }],
    dummies: [{ x: -6, y: 0.72, z: -13 }, { x: -9, y: 0.72, z: -13 }],
    hostiles: [
      // Pad guards hold their own posts; they are not on the town patrol.
      { x: -11, z: -2, archetype: 'shieldGuard', homePostId: 'west_shield', duty: 'post', schedule: ['post'], posts: TOWN_POSTS },
      { x: -13, z: 4, archetype: 'twoHandBrute', homePostId: 'west_brute', duty: 'post', schedule: ['post'], posts: TOWN_POSTS },
      { x: -10, z: 9, archetype: 'lightRaider', homePostId: 'west_raider', duty: 'post', schedule: ['post'], posts: TOWN_POSTS },
      // Town patrol: three guards walk the well loop, starting one corner apart.
      { x: 16, z: -3, archetype: 'shieldGuard', homePostId: 'town_nw', ...TOWN_GUARD },
      { x: 28, z: 7, archetype: 'lightRaider', homePostId: 'town_se', ...TOWN_GUARD },
      { x: 16, z: 7, archetype: 'twoHandBrute', homePostId: 'town_sw', ...TOWN_GUARD },
    ],
    /** Village life: shipped barrels, carts, stalls and grazing animals around the well and the town. */
    decor: [
      { kind: 'barrel', x: 19, z: -2 },
      { kind: 'barrel', x: 20.5, z: -1.0 },
      { kind: 'cow', x: 14, z: 10, rotY: 2.2 },
      { kind: 'horse', x: 33, z: -4, rotY: -0.6 },
      { kind: 'donkey', x: 35, z: 2, rotY: 2.6 },
      { kind: 'alpaca', x: 13, z: -6, rotY: 0.3 },
      ...CASTLE_YARD.decor,
    ],
    /** Castle yard campfire and rock (non-solid). */
    scenery: CASTLE_YARD.scenery,
    hostilesAggroOnSpawn: false,
  },
  /** Stage 4: everything sits in front of the spawn camera, inside the shadow frustum. No combatants, so the perf numbers stay comparable. */
  stress: {
    chromeTitle: 'Lab stress — 100 trees / 30 barrels / 4 walls / 7 kegs',
    groundHalfExtentM: 40,
    hero: { x: 0, z: 26, yaw: Math.PI },
    oaks: grid(10, 10, 8, 4, 4),
    barrels: grid(15, 2, 20, 1.6, 1.6),
    kegs: grid(7, 1, 16.8, 4, 0),
    shatterProps: [],
    walls: grid(4, 1, 14, 8, 0),
    houses: [],
    towers: [],
    dummies: [],
    hostiles: [],
    hostilesAggroOnSpawn: false,
  },
} as const satisfies Record<LabSceneId, LabSceneConfig>;
