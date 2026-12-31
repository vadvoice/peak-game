// Breakable shatter props (intact model, chunk set, debris), shared by the lab and the strip.
import * as THREE from 'three';
import {
  CONFIG,
  SCALE_TABLE,
  type WorldHeightKey,
} from '@peak/game-config';
import { cloneGltfScene, enableShadows, loadGltf, placeProp } from '../assets/loadGltf';
import { PropRock } from '../feel/propRock';
import { groups, Layers } from '../physics/layers';
import type { PhysicsWorld } from '../physics/world';
import type { BreakProfile } from './destructibles';
import { collectFlashMaterials, createHitPresentation, type HitPresentation } from './hitPresentation';
import type { DebrisPool } from './debrisPool';
import { addSeatedCollider, solidify } from './seatSolid';
import { supportContact, worldVisibleBounds } from './seatBounds';
import { removePropBody, type TrackedCollider } from './staticColliders';
import { createShatterProp, loadShatterAssets, BARREL_CHUNKS_JSON } from './shatterProp';
import { NO_HIT, type Damageable, type HitResult, type MeleeHit, type SmashBounds } from '../combat/melee';
import type { LabPoint, LabShatterPropKind } from '../lab/config';
import type { HeightSampler } from './types';

const FLAT = { sampleHeight: () => 0 };
const _smashBox = new THREE.Box3();

export type ShatterBarrel = Damageable & {
  readonly root: THREE.Object3D;
  readonly maxHp: number;
  readonly breakProfile: BreakProfile;
  update: (dt: number) => void;
  reset: () => void;
  /** Late joiner: the finished state with no burst, chunks or fall. */
  settleBroken: (dirX: number, dirZ: number) => void;
};


/** One destructible shatter prop: intact model, chunk set, scale-table collider and height target. */
export type ShatterPropSpec = {
  intactUrl: string;
  chunksJsonUrl: string;
  /** Scale-table collider id; its `hp` is the break HP. */
  colliderId: string;
  /** `CONFIG.world` height the intact model is scaled to. */
  targetKey: WorldHeightKey;
  /** Explicit height in metres; overrides `targetKey` (tall town props keep their decor height). */
  height?: number;
  /** Makes it an explosive keg (painted red). */
  onBreak?: (x: number, z: number) => void;
};

export const BARREL_SPEC: ShatterPropSpec = {
  intactUrl: '/models/props/Barrel.gltf',
  chunksJsonUrl: BARREL_CHUNKS_JSON,
  colliderId: 'prop-destruction-barrel',
  targetKey: 'propHeight',
};

export const SHATTER_PROP_SPECS: Record<LabShatterPropKind, ShatterPropSpec> = {
  crate: {
    intactUrl: '/models/props/Crate_Wooden.gltf',
    chunksJsonUrl: '/data/destruction/crate.chunks.json',
    colliderId: 'prop-destruction-crate',
    targetKey: 'propHeight',
  },
  barrelApples: {
    intactUrl: '/models/props/Barrel_Apples.gltf',
    chunksJsonUrl: '/data/destruction/barrel_apples.chunks.json',
    colliderId: 'prop-destruction-barrel-apples',
    targetKey: 'propHeight',
  },
  stool: {
    intactUrl: '/models/props/Stool.gltf',
    chunksJsonUrl: '/data/destruction/stool.chunks.json',
    colliderId: 'prop-destruction-stool',
    targetKey: 'stoolHeight',
  },
  chair: {
    intactUrl: '/models/props/Chair_1.gltf',
    chunksJsonUrl: '/data/destruction/chair.chunks.json',
    colliderId: 'prop-destruction-chair',
    targetKey: 'chairHeight',
  },
  table: {
    intactUrl: '/models/props/Table_Large.gltf',
    chunksJsonUrl: '/data/destruction/table.chunks.json',
    colliderId: 'prop-destruction-table',
    targetKey: 'tableHeight',
  },
  stall: {
    intactUrl: '/models/props/Stall_Empty.gltf',
    chunksJsonUrl: '/data/destruction/stall.chunks.json',
    colliderId: 'prop-destruction-stall',
    targetKey: 'propHeight',
    height: 2.4,
  },
  farmCrateApple: {
    intactUrl: '/models/props/FarmCrate_Apple.gltf',
    chunksJsonUrl: '/data/destruction/farm_crate_apple.chunks.json',
    colliderId: 'prop-destruction-farm-crate-apple',
    targetKey: 'propHeight',
    // Low and wide: the hub's apple crate height, not the 1 m wooden crate.
    height: 0.55,
  },
  stallCart: {
    intactUrl: '/models/props/Stall_Cart_Empty.gltf',
    chunksJsonUrl: '/data/destruction/stall_cart.chunks.json',
    colliderId: 'prop-destruction-stall-cart',
    targetKey: 'propHeight',
    height: 1.5,
  },
  wagon: {
    intactUrl: '/models/props/Prop_Wagon.gltf',
    chunksJsonUrl: '/data/destruction/wagon.chunks.json',
    colliderId: 'prop-destruction-wagon',
    targetKey: 'propHeight',
    height: 1.5,
  },
  bench: {
    intactUrl: '/models/props/Bench.gltf',
    chunksJsonUrl: '/data/destruction/bench.chunks.json',
    colliderId: 'prop-destruction-bench',
    targetKey: 'propHeight',
    // Town bench height (the decor bench), not the 1 m crate height.
    height: 0.6,
  },
  bucket: {
    intactUrl: '/models/props/Bucket_Wooden_1.gltf',
    chunksJsonUrl: '/data/destruction/bucket.chunks.json',
    colliderId: 'prop-destruction-bucket',
    targetKey: 'propHeight',
    height: 0.45,
  },
  crateABig: {
    intactUrl: '/models/props/crate_A_big.gltf',
    chunksJsonUrl: '/data/destruction/crate_a_big.chunks.json',
    colliderId: 'prop-destruction-crate-a-big',
    targetKey: 'propHeight',
  },
  crateASmall: {
    intactUrl: '/models/props/crate_A_small.gltf',
    chunksJsonUrl: '/data/destruction/crate_a_small.chunks.json',
    colliderId: 'prop-destruction-crate-a-small',
    targetKey: 'propHeight',
  },
  crateBBig: {
    intactUrl: '/models/props/crate_B_big.gltf',
    chunksJsonUrl: '/data/destruction/crate_b_big.chunks.json',
    colliderId: 'prop-destruction-crate-b-big',
    targetKey: 'propHeight',
  },
  crateBSmall: {
    intactUrl: '/models/props/crate_B_small.gltf',
    chunksJsonUrl: '/data/destruction/crate_b_small.chunks.json',
    colliderId: 'prop-destruction-crate-b-small',
    targetKey: 'propHeight',
  },
  crateLongA: {
    intactUrl: '/models/props/crate_long_A.gltf',
    chunksJsonUrl: '/data/destruction/crate_long_a.chunks.json',
    colliderId: 'prop-destruction-crate-long-a',
    targetKey: 'propHeight',
  },
  crateOpen: {
    intactUrl: '/models/props/crate_open.gltf',
    chunksJsonUrl: '/data/destruction/crate_open.chunks.json',
    colliderId: 'prop-destruction-crate-open',
    targetKey: 'propHeight',
  },
  sack: {
    intactUrl: '/models/props/sack.gltf',
    chunksJsonUrl: '/data/destruction/sack.chunks.json',
    colliderId: 'prop-destruction-sack',
    targetKey: 'propHeight',
  },
  pallet: {
    intactUrl: '/models/props/pallet.gltf',
    chunksJsonUrl: '/data/destruction/pallet.chunks.json',
    colliderId: 'prop-destruction-pallet',
    targetKey: 'propHeight',
  },
  wheelbarrow: {
    intactUrl: '/models/props/wheelbarrow.gltf',
    chunksJsonUrl: '/data/destruction/wheelbarrow.chunks.json',
    colliderId: 'prop-destruction-wheelbarrow',
    targetKey: 'propHeight',
  },
  weaponRack: {
    intactUrl: '/models/props/weaponrack.gltf',
    chunksJsonUrl: '/data/destruction/weaponrack.chunks.json',
    colliderId: 'prop-destruction-weaponrack',
    targetKey: 'propHeight',
  },
  ladder: {
    intactUrl: '/models/props/ladder.gltf',
    chunksJsonUrl: '/data/destruction/ladder.chunks.json',
    colliderId: 'prop-destruction-ladder',
    targetKey: 'propHeight',
  },
  bucketEmpty: {
    intactUrl: '/models/props/bucket_empty.gltf',
    chunksJsonUrl: '/data/destruction/bucket_empty.chunks.json',
    colliderId: 'prop-destruction-bucket-empty',
    targetKey: 'propHeight',
  },
  bucketWater: {
    intactUrl: '/models/props/bucket_water.gltf',
    chunksJsonUrl: '/data/destruction/bucket_water.chunks.json',
    colliderId: 'prop-destruction-bucket-water',
    targetKey: 'propHeight',
  },
  bucketArrows: {
    intactUrl: '/models/props/bucket_arrows.gltf',
    chunksJsonUrl: '/data/destruction/bucket_arrows.chunks.json',
    colliderId: 'prop-destruction-bucket-arrows',
    targetKey: 'propHeight',
  },
  tent: {
    intactUrl: '/models/props/tent.gltf',
    chunksJsonUrl: '/data/destruction/tent.chunks.json',
    colliderId: 'prop-destruction-tent',
    targetKey: 'propHeight',
  },
  // Batch A and B. Long crates take propHeight like crate_long_A; the piles and logs take explicit heights (see notes in scale-table.json).
  barrel: BARREL_SPEC,
  crateLongB: {
    intactUrl: '/models/props/crate_long_B.gltf',
    chunksJsonUrl: '/data/destruction/crate_long_b.chunks.json',
    colliderId: 'prop-destruction-crate-long-b',
    targetKey: 'propHeight',
  },
  crateLongC: {
    intactUrl: '/models/props/crate_long_C.gltf',
    chunksJsonUrl: '/data/destruction/crate_long_c.chunks.json',
    colliderId: 'prop-destruction-crate-long-c',
    targetKey: 'propHeight',
  },
  crateLongEmpty: {
    intactUrl: '/models/props/crate_long_empty.gltf',
    chunksJsonUrl: '/data/destruction/crate_long_empty.chunks.json',
    colliderId: 'prop-destruction-crate-long-empty',
    targetKey: 'propHeight',
  },
  // Native Y 0.0626 m; 0.443 m is the scale the shipped campfire ring uses (shipped-campfire-logs).
  campfireLogs: {
    intactUrl: '/models/nature/campfire_logs.glb',
    chunksJsonUrl: '/data/destruction/campfire_logs.chunks.json',
    colliderId: 'prop-destruction-campfire-logs',
    targetKey: 'propHeight',
    height: 0.443,
  },
  resourceLumber: {
    intactUrl: '/models/props/resource_lumber.gltf',
    chunksJsonUrl: '/data/destruction/resource_lumber.chunks.json',
    colliderId: 'prop-destruction-resource-lumber',
    targetKey: 'propHeight',
    height: 0.5,
  },
  resourceStone: {
    intactUrl: '/models/props/resource_stone.gltf',
    chunksJsonUrl: '/data/destruction/resource_stone.chunks.json',
    colliderId: 'prop-destruction-resource-stone',
    targetKey: 'propHeight',
    height: 0.6,
  },
};


export async function placeShatterProp(
  physics: PhysicsWorld,
  parent: THREE.Object3D,
  debris: DebrisPool,
  at: LabPoint & { rotY?: number },
  spec: ShatterPropSpec,
  sampler: HeightSampler = FLAT,
): Promise<ShatterBarrel> {
  const { onBreak } = spec;
  const entry = SCALE_TABLE.colliders[spec.colliderId];
  if (!entry?.destructible || !(entry.hp! > 0)) {
    throw new Error(`${spec.colliderId} missing or not destructible`);
  }

  const [intactGltf, assets] = await Promise.all([
    loadGltf(spec.intactUrl),
    loadShatterAssets(spec.chunksJsonUrl),
  ]);

  const intact = cloneGltfScene(intactGltf.scene);
  enableShadows(intact);
  placeProp(intact, {
    targetHeight: spec.height ?? CONFIG.world[spec.targetKey],
  });
  // placeProp centres the box on the origin, so turning here keeps the model centred.
  intact.rotation.y = at.rotY ?? 0;
  intact.position.x += at.x;
  intact.position.z += at.z;
  parent.add(intact);

  let tracked: TrackedCollider | null = solidify(
    physics,
    intact,
    sampler,
    Layers.PROP,
  );

  const shatter = createShatterProp({
    debris,
    intact,
    chunkSet: assets.chunkSet,
    chunksRoot: assets.chunksRoot,
  });

  worldVisibleBounds(intact, _smashBox);
  const smash: SmashBounds = _smashBox.isEmpty()
    ? {
        minX: intact.position.x - 0.3,
        maxX: intact.position.x + 0.3,
        minY: 0,
        maxY: 1,
        minZ: intact.position.z - 0.3,
        maxZ: intact.position.z + 0.3,
      }
    : {
        minX: _smashBox.min.x,
        maxX: _smashBox.max.x,
        minY: _smashBox.min.y,
        maxY: _smashBox.max.y,
        minZ: _smashBox.min.z,
        maxZ: _smashBox.max.z,
      };
  const smashCenter = {
    x: (smash.minX + smash.maxX) * 0.5,
    y: (smash.minY + smash.maxY) * 0.5,
    z: (smash.minZ + smash.maxZ) * 0.5,
  };

  const tune = CONFIG.destructionPilot.rock;
  const rock = new PropRock(intact, tune.barrel, (supportContact(intact)?.span ?? 0) * 0.5);
  /** Total shove since the last reset. */
  let movedX = 0;
  let movedZ = 0;

  const moveBy = (dx: number, dz: number): void => {
    movedX += dx;
    movedZ += dz;
    rock.shift(dx, dz);
    smash.minX += dx;
    smash.maxX += dx;
    smash.minZ += dz;
    smash.maxZ += dz;
    smashCenter.x += dx;
    smashCenter.z += dz;
    if (!tracked) return;
    const t = tracked.body.translation();
    tracked.body.setTranslation({ x: t.x + dx, y: t.y, z: t.z + dz }, false);
  };

  /** Shove along the blow unless a prop or character already stands there. */
  const shove = (dirX: number, dirZ: number): void => {
    if (!tracked) return;
    const { collider } = tracked;
    const dx = dirX * tune.barrelSlideM;
    const dz = dirZ * tune.barrelSlideM;
    const c = collider.translation();
    const blocked = physics.world.intersectionWithShape(
      { x: c.x + dx, y: c.y, z: c.z + dz },
      collider.rotation(),
      collider.shape,
      undefined,
      groups(Layers.PROP, Layers.PROP | Layers.PLAYER),
      collider,
    );
    if (!blocked) moveBy(dx, dz);
  };

  const maxHp = entry.hp!;
  let hp = maxHp;
  let alive = true;
  const flashMaterials = collectFlashMaterials(intact);
  if (onBreak) for (const m of flashMaterials) m.color.set(0xd8301c);
  // Wobble stays off: PropRock already tips this root, and a second rotation writer would fight it.
  const hits: HitPresentation = createHitPresentation({ root: intact, flashMaterials, wobble: false });
  const breakProfile: BreakProfile = entry.breakProfile === 'soft' ? 'soft' : 'wood';

  const barrel: ShatterBarrel = {
    team: 'neutral',
    root: intact,
    maxHp,
    breakProfile,
    flashMaterials,
    get alive() {
      return alive;
    },
    position: () => smashCenter,
    smashBounds: () => (alive ? smash : null),
    // Explosion push: the same non-lethal reaction as a hit, no damage.
    shove(dirX: number, dirZ: number) {
      if (!alive) return;
      rock.kick(dirX, dirZ);
      shove(dirX, dirZ);
    },
    takeHit(hit: MeleeHit): HitResult {
      if (hit.damage <= 0 || !alive) return NO_HIT;
      hp = Math.max(0, hp - hit.damage);
      if (hp > 0) {
        rock.kick(hit.dirX, hit.dirZ);
        shove(hit.dirX, hit.dirZ);
        hits.hit({ dirX: hit.dirX, dirZ: hit.dirZ, hp, maxHp });
        return { hit: true, killed: false };
      }
      alive = false;
      hp = 0;
      if (tracked) {
        removePropBody(physics, tracked.body);
        tracked = null;
      }
      // Squash off first: the chunks take their size from the intact root's scale.
      hits.reset();
      shatter.shatter(hit.dirX, hit.dirZ, hit.impulse);
      onBreak?.(smashCenter.x, smashCenter.z);
      return { hit: true, killed: true, propBreak: true };
    },
    update(dt) {
      rock.update(dt);
      hits.update(dt);
    },
    settleBroken() {
      if (!alive) return;
      alive = false;
      hp = 0;
      if (tracked) {
        removePropBody(physics, tracked.body);
        tracked = null;
      }
      hits.reset();
      shatter.settle();
    },
    reset() {
      shatter.reset();
      hits.reset();
      moveBy(-movedX, -movedZ);
      rock.settle();
      hp = maxHp;
      alive = true;
      intact.visible = true;
      if (!tracked) {
        tracked = addSeatedCollider(physics, intact, Layers.PROP);
      }
    },
  };

  return barrel;
}
