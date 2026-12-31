// Breakable shatter props (intact model, chunk set, debris), shared by the lab and the strip.
import * as THREE from 'three';
import {
  CONFIG,
  OBJECT_FAMILIES,
  OBJECT_LIBRARY,
  SCALE_TABLE,
  type WorldHeightKey,
} from '@peak/game-config';
import { shatterSpecOf } from '../objects/resolve';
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
import { createShatterProp, loadShatterAssets } from './shatterProp';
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
  /** Object id that owns this prop (ADR-007): tags the intact root so its body reads `owner › part`. */
  owner?: string;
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

/**
 * Shatter specs are views of the object library (`OBJECT_FAMILIES.shatter`): one definition per kind,
 * shared by the lab, the strip and the castle keg. `keg` is the barrel with its blast callback, wired by the caller.
 */
export const BARREL_SPEC: ShatterPropSpec = shatterSpecOf(OBJECT_LIBRARY.barrel);

export const SHATTER_PROP_SPECS = Object.fromEntries(
  Object.entries(OBJECT_FAMILIES.shatter)
    .filter(([, d]) => d.breakage?.mode === 'shatter' && d.breakage.onBreak !== 'keg')
    .map(([kind, d]) => [kind, shatterSpecOf(d)]),
) as Record<LabShatterPropKind, ShatterPropSpec>;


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
  if (spec.owner) intact.userData.objectId = spec.owner;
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
