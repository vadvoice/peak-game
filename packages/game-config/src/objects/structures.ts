// Structures: collapse buildings and walls, topples, live trees. Owned by the structures data worker.
import type { ObjectDef } from './types';

const collapse = (graph: string, extra: Partial<ObjectDef> = {}): ObjectDef => ({
  solid: true,
  breakable: true,
  breakage: { mode: 'collapse', graph },
  ...extra,
});

const topple = (model: string, key: 'fenceHeight' | 'allyHeight' | 'bannerHeight', collider: string): ObjectDef => ({
  model,
  height: { key },
  solid: true,
  breakable: true,
  breakage: { mode: 'topple', collider },
});

/** Town buildings from the non-breakable environment kits: solid, blocks, never breaks. */
const townBuilding = (model: string, height: ObjectDef['height']): ObjectDef => ({
  model,
  height,
  solid: true,
  breakable: false,
});

export const STRUCTURE_OBJECTS = {
  // Training dummy: a dynamic combat capsule (no model of its own); the lab and the strip place it through the library.
  dummy: { solid: true, breakable: true, breakage: { mode: 'dummy' } },
  // Greybox cannon: the cannon rig builds it (carriage, barrel, wheels, gun post) from its shipped assets.
  cannon: { solid: true, breakable: true, breakage: { mode: 'cannon' } },
  'town-watchtower': townBuilding('/models/environment/watchtower.glb', { asset: 'shipped-watchtower' }),
  'town-well': townBuilding('/models/environment/well.glb', { m: 2 }),
  'town-market': townBuilding('/models/environment/market.glb', { asset: 'shipped-market' }),
  wall: collapse('wall'),
  fence: collapse('fence'),
  watchtower: collapse('watchtower'),
  castle: collapse('castle'),
  lumbermill: collapse('lumbermill'),
  well: collapse('well', { groundLayer: { model: '/models/destruction/well/Well_Sections.gltf', node: 'well_base' } }),
  market: collapse('market', { groundLayer: { model: '/models/destruction/market/Market_Sections.gltf', node: 'market_base' } }),
  home_A: collapse('home_A'),
  house: collapse('house'),
  gate: topple('/models/environment/fence_wood_straight_gate.gltf', 'fenceHeight', 'prop-destruction-palisade-gate'),
  target: topple('/models/props/target.gltf', 'allyHeight', 'prop-destruction-archery-target'),
  flagBlue: topple('/models/environment/flag_blue.gltf', 'bannerHeight', 'prop-destruction-flag'),
  flagRed: topple('/models/environment/flag_red.gltf', 'bannerHeight', 'prop-destruction-flag'),
  oak: {
    model: '/models/nature/tree_oak_fall.glb',
    height: { key: 'treeCanopyMin' },
    solid: true,
    breakable: true,
    breakage: { mode: 'fell', collider: 'prop-destruction-oak' },
  },
} satisfies Record<string, ObjectDef>;
