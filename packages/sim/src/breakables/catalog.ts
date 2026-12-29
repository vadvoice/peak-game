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
  mills?: readonly Point[];
  houses: readonly Point[];
};

export type StructureKind = 'wall' | 'tower' | 'mill' | 'house';

/** Support graph file per structure kind (`public/data/destruction/<name>.support.json`). */
export const STRUCTURE_GRAPH: Record<StructureKind, string> = {
  wall: 'wall',
  tower: 'watchtower',
  mill: 'lumbermill',
  house: 'house',
};

export type CatalogPiece = SupportPiece & { asset: string };
/** Graph data as the catalog reads it: the shipped `*.support.json` satisfies this. */
export type CatalogGraph = { id: string; pieces: readonly CatalogPiece[] };

export type BreakableEntry = {
  id: string;
  kind: 'oak' | 'barrel' | 'shatter' | 'piece';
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
  wagon: 'prop-destruction-wagon',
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
  'Lantern_Wall.gltf': 'prop-destruction-lantern',
};

/** Id of the `index`th layout point of a kind: `oak:2`, `barrel:0`, `wall:1`. */
export function breakableId(kind: string, index: number): string {
  return `${kind}:${index}`;
}

/** Id of one piece of a structure: `wall:0/g_door`. */
export function pieceBreakableId(structure: string, piece: string): string {
  return `${structure}/${piece}`;
}

/**
 * Entries for every lab breakable except kegs, cannons, gun posts and house furniture,
 * which stay local until their phases. `colliderHp` reads the scale table; a missing row throws.
 * Returns each structure's graph under its structure id, for the break book.
 */
export function buildBreakableCatalog(
  layout: CatalogLayout,
  graphs: Record<StructureKind, CatalogGraph>,
  colliderHp: (colliderId: string) => number,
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

  const structureLists: [StructureKind, readonly Point[]][] = [
    ['wall', layout.walls],
    ['tower', layout.towers],
    ['mill', layout.mills ?? []],
    ['house', layout.houses],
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
          radiusM: 5,
          structure: sid,
          piece: piece.id,
        });
      }
    });
  }
  return { entries, structures };
}

