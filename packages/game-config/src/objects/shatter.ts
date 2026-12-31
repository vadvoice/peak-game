// Shatter family: breakable props with a chunk set (`public/data/destruction`). Values mirror `SHATTER_PROP_SPECS`
// in apps/game/src/world/shatterPlacement.ts; ids match `LabShatterPropKind`, plus `barrel` and the `keg`.
import type { ObjectDef, HeightSpec } from './types';

const prop = (h: HeightSpec = { key: 'propHeight' }): HeightSpec => h;

/** One shatter prop: intact model, chunk set, scale-table collider, height. */
function shatter(model: string, chunks: string, collider: string, height: HeightSpec = prop(), seat?: ObjectDef['seat']): ObjectDef {
  return {
    level: 'molecule',
    model,
    height,
    solid: true,
    breakable: true,
    breakage: { mode: 'shatter', chunks, collider },
    ...(seat ? { seat } : {}),
  };
}

export const SHATTER_OBJECTS = {
  crate: shatter('/models/props/Crate_Wooden.gltf', '/data/destruction/crate.chunks.json', 'prop-destruction-crate'),
  barrelApples: shatter('/models/props/Barrel_Apples.gltf', '/data/destruction/barrel_apples.chunks.json', 'prop-destruction-barrel-apples'),
  stool: shatter('/models/props/Stool.gltf', '/data/destruction/stool.chunks.json', 'prop-destruction-stool', prop({ key: 'stoolHeight' }), 'stool'),
  chair: shatter('/models/props/Chair_1.gltf', '/data/destruction/chair.chunks.json', 'prop-destruction-chair', prop({ key: 'chairHeight' }), 'chair'),
  table: shatter('/models/props/Table_Large.gltf', '/data/destruction/table.chunks.json', 'prop-destruction-table', prop({ key: 'tableHeight' })),
  stall: shatter('/models/props/Stall_Empty.gltf', '/data/destruction/stall.chunks.json', 'prop-destruction-stall', { m: 2.4 }),
  farmCrateApple: shatter('/models/props/FarmCrate_Apple.gltf', '/data/destruction/farm_crate_apple.chunks.json', 'prop-destruction-farm-crate-apple', { m: 0.55 }),
  stallCart: shatter('/models/props/Stall_Cart_Empty.gltf', '/data/destruction/stall_cart.chunks.json', 'prop-destruction-stall-cart', { m: 1.5 }),
  wagon: shatter('/models/props/Prop_Wagon.gltf', '/data/destruction/wagon.chunks.json', 'prop-destruction-wagon', { m: 1.5 }),
  bench: shatter('/models/props/Bench.gltf', '/data/destruction/bench.chunks.json', 'prop-destruction-bench', { m: 0.6 }),
  bucket: shatter('/models/props/Bucket_Wooden_1.gltf', '/data/destruction/bucket.chunks.json', 'prop-destruction-bucket', { m: 0.45 }),
  crateABig: shatter('/models/props/crate_A_big.gltf', '/data/destruction/crate_a_big.chunks.json', 'prop-destruction-crate-a-big'),
  crateASmall: shatter('/models/props/crate_A_small.gltf', '/data/destruction/crate_a_small.chunks.json', 'prop-destruction-crate-a-small'),
  crateBBig: shatter('/models/props/crate_B_big.gltf', '/data/destruction/crate_b_big.chunks.json', 'prop-destruction-crate-b-big'),
  crateBSmall: shatter('/models/props/crate_B_small.gltf', '/data/destruction/crate_b_small.chunks.json', 'prop-destruction-crate-b-small'),
  crateLongA: shatter('/models/props/crate_long_A.gltf', '/data/destruction/crate_long_a.chunks.json', 'prop-destruction-crate-long-a'),
  crateOpen: shatter('/models/props/crate_open.gltf', '/data/destruction/crate_open.chunks.json', 'prop-destruction-crate-open'),
  sack: shatter('/models/props/sack.gltf', '/data/destruction/sack.chunks.json', 'prop-destruction-sack'),
  pallet: shatter('/models/props/pallet.gltf', '/data/destruction/pallet.chunks.json', 'prop-destruction-pallet'),
  wheelbarrow: shatter('/models/props/wheelbarrow.gltf', '/data/destruction/wheelbarrow.chunks.json', 'prop-destruction-wheelbarrow'),
  weaponRack: shatter('/models/props/weaponrack.gltf', '/data/destruction/weaponrack.chunks.json', 'prop-destruction-weaponrack'),
  ladder: shatter('/models/props/ladder.gltf', '/data/destruction/ladder.chunks.json', 'prop-destruction-ladder'),
  bucketEmpty: shatter('/models/props/bucket_empty.gltf', '/data/destruction/bucket_empty.chunks.json', 'prop-destruction-bucket-empty'),
  bucketWater: shatter('/models/props/bucket_water.gltf', '/data/destruction/bucket_water.chunks.json', 'prop-destruction-bucket-water'),
  bucketArrows: shatter('/models/props/bucket_arrows.gltf', '/data/destruction/bucket_arrows.chunks.json', 'prop-destruction-bucket-arrows'),
  tent: shatter('/models/props/tent.gltf', '/data/destruction/tent.chunks.json', 'prop-destruction-tent'),
  barrel: shatter('/models/props/Barrel.gltf', '/data/destruction/barrel.chunks.json', 'prop-destruction-barrel'),
  // The keg: the barrel, which explodes on break (the lab paints it red and runs the blast).
  keg: {
    ...shatter('/models/props/Barrel.gltf', '/data/destruction/barrel.chunks.json', 'prop-destruction-barrel'),
    breakage: { mode: 'shatter', chunks: '/data/destruction/barrel.chunks.json', collider: 'prop-destruction-barrel', onBreak: 'keg' },
  },
  crateLongB: shatter('/models/props/crate_long_B.gltf', '/data/destruction/crate_long_b.chunks.json', 'prop-destruction-crate-long-b'),
  crateLongC: shatter('/models/props/crate_long_C.gltf', '/data/destruction/crate_long_c.chunks.json', 'prop-destruction-crate-long-c'),
  crateLongEmpty: shatter('/models/props/crate_long_empty.gltf', '/data/destruction/crate_long_empty.chunks.json', 'prop-destruction-crate-long-empty'),
  campfireLogs: shatter('/models/nature/campfire_logs.glb', '/data/destruction/campfire_logs.chunks.json', 'prop-destruction-campfire-logs', { m: 0.443 }),
  resourceLumber: shatter('/models/props/resource_lumber.gltf', '/data/destruction/resource_lumber.chunks.json', 'prop-destruction-resource-lumber', { m: 0.5 }),
  resourceStone: shatter('/models/props/resource_stone.gltf', '/data/destruction/resource_stone.chunks.json', 'prop-destruction-resource-stone', { m: 0.6 }),
} satisfies Record<string, ObjectDef>;
