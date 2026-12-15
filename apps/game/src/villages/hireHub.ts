import * as THREE from 'three';
import {
  CONFIG,
  Layers,
  targetHeightFor,
  type HubCropKind,
  type HubCropPlacement,
  type HubFenceKind,
  type HubLandmarkKind,
  type HubPropKind,
  type HubPropPlacement,
} from '@peak/game-config';
import { loadGltf, tintWarmAmber } from '../assets/loadGltf';
import type { PhysicsWorld } from '../physics/world';
import { sampleHeight } from '../world/landform';
import {
  mountSolid,
  placeOnGround,
  seatOnHeightfield,
} from '../world/seatSolid';

export type HireHub = {
  /** World XZ of the village well (wander leash home). */
  center: { x: number; z: number };
};

const LANDMARK_ASSET: Record<HubLandmarkKind, string> = {
  market: 'shipped-market',
  lumbermill: 'shipped-lumbermill',
};

const LANDMARK_URL: Record<HubLandmarkKind, string> = {
  market: '/models/environment/market.glb',
  lumbermill: '/models/environment/lumbermill.glb',
};

const FENCE_URL: Record<HubFenceKind, string> = {
  planks: '/models/nature/fence_planks.glb',
  simple: '/models/nature/fence_simple.glb',
  simpleLow: '/models/nature/fence_simpleLow.glb',
};

const FENCE_ASSET: Record<HubFenceKind, string> = {
  planks: 'shipped-fence-planks',
  simple: 'shipped-fence-simple',
  simpleLow: 'shipped-fence-simple',
};

const PROP_URL: Record<HubPropKind, string> = {
  stall: '/models/props/Stall_Empty.gltf',
  stallCart: '/models/props/Stall_Cart_Empty.gltf',
  bucket: '/models/props/Bucket_Wooden_1.gltf',
  farmCrateApple: '/models/props/FarmCrate_Apple.gltf',
  farmCrateEmpty: '/models/props/FarmCrate_Empty.gltf',
  bench: '/models/props/Bench.gltf',
  barrelApples: '/models/props/Barrel_Apples.gltf',
  wagon: '/models/props/Prop_Wagon.gltf',
  anvil: '/models/props/Anvil.gltf',
};

const PROP_ASSET: Record<HubPropKind, string> = {
  stall: 'shipped-stall-empty',
  stallCart: 'shipped-stall-cart-empty',
  bucket: 'shipped-bucket-wooden',
  farmCrateApple: 'shipped-farm-crate-apple',
  farmCrateEmpty: 'shipped-farm-crate-empty',
  bench: 'shipped-bench',
  barrelApples: 'shipped-barrel-apples',
  wagon: 'shipped-prop-wagon',
  anvil: 'shipped-anvil',
};

const CROP_URL: Record<HubCropKind, string> = {
  wheat: '/models/nature/crops_wheatStageB.glb',
  wheatA: '/models/nature/crops_wheatStageA.glb',
  dirtRow: '/models/nature/crops_dirtRow.glb',
  carrot: '/models/nature/crop_carrot.glb',
  pumpkin: '/models/nature/crop_pumpkin.glb',
  turnip: '/models/nature/crop_turnip.glb',
  melon: '/models/nature/crop_melon.glb',
  corn: '/models/nature/crops_cornStageC.glb',
  leafs: '/models/nature/crops_leafsStageB.glb',
};

const CROP_ASSET: Record<HubCropKind, string> = {
  wheat: 'shipped-crops-wheat-b',
  wheatA: 'shipped-crops-wheat-a',
  dirtRow: 'shipped-crops-dirt-row',
  carrot: 'shipped-crop-carrot',
  pumpkin: 'shipped-crop-pumpkin',
  turnip: 'shipped-crop-turnip',
  melon: 'shipped-crop-melon',
  corn: 'shipped-crops-corn-c',
  leafs: 'shipped-crops-leafs-b',
};

/**
 * South hub khutir: well + izbas + market/lumbermill + crofts + yard clutter.
 * Activity stand poses live in hub.activities (clear of these solids).
 */
export async function createHireHub(
  physics: PhysicsWorld,
  scene: THREE.Scene,
): Promise<HireHub> {
  const root = new THREE.Group();
  root.name = 'hireHub';

  const hub = CONFIG.hub;
  const terrain = { sampleHeight };
  const houseH = targetHeightFor('shipped-house', CONFIG.world);
  const farmH = targetHeightFor('shipped-farm-plot', CONFIG.world);

  const uniqueUrls = new Set<string>([
    '/models/environment/house.glb',
    '/models/environment/well.glb',
    '/models/environment/farm_plot.glb',
    ...Object.values(LANDMARK_URL),
    ...hub.fences.map((f) => FENCE_URL[f.kind]),
    ...hub.props.map((p) => PROP_URL[p.kind]),
    ...hub.crops.map((c) => CROP_URL[c.kind]),
  ]);

  const loaded = new Map<string, THREE.Object3D>();
  await Promise.all(
    [...uniqueUrls].map(async (url) => {
      const gltf = await loadGltf(url);
      loaded.set(url, gltf.scene);
    }),
  );

  const clone = (url: string): THREE.Object3D => {
    const src = loaded.get(url);
    if (!src) throw new Error(`hireHub missing template ${url}`);
    return src.clone(true);
  };

  mountSolid(physics, clone('/models/environment/well.glb'), root, {
    x: hub.well.x,
    z: hub.well.z,
    rotY: 0.6,
    targetHeight: 2.0,
    sampler: terrain,
    membership: Layers.PROP,
  });

  for (const h of hub.houses) {
    mountSolid(physics, clone('/models/environment/house.glb'), root, {
      x: h.x,
      z: h.z,
      rotY: h.rotY,
      targetHeight: houseH * 0.95,
      sampler: terrain,
      membership: Layers.PROP,
    });
  }

  for (const lm of hub.landmarks) {
    mountSolid(physics, clone(LANDMARK_URL[lm.kind]), root, {
      x: lm.x,
      z: lm.z,
      rotY: lm.rotY,
      targetHeight: targetHeightFor(LANDMARK_ASSET[lm.kind], CONFIG.world),
      sampler: terrain,
      membership: Layers.PROP,
    });
  }

  for (const plot of hub.farmPlots) {
    mountSolid(physics, clone('/models/environment/farm_plot.glb'), root, {
      x: plot.x,
      z: plot.z,
      rotY: plot.rotY,
      targetHeight: farmH,
      sampler: terrain,
      membership: Layers.PROP,
    });
  }

  for (const f of hub.fences) {
    const assetId = FENCE_ASSET[f.kind];
    const baseH = targetHeightFor(assetId, CONFIG.world);
    const targetHeight = f.kind === 'simpleLow' ? baseH * 0.75 : baseH;
    mountSolid(physics, clone(FENCE_URL[f.kind]), root, {
      x: f.x,
      z: f.z,
      rotY: f.rotY,
      targetHeight,
      sampler: terrain,
      membership: Layers.PROP,
      mode: 'conform',
    });
  }

  // Single source: hub.props (bench / anvil / wagon + clutter). Stands are separate.
  const yardProps: readonly HubPropPlacement[] = hub.props;
  for (const p of yardProps) {
    const propKind: HubPropKind = p.kind;
    mountSolid(physics, clone(PROP_URL[propKind]), root, {
      x: p.x,
      z: p.z,
      rotY: p.rotY,
      targetHeight: p.height ?? targetHeightFor(PROP_ASSET[propKind], CONFIG.world),
      sampler: terrain,
      membership: Layers.PROP,
      mode: propKind === 'wagon' ? 'conform' : 'upright',
    });
  }

  const yardCrops: readonly HubCropPlacement[] = hub.crops;
  for (const c of yardCrops) {
    const cropKind: HubCropKind = c.kind;
    const mesh = clone(CROP_URL[cropKind]);
    tintWarmAmber(mesh);
    placeOnGround(mesh, root, {
      x: c.x,
      z: c.z,
      rotY: c.rotY,
      targetHeight: c.height ?? targetHeightFor(CROP_ASSET[cropKind], CONFIG.world),
    });
    seatOnHeightfield(mesh, terrain, 'upright');
  }

  scene.add(root);

  return {
    center: { x: hub.well.x, z: hub.well.z },
  };
}
