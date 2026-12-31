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
import {
  loadGltf,
  temperPlasterMaterials,
  tintWarmAmber,
} from '../assets/loadGltf';
import { tintPropClone } from '../assets/propTint';
import type { PhysicsWorld } from '../physics/world';
import type { DebrisPool } from '../world/debrisPool';
import { addBreakableHouse, addSeatProp } from '../world/stripBreakables';
import {
  createDestructibleProp,
  isDestructibleEntry,
  type DestructibleBreakBudget,
  type DestructibleProp,
} from '../world/destructibles';
import { sampleHeight } from '../world/landform';
import {
  mountSolid,
  placeOnGround,
  seatOnHeightfield,
  solidify,
} from '../world/seatSolid';
import type { SoftFoliageSystem } from '../world/softFoliage';

export type HireHub = {
  /** World XZ of the village well (wander leash home). */
  center: { x: number; z: number };
  destructibles: DestructibleProp[];
};

/** Wood hub props that smash; wagon/anvil stay solid. */
const HUB_WOOD_COLLIDER: Partial<Record<HubPropKind, string>> = {
  stall: 'prop-hub-stall',
  stallCart: 'prop-hub-stall',
  bucket: 'prop-hub-crate',
  farmCrateApple: 'prop-hub-crate',
  farmCrateEmpty: 'prop-hub-crate',
  bench: 'prop-hub-bench',
  barrelApples: 'prop-hub-crate',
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
  chair: '/models/props/Chair_1.gltf',
  stool: '/models/props/Stool.gltf',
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
  chair: 'shipped-chair-1',
  stool: 'shipped-stool',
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
 * Wood fences/stalls/crates smash; crops register as soft foliage candy.
 */
export async function createHireHub(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  debris: DebrisPool,
  breakBudget: DestructibleBreakBudget,
  softFoliage: SoftFoliageSystem,
): Promise<HireHub> {
  const root = new THREE.Group();
  root.name = 'hireHub';
  const destructibles: DestructibleProp[] = [];

  const hub = CONFIG.hub;
  const terrain = { sampleHeight };
  const farmH = targetHeightFor('shipped-farm-plot', CONFIG.world);

  const uniqueUrls = new Set<string>([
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
      // KayKit White plaster clips under sun+IBL — cream + roughen once on template.
      if (
        url.includes('/house.') ||
        url.includes('/well.') ||
        url.includes('/market.') ||
        url.includes('/lumbermill.') ||
        url.includes('/watchtower.')
      ) {
        temperPlasterMaterials(gltf.scene);
      }
      loaded.set(url, gltf.scene);
    }),
  );

  let propSlot = 0;
  const clone = (url: string): THREE.Object3D => {
    const src = loaded.get(url);
    if (!src) throw new Error(`hireHub missing template ${url}`);
    const inst = src.clone(true);
    tintPropClone(inst, propSlot++);
    return inst;
  };

  mountSolid(physics, clone('/models/environment/well.glb'), root, {
    x: hub.well.x,
    z: hub.well.z,
    rotY: 0.6,
    targetHeight: 2.0,
    sampler: terrain,
    membership: Layers.PROP,
  });

  await Promise.all(
    hub.houses.map((h) => addBreakableHouse(physics, root, debris, () => breakBudget.tryConsumeBreak(), terrain, h)),
  );

  for (const lm of hub.landmarks) {
    // Per-mesh structure cuboids (hay/cargo kept; Beige apron dropped).
    mountSolid(physics, clone(LANDMARK_URL[lm.kind]), root, {
      x: lm.x,
      z: lm.z,
      rotY: lm.rotY,
      targetHeight: targetHeightFor(LANDMARK_ASSET[lm.kind], CONFIG.world),
      sampler: terrain,
      membership: Layers.PROP,
      colliderBounds: 'workshop',
    });
  }

  for (const plot of hub.farmPlots) {
    // Raised bed structure stays solid; footprint keeps walk-near freer.
    mountSolid(physics, clone('/models/environment/farm_plot.glb'), root, {
      x: plot.x,
      z: plot.z,
      rotY: plot.rotY,
      targetHeight: farmH,
      sampler: terrain,
      membership: Layers.PROP,
      colliderBounds: 'footprint',
    });
  }

  for (const f of hub.fences) {
    const assetId = FENCE_ASSET[f.kind];
    const baseH = targetHeightFor(assetId, CONFIG.world);
    const targetHeight =
      (f.kind as 'planks' | 'simple' | 'simpleLow') === 'simpleLow'
        ? baseH * 0.75
        : baseH;
    const mesh = clone(FENCE_URL[f.kind]);
    placeOnGround(mesh, root, {
      x: f.x,
      z: f.z,
      rotY: f.rotY,
      targetHeight,
    });
    const scale = targetHeight / CONFIG.world.vergeFenceHeight;
    // upright + visible: Kenney segments are short; conform/rail left some with no readable box.
    if (isDestructibleEntry('prop-hub-fence')) {
      destructibles.push(
        createDestructibleProp(
          physics,
          debris,
          breakBudget,
          'prop-hub-fence',
          mesh,
          scale,
          terrain,
          { mode: 'upright', colliderBounds: 'visible' },
        ),
      );
    } else {
      solidify(physics, mesh, terrain, Layers.PROP, {
        mode: 'upright',
        colliderBounds: 'visible',
      });
    }
  }

  // Single source: hub.props (bench / anvil / wagon + clutter). Stands are separate.
  const yardProps: readonly HubPropPlacement[] = hub.props;
  for (const p of yardProps) {
    const propKind: HubPropKind = p.kind;
    const targetHeight =
      p.height ?? targetHeightFor(PROP_ASSET[propKind], CONFIG.world);
    if (propKind === 'chair' || propKind === 'stool') {
      // Lab seat props: shatter like the lab's, and the hero can sit on them (stripBreakables.ts).
      await addSeatProp(physics, root, debris, propKind, p);
      continue;
    }
    const woodId = HUB_WOOD_COLLIDER[propKind];
    if (woodId && isDestructibleEntry(woodId)) {
      const mesh = clone(PROP_URL[propKind]);
      placeOnGround(mesh, root, {
        x: p.x,
        z: p.z,
        rotY: p.rotY,
        targetHeight,
      });
      const footprint =
        propKind === 'stall' || propKind === 'stallCart' ? 'footprint' : undefined;
      destructibles.push(
        createDestructibleProp(
          physics,
          debris,
          breakBudget,
          woodId,
          mesh,
          1,
          terrain,
          {
            mode: 'upright',
            colliderBounds: footprint,
          },
        ),
      );
      continue;
    }
    mountSolid(physics, clone(PROP_URL[propKind]), root, {
      x: p.x,
      z: p.z,
      rotY: p.rotY,
      targetHeight,
      sampler: terrain,
      membership: Layers.PROP,
      mode: propKind === 'wagon' ? 'conform' : 'upright',
      colliderBounds: propKind === 'wagon' ? 'shell' : undefined,
    });
  }

  const yardCrops: readonly HubCropPlacement[] = hub.crops;
  for (const c of yardCrops) {
    const cropKind: HubCropKind = c.kind;
    // dirtRow stays dress-only (not soft-cut candy).
    if (cropKind === 'dirtRow') {
      const mesh = clone(CROP_URL[cropKind]);
      tintWarmAmber(mesh);
      placeOnGround(mesh, root, {
        x: c.x,
        z: c.z,
        rotY: c.rotY,
        targetHeight: c.height ?? targetHeightFor(CROP_ASSET[cropKind], CONFIG.world),
      });
      seatOnHeightfield(mesh, terrain, 'upright');
      continue;
    }
    const mesh = clone(CROP_URL[cropKind]);
    tintWarmAmber(mesh);
    placeOnGround(mesh, root, {
      x: c.x,
      z: c.z,
      rotY: c.rotY,
      targetHeight: c.height ?? targetHeightFor(CROP_ASSET[cropKind], CONFIG.world),
    });
    // Full crop AABB blocks walk-through; soft foliage still parts on saber/dash.
    solidify(physics, mesh, terrain, Layers.PROP, {
      colliderBounds: 'visible',
    });
    softFoliage.register(mesh);
  }

  scene.add(root);

  return {
    center: { x: hub.well.x, z: hub.well.z },
    destructibles,
  };
}
