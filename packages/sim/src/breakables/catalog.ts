/**
 * Lab breakables as data. The server and the client name a prop the same way: the
 * id comes from the lab layout index (`oak:2`) or the structure piece (`wall:0/g_door`),
 * and hp comes from the scale table through the collider ids below.
 */
import type { SupportPiece } from './supportGraph';

export type Point = { x: number; z: number };

/** The lab layout fields the catalog reads (`LabSceneConfig` satisfies it). */
export type CatalogLayout = {
  oaks: readonly Point[];
  barrels: readonly Point[];
  shatterProps: readonly (Point & { kind: string })[];
  walls: readonly Point[];
  towers: readonly Point[];
  /** Citadel: the keep landmark (citadel.support.json, one piece per block). Optional. */
  citadels?: readonly Point[];
  /** Palisade runs (fence.support.json, centred on the point). */
  fences?: readonly Point[];
  /** Toppling props: gate, target, flags (`LabTopple`). */
  topples?: readonly (Point & { kind: string })[];
  mills?: readonly Point[];
  wells?: readonly Point[];
  markets?: readonly Point[];
  houses: readonly Point[];
  /** Blue Hexagon home (home_A.support.json, seven pieces). Optional. */
  homesA?: readonly Point[];
  /** Cannon rest yaw per cannon (`LabCannonPoint`); the gun post turns with it. */
  cannons?: readonly (Point & { yaw?: number })[];
};

/** A gun post piece in cannon-local space (barrel along +Z), as `gunPost.ts` places it. */
export type GunPostPiece = { name: string; kind: 'wall' | 'stone'; x: number; z: number };
export const GUN_POST_PIECES: readonly GunPostPiece[] = [
  { name: 'flank-left-rear', kind: 'wall', x: -1.5, z: -1.13 },
  { name: 'flank-left-front', kind: 'wall', x: -1.5, z: 1.27 },
  { name: 'flank-right-rear', kind: 'wall', x: 1.5, z: -1.13 },
  { name: 'flank-right-front', kind: 'wall', x: 1.5, z: 1.27 },
  { name: 'rear-corner-left', kind: 'stone', x: -2.1, z: -2.6 },
  { name: 'rear-corner-right', kind: 'stone', x: 2.1, z: -2.6 },
];

/** One item of `house.furniture.json`. Only solid items break; the centre is in house space. */
export type FurnitureItem = { id: string; x: number; z: number; solid: boolean };

/** Hp that the scale table does not hold: lab furniture and gun post pieces (`CONFIG`). */
export type CatalogTuning = {
  furniture: readonly FurnitureItem[];
  furnitureHp: number;
  postWallHp: number;
};

export type StructureKind = 'wall' | 'tower' | 'citadel' | 'mill' | 'well' | 'market' | 'house' | 'homeA' | 'fence';

/** Support graph file per structure kind (`public/data/destruction/<name>.support.json`). */
export const STRUCTURE_GRAPH: Record<StructureKind, string> = {
  wall: 'wall',
  tower: 'watchtower',
  citadel: 'citadel',
  mill: 'lumbermill',
  well: 'well',
  market: 'market',
  house: 'house',
  homeA: 'home_A',
  fence: 'fence',
};

export type CatalogPiece = SupportPiece & { asset: string };
/** Graph data as the catalog reads it: the shipped `*.support.json` satisfies this. */
export type CatalogGraph = { id: string; pieces: readonly CatalogPiece[] };

export type BreakableEntry = {
  id: string;
  kind: 'oak' | 'barrel' | 'shatter' | 'topple' | 'piece' | 'furniture' | 'post';
  /** Full hp, from the scale-table row. */
  hp: number;
  /** Hit centre. A structure piece uses its structure's origin. */
  x: number;
  z: number;
  /** Slack added to the hit range check. */
  radiusM: number;
  /** For a structure piece: the structure id and the piece id in its graph. */
  structure?: string;
  piece?: string;
};

export const OAK_COLLIDER = 'prop-destruction-oak';
export const BARREL_COLLIDER = 'prop-destruction-barrel';
/** Kind of a shatter prop (`LabShatterPropKind`) → scale-table collider id. */
export const SHATTER_COLLIDER: Record<string, string> = {
  crate: 'prop-destruction-crate',
  barrelApples: 'prop-destruction-barrel-apples',
  stool: 'prop-destruction-stool',
  chair: 'prop-destruction-chair',
  table: 'prop-destruction-table',
  stall: 'prop-destruction-stall',
  stallCart: 'prop-destruction-stall-cart',
  farmCrateApple: 'prop-destruction-farm-crate-apple',
  wagon: 'prop-destruction-wagon',
  bench: 'prop-destruction-bench',
  bucket: 'prop-destruction-bucket',
  crateABig: 'prop-destruction-crate-a-big',
  crateASmall: 'prop-destruction-crate-a-small',
  crateBBig: 'prop-destruction-crate-b-big',
  crateBSmall: 'prop-destruction-crate-b-small',
  crateLongA: 'prop-destruction-crate-long-a',
  crateOpen: 'prop-destruction-crate-open',
  sack: 'prop-destruction-sack',
  pallet: 'prop-destruction-pallet',
  wheelbarrow: 'prop-destruction-wheelbarrow',
  weaponRack: 'prop-destruction-weaponrack',
  ladder: 'prop-destruction-ladder',
  bucketEmpty: 'prop-destruction-bucket-empty',
  bucketWater: 'prop-destruction-bucket-water',
  bucketArrows: 'prop-destruction-bucket-arrows',
  tent: 'prop-destruction-tent',
  barrel: 'prop-destruction-barrel',
  crateLongB: 'prop-destruction-crate-long-b',
  crateLongC: 'prop-destruction-crate-long-c',
  crateLongEmpty: 'prop-destruction-crate-long-empty',
  campfireLogs: 'prop-destruction-campfire-logs',
  resourceLumber: 'prop-destruction-resource-lumber',
  resourceStone: 'prop-destruction-resource-stone',
};

/** Kind of a toppling prop (`LabToppleKind`) → scale-table collider id. */
export const TOPPLE_COLLIDER: Record<string, string> = {
  gate: 'prop-destruction-palisade-gate',
  target: 'prop-destruction-archery-target',
  flagBlue: 'prop-destruction-flag',
  flagRed: 'prop-destruction-flag',
};

/** Map building asset basename → scale-table collider id (structure pieces). */
export const PIECE_COLLIDER: Record<string, string> = {
  'Corner_Exterior_Brick.gltf': 'prop-destruction-wall-corner',
  'Wall_UnevenBrick_Door_Flat.gltf': 'prop-destruction-wall-door-frame',
  'Wall_UnevenBrick_Straight.gltf': 'prop-destruction-wall-straight',
  'Wall_UnevenBrick_Window_Wide_Flat.gltf': 'prop-destruction-wall-window-wide',
  'Wall_UnevenBrick_Window_Thin_Round.gltf': 'prop-destruction-wall-window-thin',
  'Door_1_Flat.gltf': 'prop-destruction-wall-door-leaf',
  'Wall_BottomCover.gltf': 'prop-destruction-wall-skirt',
  'Floor_WoodDark.gltf': 'prop-destruction-wall-floor',
  'DoorFrame_Flat_WoodDark.gltf': 'prop-destruction-wall-door-trim',
  'Roof_4x6_Sections.gltf': 'prop-destruction-house-roof',
  'Roof_Front_Brick4.gltf': 'prop-destruction-house-gable',
  'Watchtower_Sections.gltf': 'prop-destruction-watchtower-section',
  'Lumbermill_Sections.gltf': 'prop-destruction-lumbermill-section',
  'Well_Sections.gltf': 'prop-destruction-well-section',
  'Home_A_Sections.gltf': 'prop-destruction-home-a-section',
  'Market_Sections.gltf': 'prop-destruction-market-section',
  'Castle_Tower_Sections.gltf': 'prop-destruction-citadel-section',
  'Lantern_Wall.gltf': 'prop-destruction-lantern',
  'Fence_Sections.gltf': 'prop-destruction-fence-section',
};

/** Id of the `index`th layout point of a kind: `oak:2`, `barrel:0`, `wall:1`. */
export function breakableId(kind: string, index: number): string {
  return `${kind}:${index}`;
}

/** Id of one piece of a structure: `wall:0/g_door`. Furniture is `house:0/furn:bed`, a gun post piece `post:0/flank-left-rear`. */
export function pieceBreakableId(structure: string, piece: string): string {
  return `${structure}/${piece}`;
}

/**
 * Entries for every lab breakable except kegs and cannon bodies, which stay local until their waves.
 * `colliderHp` reads the scale table; a missing row throws. Returns each structure's graph under its
 * structure id, for the break book.
 */
export function buildBreakableCatalog(
  layout: CatalogLayout,
  graphs: Record<StructureKind, CatalogGraph>,
  colliderHp: (colliderId: string) => number,
  tuning: CatalogTuning,
): { entries: BreakableEntry[]; structures: Map<string, CatalogGraph> } {
  const entries: BreakableEntry[] = [];
  const structures = new Map<string, CatalogGraph>();

  layout.oaks.forEach((p, i) =>
    entries.push({ id: breakableId('oak', i), kind: 'oak', hp: colliderHp(OAK_COLLIDER), x: p.x, z: p.z, radiusM: 1 }),
  );
  layout.barrels.forEach((p, i) =>
    entries.push({ id: breakableId('barrel', i), kind: 'barrel', hp: colliderHp(BARREL_COLLIDER), x: p.x, z: p.z, radiusM: 0.6 }),
  );
  layout.shatterProps.forEach((p, i) => {
    const colliderId = SHATTER_COLLIDER[p.kind];
    if (!colliderId) throw new Error(`breakables: no collider for shatter kind ${p.kind}`);
    entries.push({ id: breakableId('shatter', i), kind: 'shatter', hp: colliderHp(colliderId), x: p.x, z: p.z, radiusM: 1 });
  });
  (layout.topples ?? []).forEach((p, i) => {
    const colliderId = TOPPLE_COLLIDER[p.kind];
    if (!colliderId) throw new Error(`breakables: no collider for topple kind ${p.kind}`);
    entries.push({ id: breakableId('topple', i), kind: 'topple', hp: colliderHp(colliderId), x: p.x, z: p.z, radiusM: 1 });
  });

  const structureLists: [StructureKind, readonly Point[]][] = [
    ['wall', layout.walls],
    ['tower', layout.towers],
    ['citadel', layout.citadels ?? []],
    ['mill', layout.mills ?? []],
    ['well', layout.wells ?? []],
    ['market', layout.markets ?? []],
    ['house', layout.houses],
    ['homeA', layout.homesA ?? []],
    ['fence', layout.fences ?? []],
  ];
  for (const [kind, points] of structureLists) {
    const graph = graphs[kind];
    points.forEach((p, i) => {
      const sid = breakableId(kind, i);
      structures.set(sid, graph);
      for (const piece of graph.pieces) {
        const base = piece.asset.split('/').pop() ?? piece.asset;
        const colliderId = PIECE_COLLIDER[base];
        if (!colliderId) throw new Error(`breakables: no collider for ${piece.asset}`);
        entries.push({
          id: pieceBreakableId(sid, piece.id),
          kind: 'piece',
          hp: colliderHp(colliderId),
          x: p.x,
          z: p.z,
          // Citadel is 8 m square: its corners sit about 5.7 m from the centre.
          radiusM: kind === 'citadel' ? 6 : 5,
          structure: sid,
          piece: piece.id,
        });
      }
    });
  }
  // Furniture: the house origin plus the item's centre (`placeHouseFurniture` centres each item's bounds).
  layout.houses.forEach((p, h) => {
    for (const item of tuning.furniture) {
      if (!item.solid) continue;
      entries.push({
        id: pieceBreakableId(breakableId('house', h), `furn:${item.id}`),
        kind: 'furniture',
        hp: tuning.furnitureHp,
        x: p.x + item.x,
        z: p.z + item.z,
        radiusM: 1.2,
      });
    }
  });

  // Gun post pieces: cannon-local offsets turned by the rest yaw (same maths as `cannon.ts` centre()).
  (layout.cannons ?? []).forEach((c, i) => {
    const cos = Math.cos(c.yaw ?? 0);
    const sin = Math.sin(c.yaw ?? 0);
    for (const piece of GUN_POST_PIECES) {
      entries.push({
        id: pieceBreakableId(breakableId('post', i), piece.name),
        kind: 'post',
        hp: tuning.postWallHp,
        x: c.x + piece.x * cos + piece.z * sin,
        z: c.z - piece.x * sin + piece.z * cos,
        radiusM: 2,
      });
    }
  });
  return { entries, structures };
}

