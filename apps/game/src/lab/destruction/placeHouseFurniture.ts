import * as THREE from 'three';
import { COMBAT_TUNING, CONFIG, targetHeightFor } from '@peak/game-config';
import {
  cloneGltfScene,
  enableShadows,
  loadGltf,
  placeProp,
} from '../../assets/loadGltf';
import {
  NO_HIT,
  type Damageable,
  type HitResult,
  type MeleeHit,
  type SmashBounds,
} from '../../combat/melee';
import { shareTintedMaterial } from '../../units/weapon';
import { groups, Layers } from '../../physics/layers';
import type { PhysicsWorld } from '../../physics/world';
import type { DebrisPool } from '../../world/debrisPool';
import { worldVisibleBounds } from '../../world/seatBounds';
import { addSeatedCollider, solidify } from '../../world/seatSolid';
import { removePropBody, type TrackedCollider } from '../../world/staticColliders';
import { breakableId, pieceBreakableId } from '@peak/sim';
import type { LabPoint } from '../config';
import type { SeatKind } from '../../seats/seats';
import type { HeightSampler } from '../../world/types';
import { sampleHeight } from '../../world/landform';
const _box = new THREE.Box3();
const _size = new THREE.Vector3();

/** A solid piece of house furniture that breaks into wood planks. */
export type HouseFurnitureBreak = Damageable & {
  reset: () => void;
  readonly root: THREE.Object3D;
  /** Break id in the shared book: `house:0/furn:bed`. */
  readonly breakId: string;
  /** Set for a chair or stool the hero can sit on. */
  readonly seat: SeatKind | null;
};

/** Furniture ids (by scale-table id) the hero can sit on. */
const SEAT_BY_SCALE: Record<string, SeatKind> = { 'shipped-chair-1': 'chair', 'shipped-stool': 'stool' };

export type HouseFurnitureItem = {
  id: string;
  /** Key in `scale-table.json` `assets`; sets the real-world height. */
  scaleId: string;
  asset: string;
  /** Centre in house space (m); the house origin is added at placement. */
  x: number;
  z: number;
  /** Radians about Y. */
  yaw: number;
  /** Solid furniture blocks the hero; decor does not. */
  solid: boolean;
  /** Feet height (m); 0 when omitted. */
  y?: number;
};

type HouseFurnitureLayout = { id: string; items: readonly HouseFurnitureItem[] };

const LAYOUT_URL = '/data/destruction/house.furniture.json';
let layoutP: Promise<HouseFurnitureLayout> | null = null;

/** One fetch per page load, shared by every house. */
function loadLayout(): Promise<HouseFurnitureLayout> {
  layoutP ??= fetch(LAYOUT_URL).then(async (r) => {
    if (!r.ok) throw new Error(`${LAYOUT_URL} ${r.status}`);
    return (await r.json()) as HouseFurnitureLayout;
  });
  return layoutP;
}

/** Solid breakable piece: a killing blow removes its collider and throws planks. */
function makeBreakable(
  physics: PhysicsWorld,
  root: THREE.Object3D,
  debris: DebrisPool,
  seat: SeatKind | null,
  breakId: string,
  sampler: HeightSampler,
): HouseFurnitureBreak {
  const tune = CONFIG.destructionPilot.furniture;
  const maxHp = tune.hp;
  let hp = maxHp;
  let alive = true;
  let tracked: TrackedCollider | null = solidify(physics, root, sampler, Layers.PROP);

  // Static piece: bounds and centre are taken once at placement.
  worldVisibleBounds(root, _box);
  _box.getSize(_size);
  const centre = new THREE.Vector3();
  _box.getCenter(centre);
  const smash: SmashBounds = {
    minX: _box.min.x,
    maxX: _box.max.x,
    minY: _box.min.y,
    maxY: _box.max.y,
    minZ: _box.min.z,
    maxZ: _box.max.z,
  };
  const halfExtents = new THREE.Vector3(_size.x, _size.y, _size.z).multiplyScalar(0.5);

  const flashMaterials = shareTintedMaterial(root, 0.1);

  // Explosion slide: the visual, bounds and collider move together. Home is the placed spot.
  const home = root.position.clone();
  let offX = 0;
  let offZ = 0;
  const worldPos = new THREE.Vector3();
  const from = new THREE.Vector3();
  const to = new THREE.Vector3();

  /** Slide in world XZ. No slide into another prop or the player. */
  const slideBy = (dx: number, dz: number): void => {
    if (!tracked) return;
    const c = tracked.collider.translation();
    const blocked = physics.world.intersectionWithShape(
      { x: c.x + dx, y: c.y, z: c.z + dz },
      tracked.collider.rotation(),
      tracked.collider.shape,
      undefined,
      groups(Layers.PROP, Layers.PROP | Layers.PLAYER),
      tracked.collider,
    );
    if (blocked) return;
    const parent = root.parent;
    parent?.updateWorldMatrix(true, false);
    root.getWorldPosition(worldPos);
    from.copy(worldPos);
    to.set(worldPos.x + dx, worldPos.y, worldPos.z + dz);
    if (parent) {
      parent.worldToLocal(from);
      parent.worldToLocal(to);
    }
    root.position.add(to.sub(from));
    root.updateWorldMatrix(true, false);
    offX += dx;
    offZ += dz;
    centre.x += dx;
    centre.z += dz;
    smash.minX += dx;
    smash.maxX += dx;
    smash.minZ += dz;
    smash.maxZ += dz;
    removePropBody(physics, tracked.body);
    tracked = addSeatedCollider(physics, root, Layers.PROP);
  };

  return {
    team: 'neutral',
    root,
    breakId,
    seat,
    get alive() {
      return alive;
    },
    flashMaterials:
      flashMaterials.length > 0
        ? flashMaterials
        : [new THREE.MeshStandardMaterial({ color: 0x8b6914 })],
    position: () => centre,
    smashBounds: () => (alive ? smash : null),
    // Explosion push: slides a fraction of the max, scaled by the blast impulse. No damage.
    shove(dirX: number, dirZ: number, impulse: number) {
      if (!alive) return;
      const d = tune.shoveSlideM * Math.min(1, impulse / COMBAT_TUNING.revenge.burstImpulse);
      if (d >= 0.01) slideBy(dirX * d, dirZ * d);
    },
    takeHit(hit: MeleeHit): HitResult {
      if (hit.damage <= 0 || !alive) return NO_HIT;
      hp = Math.max(0, hp - hit.damage);
      if (hp > 0) return { hit: true, killed: false };
      alive = false;
      if (tracked) {
        removePropBody(physics, tracked.body);
        tracked = null;
      }
      root.visible = false;
      debris.spawnBurst(
        centre.x,
        centre.y,
        centre.z,
        hit.dirX,
        hit.dirZ,
        hit.impulse,
        halfExtents,
        tune.planks,
      );
      return { hit: true, killed: true, propBreak: true };
    },
    reset() {
      hp = maxHp;
      alive = true;
      root.visible = true;
      if (offX !== 0 || offZ !== 0) {
        root.position.copy(home);
        root.updateWorldMatrix(true, false);
        centre.x -= offX;
        centre.z -= offZ;
        smash.minX -= offX;
        smash.maxX -= offX;
        smash.minZ -= offZ;
        smash.maxZ -= offZ;
        offX = 0;
        offZ = 0;
        if (tracked) {
          removePropBody(physics, tracked.body);
          tracked = null;
        }
      }
      if (!tracked) tracked = addSeatedCollider(physics, root, Layers.PROP);
    },
  };
}

/**
 * Furniture for one house. Authored in `house.furniture.json`; checked by `check-house-layout`.
 * Solid pieces come back as breakables; decor stays as plain meshes.
 */
export async function placeHouseFurniture(
  physics: PhysicsWorld,
  parent: THREE.Object3D,
  origin: LabPoint,
  debris: DebrisPool,
  houseIndex: number,
  sampler: HeightSampler,
): Promise<HouseFurnitureBreak[]> {
  const layout = await loadLayout();

  const placed = await Promise.all(
    layout.items.map(async (item): Promise<HouseFurnitureBreak | null> => {
      const gltf = await loadGltf(item.asset);
      const root = cloneGltfScene(gltf.scene);
      enableShadows(root);
      // Rotate before placeProp: it re-centres the bounds after the turn.
      root.rotation.y = item.yaw;
      placeProp(root, {
        targetHeight: targetHeightFor(item.scaleId, CONFIG.world),
        feetY: sampleHeight(origin.x + item.x, origin.z + item.z) + (item.y ?? 0),
      });
      root.position.x += origin.x + item.x;
      root.position.z += origin.z + item.z;
      parent.add(root);
      const breakId = pieceBreakableId(breakableId('house', houseIndex), `furn:${item.id}`);
      return item.solid ? makeBreakable(physics, root, debris, SEAT_BY_SCALE[item.scaleId] ?? null, breakId, sampler) : null;
    }),
  );
  return placed.filter((b): b is HouseFurnitureBreak => b !== null);
}
