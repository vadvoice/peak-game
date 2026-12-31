// Strip hub library entries. Owned by the hub worker; merged in index.ts.
import type { ObjectDef } from './types';

/** Hub wood prop: one collider, single break. Heights mirror the hub's yard props. */
const wood = (model: string, m: number, collider: string): ObjectDef => ({
  model,
  height: { m },
  level: 'molecule',
  solid: true,
  breakable: true,
  breakage: { mode: 'single', collider },
});

export const STRIP_HUB_OBJECTS = {
  // Hub stalls: single breakables with a footprint collider (the hub's own bounds).
  'hub-stall': { model: '/models/props/Stall_Empty.gltf', height: { asset: 'shipped-stall-empty' }, level: 'molecule', solid: true, breakable: true, breakage: { mode: 'single', collider: 'prop-hub-stall', colliderBounds: 'footprint' } },
  'hub-stall-cart': { model: '/models/props/Stall_Cart_Empty.gltf', height: { asset: 'shipped-stall-cart-empty' }, level: 'molecule', solid: true, breakable: true, breakage: { mode: 'single', collider: 'prop-hub-stall', colliderBounds: 'footprint' } },
  'hub-bucket': wood('/models/props/Bucket_Wooden_1.gltf', 0.45, 'prop-hub-crate'),
  'hub-farm-crate-apple': wood('/models/props/FarmCrate_Apple.gltf', 0.55, 'prop-hub-crate'),
  'hub-farm-crate-empty': wood('/models/props/FarmCrate_Empty.gltf', 0.5, 'prop-hub-crate'),
  'hub-barrel-apples': wood('/models/props/Barrel_Apples.gltf', 0.95, 'prop-hub-crate'),
  'hub-bench': wood('/models/props/Bench.gltf', 0.55, 'prop-hub-bench'),
  'hub-fence': {
    model: '/models/nature/fence_planks.glb',
    height: { asset: 'shipped-fence-planks' },
    level: 'molecule',
    solid: true,
    breakable: true,
    breakage: { mode: 'single', collider: 'prop-hub-fence' },
  },
} satisfies Record<string, ObjectDef>;
