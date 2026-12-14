import type RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { Layers, SCALE_TABLE, type LayerId } from '@peak/game-config';
import { groups } from '../physics/layers';
import type { PhysicsWorld } from '../physics/world';

export type TrackedCollider = {
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
};

const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _pos = new THREE.Vector3();

const STATIC_FILTER =
  Layers.PLAYER | Layers.DUMMY | Layers.PROP | Layers.ALLY;

function collisionGroups(membership: LayerId): number {
  return groups(membership, STATIC_FILTER);
}

function createFixedCuboid(
  physics: PhysicsWorld,
  size: THREE.Vector3,
  position: THREE.Vector3,
  rotationY: number,
  membership: LayerId,
  rotationX = 0,
): TrackedCollider {
  _euler.set(rotationX, rotationY, 0);
  _quat.setFromEuler(_euler);

  const { rapier: RAPIER, world } = physics;
  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.fixed()
      .setTranslation(position.x, position.y, position.z)
      .setRotation({ x: _quat.x, y: _quat.y, z: _quat.z, w: _quat.w }),
  );
  const collider = world.createCollider(
    RAPIER.ColliderDesc.cuboid(size.x / 2, size.y / 2, size.z / 2)
      .setFriction(0.9)
      .setCollisionGroups(collisionGroups(membership)),
    body,
  );
  return { body, collider };
}

/** Fixed cuboid (size = full extents in meters). */
export function addFixedCuboid(
  physics: PhysicsWorld,
  size: THREE.Vector3,
  position: THREE.Vector3,
  rotationY: number,
  membership: LayerId,
  rotationX = 0,
): void {
  createFixedCuboid(physics, size, position, rotationY, membership, rotationX);
}

function createFixedCapsule(
  physics: PhysicsWorld,
  halfHeight: number,
  radius: number,
  position: THREE.Vector3,
  rotationY: number,
  membership: LayerId,
): TrackedCollider {
  _euler.set(0, rotationY, 0);
  _quat.setFromEuler(_euler);

  const { rapier: RAPIER, world } = physics;
  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.fixed()
      .setTranslation(position.x, position.y, position.z)
      .setRotation({ x: _quat.x, y: _quat.y, z: _quat.z, w: _quat.w }),
  );
  const collider = world.createCollider(
    RAPIER.ColliderDesc.capsule(halfHeight, radius)
      .setFriction(0.9)
      .setCollisionGroups(collisionGroups(membership)),
    body,
  );
  return { body, collider };
}

/** Fixed vertical capsule (Rapier halfHeight + radius). */
export function addFixedCapsule(
  physics: PhysicsWorld,
  halfHeight: number,
  radius: number,
  position: THREE.Vector3,
  rotationY: number,
  membership: LayerId,
): void {
  createFixedCapsule(physics, halfHeight, radius, position, rotationY, membership);
}

export function removePropBody(physics: PhysicsWorld, body: RAPIER.RigidBody): void {
  physics.world.removeRigidBody(body);
}

/** World-anchored scale-table collider (gate / palisade) on GROUND. */
export function addWorldTableCollider(
  physics: PhysicsWorld,
  id: string,
): void {
  const entry = SCALE_TABLE.colliders[id];
  if (!entry) throw new Error(`Missing scale-table collider "${id}"`);
  const shape = entry.shape ?? 'box';
  const px = entry.position[0] ?? 0;
  const py = entry.position[1] ?? 0;
  const pz = entry.position[2] ?? 0;
  _pos.set(px, py, pz);

  if (shape === 'capsule') {
    const hh = entry.capsuleHalfHeight ?? 0;
    const r = entry.capsuleRadius ?? 0;
    addFixedCapsule(physics, hh, r, _pos, entry.rotationY, Layers.GROUND);
    return;
  }

  const hx = entry.halfExtents?.[0] ?? 0;
  const hy = entry.halfExtents?.[1] ?? 0;
  const hz = entry.halfExtents?.[2] ?? 0;
  addFixedCuboid(
    physics,
    new THREE.Vector3(hx * 2, hy * 2, hz * 2),
    _pos.clone(),
    entry.rotationY,
    Layers.GROUND,
  );
}

/**
 * Local prop template from scale-table → world pose at (x, groundY, z) with rotY.
 * `scale` multiplies local sizes/offsets (instance height / canonical target).
 * `groundY` is terrain feet height from HeightSampler (flat stub → 0).
 */
export function addLocalTableCollider(
  physics: PhysicsWorld,
  id: string,
  x: number,
  z: number,
  rotY: number,
  scale = 1,
  groundY = 0,
): void {
  addLocalTableColliderTracked(physics, id, x, z, rotY, scale, 1, groundY);
}

/**
 * Same as addLocalTableCollider but returns handles so destructibles can remove the body on break.
 */
export function addLocalTableColliderTracked(
  physics: PhysicsWorld,
  id: string,
  x: number,
  z: number,
  rotY: number,
  scale = 1,
  colliderPad = 1,
  groundY = 0,
): TrackedCollider {
  const entry = SCALE_TABLE.colliders[id];
  if (!entry) throw new Error(`Missing scale-table collider "${id}"`);

  const lx = (entry.position[0] ?? 0) * scale;
  const ly = (entry.position[1] ?? 0) * scale;
  const lz = (entry.position[2] ?? 0) * scale;
  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);
  const wx = x + lx * cos + lz * sin;
  const wz = z - lx * sin + lz * cos;
  _pos.set(wx, groundY + ly, wz);

  const worldRotY = rotY + entry.rotationY;
  const shape = entry.shape ?? 'box';

  if (shape === 'capsule') {
    const hh = (entry.capsuleHalfHeight ?? 0) * scale * colliderPad;
    const r = (entry.capsuleRadius ?? 0) * scale * colliderPad;
    return createFixedCapsule(physics, hh, r, _pos.clone(), worldRotY, Layers.PROP);
  }

  const hx = (entry.halfExtents?.[0] ?? 0) * scale * colliderPad;
  const hy = (entry.halfExtents?.[1] ?? 0) * scale * colliderPad;
  const hz = (entry.halfExtents?.[2] ?? 0) * scale * colliderPad;
  return createFixedCuboid(
    physics,
    new THREE.Vector3(hx * 2, hy * 2, hz * 2),
    _pos.clone(),
    worldRotY,
    Layers.PROP,
  );
}
