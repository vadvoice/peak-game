// Structures: collapse buildings and walls, topples, live trees. Owned by the structures data worker.
import type { ObjectDef } from './types';

const collapse = (graph: string, extra: Partial<ObjectDef> = {}): ObjectDef => ({
  level: 'molecule',
  solid: true,
  breakable: true,
  breakage: { mode: 'collapse', graph },
  ...extra,
});

const topple = (model: string, key: 'fenceHeight' | 'allyHeight' | 'bannerHeight', collider: string): ObjectDef => ({
  level: 'molecule',
  model,
  height: { key },
  solid: true,
  breakable: true,
  breakage: { mode: 'topple', collider },
});

/** A live tree that fells on hit: the intact model, fitted to the canopy height, and its cut model. */
const tree = (model: string, heightAsset: string, fellModel: string): ObjectDef => ({
  level: 'molecule',
  model,
  height: { asset: heightAsset },
  solid: true,
  breakable: true,
  breakage: { mode: 'fell', collider: 'prop-destruction-oak', fellModel },
});

/** Town buildings from the non-breakable environment kits: solid, blocks, never breaks. */
const townBuilding = (model: string, height: ObjectDef['height'], level: ObjectDef['level'] = 'molecule'): ObjectDef => ({
  level,
  model,
  height,
  solid: true,
  breakable: false,
});

export const STRUCTURE_OBJECTS = {
  // Training dummy: a dynamic combat capsule (no model of its own); the lab and the strip place it through the library.
  dummy: { level: 'molecule', solid: true, breakable: true, breakage: { mode: 'dummy' } },
  // Greybox cannon: the cannon rig builds it (carriage, barrel, wheels, gun post) from its shipped assets. An assembly, so an organism.
  cannon: { level: 'organism', solid: true, breakable: true, breakage: { mode: 'cannon' } },
  'town-watchtower': townBuilding('/models/environment/watchtower.glb', { asset: 'shipped-watchtower' }, 'organism'),
  'town-well': townBuilding('/models/environment/well.glb', { m: 2 }, 'organism'),
  'town-market': townBuilding('/models/environment/market.glb', { asset: 'shipped-market' }, 'organism'),
  // Castle kit units (one family, Kenney Castle Kit): solid walls and towers, non-breakable, built by the castle placers.
  castle_wall_straight: townBuilding('/models/environment/castle/wall_straight.glb', { asset: 'shipped-castle-wall-straight' }),
  castle_wall_corner: townBuilding('/models/environment/castle/wall_corner.glb', { asset: 'shipped-castle-wall-corner' }),
  castle_wall_gate: townBuilding('/models/environment/castle/wall_gate.glb', { asset: 'shipped-castle-wall-gate' }),
  castle_tower_square: townBuilding('/models/environment/castle/tower_square.glb', { asset: 'shipped-castle-tower-square' }),
  wall: collapse('wall'),
  fence: collapse('fence'),
  watchtower: collapse('watchtower', { level: 'organism' }),
  citadel: { ...collapse('citadel', { level: 'organism' }), breakage: { mode: 'collapse', graph: 'citadel', colliderBounds: 'building' } },
  lumbermill: collapse('lumbermill', { level: 'organism' }),
  well: collapse('well', { level: 'organism', groundLayer: { model: '/models/destruction/well/Well_Sections.gltf', node: 'well_base' } }),
  market: collapse('market', { level: 'organism', groundLayer: { model: '/models/destruction/market/Market_Sections.gltf', node: 'market_base' } }),
  home_A: collapse('home_A', { level: 'organism' }),
  house: collapse('house', { level: 'organism' }),
  // Walk-in tent (Kenney open-front tent, scaled to 3.2 m). One body with hp; its collider is the canvas triangles, so the front stays open.
  tent_large: {
    level: 'organism',
    model: '/models/environment/tent_large.glb',
    height: { m: 3.2 },
    solid: true,
    breakable: true,
    breakage: { mode: 'single', collider: 'prop-destruction-tent', colliderBounds: 'doorway' },
  },
  gate: topple('/models/environment/fence_wood_straight_gate.gltf', 'fenceHeight', 'prop-destruction-palisade-gate'),
  target: topple('/models/props/target.gltf', 'allyHeight', 'prop-destruction-archery-target'),
  flagBlue: topple('/models/environment/flag_blue.gltf', 'bannerHeight', 'prop-destruction-flag'),
  flagRed: topple('/models/environment/flag_red.gltf', 'bannerHeight', 'prop-destruction-flag'),
  oak: {
    level: 'molecule',
    model: '/models/nature/tree_oak_fall.glb',
    height: { key: 'treeCanopyMin' },
    solid: true,
    breakable: true,
    breakage: { mode: 'fell', collider: 'prop-destruction-oak', fellModel: '/models/destruction/oak_fell.glb' },
  },
  // Lab tree variants: each intact model with its cut set (same canopy height as the intact model).
  tree_thin: tree('/models/nature/tree_thin_fall.glb', 'shipped-tree-thin-fall', '/models/destruction/fell_thin.glb'),
  tree_cone: tree('/models/nature/tree_cone_fall.glb', 'shipped-tree-cone-fall', '/models/destruction/fell_cone.glb'),
  tree_fat: tree('/models/nature/tree_fat_fall.glb', 'shipped-tree-fat-fall', '/models/destruction/fell_fat.glb'),
  tree_tall: tree('/models/nature/tree_tall_fall.glb', 'shipped-tree-tall-fall', '/models/destruction/fell_tall.glb'),
  tree_simple: tree('/models/nature/tree_simple_fall.glb', 'shipped-tree-simple-fall', '/models/destruction/fell_simple.glb'),
  tree_detailed: tree('/models/nature/tree_detailed_fall.glb', 'shipped-tree-detailed-fall', '/models/destruction/fell_detailed.glb'),
  tree_kaykit_a: tree('/models/nature/kaykit_tree_a.glb', 'shipped-kaykit-tree-a', '/models/destruction/fell_kaykit_a.glb'),
  tree_kaykit_b: tree('/models/nature/kaykit_tree_b.glb', 'shipped-kaykit-tree-b', '/models/destruction/fell_kaykit_b.glb'),
  tree_kaykit_c: tree('/models/nature/kaykit_tree_c.glb', 'shipped-kaykit-tree-c', '/models/destruction/fell_kaykit_c.glb'),
} satisfies Record<string, ObjectDef>;
