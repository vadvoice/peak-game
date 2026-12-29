import type { HostileDutyPoi, HostileSpawn } from '@peak/game-config';

export type LabSceneId = 'destruction' | 'stress';

export type LabPoint = { x: number; z: number };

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
  | 'wagon';
/** `rotY`: heading in radians about +y. Defaults to 0. */
export type LabShatterProp = LabPoint & { kind: LabShatterPropKind; rotY?: number };

/** Passive dummy; `y` is the capsule-centre offset above the feet. */
export type LabDummy = LabPoint & { y: number };

/** Library buildings the town places with colliders (`placeLabTown`). */
export type LabTownBuildingKind = 'watchtower' | 'well' | 'market';
/** Non-destructible library props the town scatters as cover. */
export type LabTownPropKind = 'crate' | 'farmCrate' | 'barrelApples' | 'bench';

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
  | 'bucket'
  | 'cow'
  | 'horse'
  | 'donkey'
  | 'alpaca';

/** `solid`: a prop with a collider (the hero bumps into it); animals stay walk-through decor. */
export type LabDecor = LabPoint & { kind: LabDecorKind; rotY?: number };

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
  /** Destructible lumbermills (the lab's sectioned mill; see `Lumbermill_Sections`). Optional. */
  mills?: readonly LabPoint[];
  /** Library buildings and cover props around a well (optional). */
  town?: LabTown;
  /** Greybox cannons with their ball pile (optional; destruction scene only). */
  cannons?: readonly LabCannonPoint[];
  dummies: readonly LabDummy[];
  /** Village life: shipped props and animals (optional). */
  decor?: readonly LabDecor[];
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
  buildings: [
    { kind: 'well', x: TOWN_WELL.x, z: TOWN_WELL.z },
    { kind: 'market', x: 22, z: 13 },
  ],
  props: [
    { kind: 'bench', x: 19, z: 5 },
    { kind: 'bench', x: 25, z: 5 },
    { kind: 'farmCrate', x: 18, z: 11 },
  ],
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
    groundHalfExtentM: 40,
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
    ],
    barrels: [{ x: 2.5, z: 1.5 }, { x: 14, z: 0 }, { x: 31.5, z: -6 }, { x: 31, z: 12 }],
    kegs: [{ x: 5, z: 3 }, { x: 5, z: 6.5 }, { x: 5, z: 10 }],
    /** Town crates and apple barrel moved out of the solid cover; stool, chair and table on open ground. */
    shatterProps: [
      { kind: 'crate', x: 26, z: -1 },
      { kind: 'crate', x: 30, z: 0 },
      { kind: 'barrelApples', x: 26, z: 11 },
      { kind: 'stool', x: 6, z: -10 },
      { kind: 'chair', x: 30, z: 16 },
      { kind: 'table', x: -4, z: -18 },
      // Village stall and cart moved here from decor (breakable); wagon on open ground NW of the houses.
      { kind: 'stall', x: 23, z: -4, rotY: Math.PI },
      { kind: 'stallCart', x: 31, z: 8, rotY: 0.5 },
      { kind: 'wagon', x: 14, z: -12 },
    ],
    walls: [{ x: 0, z: 12 }],
    /** Destructible houses (the lab's own pieces): the walk-in cottage and the two town izbas. */
    houses: [{ x: 0, z: 0 }, { x: 17, z: -7 }, { x: 27, z: -7 }],
    towers: [{ x: 34, z: 8 }],
    // Baked to 5.5 m and quarter-turn yaw in the asset, so placement takes position only.
    mills: [{ x: 12, z: 14 }],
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
      { kind: 'barrel', x: 19.8, z: -1.2 },
      { kind: 'bucket', x: 21, z: 6 },
      { kind: 'cow', x: 14, z: 10, rotY: 2.2 },
      { kind: 'horse', x: 33, z: -4, rotY: -0.6 },
      { kind: 'donkey', x: 35, z: 2, rotY: 2.6 },
      { kind: 'alpaca', x: 13, z: -6, rotY: 0.3 },
    ],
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

const DEFAULT_SCENE: LabSceneId = 'destruction';

/** `?scene=destruction|stress` on `/lab.html`; unknown ids fall back to destruction. */
export function resolveLabSceneId(): LabSceneId {
  if (typeof window === 'undefined') {
    return DEFAULT_SCENE;
  }
  const raw = new URLSearchParams(window.location.search).get('scene');
  if (raw && raw in LAB_SCENES) {
    return raw as LabSceneId;
  }
  return DEFAULT_SCENE;
}

/** Dev-only `?units=N`: N hostiles in a grid in front of the hero, clamped 0..100. */
const UNITS_MAX = 100;
const UNITS_CELL_M = 1.6;
const UNITS_ROW_Z0 = 4;
const UNITS_ARCHETYPES = ['shieldGuard', 'twoHandBrute', 'lightRaider'] as const;

function unitsHostiles(n: number): HostileSpawn[] {
  const cols = Math.ceil(Math.sqrt(n));
  const out: HostileSpawn[] = [];
  for (let i = 0; i < n; i++) {
    const col = i % cols;
    const row = Math.floor(i / cols);
    out.push({
      x: (col - (cols - 1) / 2) * UNITS_CELL_M,
      z: UNITS_ROW_Z0 + row * UNITS_CELL_M,
      archetype: UNITS_ARCHETYPES[i % UNITS_ARCHETYPES.length],
    });
  }
  return out;
}

/** Raw `?units=` value; dev builds only, so a production build ignores the override. */
export function unitsParam(): string | null {
  if (!import.meta.env.DEV || typeof window === 'undefined') return null;
  return new URLSearchParams(window.location.search).get('units');
}

export function resolveLabScene(): LabSceneConfig {
  const scene: LabSceneConfig = LAB_SCENES[resolveLabSceneId()];
  const raw = unitsParam();
  if (raw === null || raw === '') return scene;
  const n = Math.min(UNITS_MAX, Math.max(0, Math.floor(Number(raw) || 0)));
  return { ...scene, hostiles: unitsHostiles(n), hostilesAggroOnSpawn: true };
}
