import * as THREE from 'three';
import { Layers, SCALE_TABLE, type LayerId } from '@peak/game-config';
import { groups } from '../physics/layers';
import type { PhysicsWorld } from '../physics/world';

const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _pos = new THREE.Vector3();

const STATIC_FILTER =
  Layers.PLAYER | Layers.DUMMY | Layers.PROP | Layers.ALLY;

function collisionGroups(membership: LayerId): number {
  return groups(membership, STATIC_FILTER);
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
  _euler.set(rotationX, rotationY, 0);
  _quat.setFromEuler(_euler);

  const { rapier: RAPIER, world } = physics;
  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.fixed()
      .setTranslation(position.x, position.y, position.z)
      .setRotation({ x: _quat.x, y: _quat.y, z: _quat.z, w: _quat.w }),
  );
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(size.x / 2, size.y / 2, size.z / 2)
      .setFriction(0.9)
      .setCollisionGroups(collisionGroups(membership)),
    body,
  );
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
  _euler.set(0, rotationY, 0);
  _quat.setFromEuler(_euler);

  const { rapier: RAPIER, world } = physics;
  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.fixed()
      .setTranslation(position.x, position.y, position.z)
      .setRotation({ x: _quat.x, y: _quat.y, z: _quat.z, w: _quat.w }),
  );
  world.createCollider(
    RAPIER.ColliderDesc.capsule(halfHeight, radius)
      .setFriction(0.9)
      .setCollisionGroups(collisionGroups(membership)),
    body,
  );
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
 * Local prop template from scale-table → world pose at (x,0,z) with rotY.
 * `scale` multiplies local sizes/offsets (instance height / canonical target).
 */
export function addLocalTableCollider(
  physics: PhysicsWorld,
  id: string,
  x: number,
  z: number,
  rotY: number,
  scale = 1,
): void {
  const entry = SCALE_TABLE.colliders[id];
  if (!entry) throw new Error(`Missing scale-table collider "${id}"`);

  const lx = (entry.position[0] ?? 0) * scale;
  const ly = (entry.position[1] ?? 0) * scale;
  const lz = (entry.position[2] ?? 0) * scale;
  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);
  // Rotate local XZ around Y, then translate to world feet.
  const wx = x + lx * cos + lz * sin;
  const wz = z - lx * sin + lz * cos;
  _pos.set(wx, ly, wz);

  const worldRotY = rotY + entry.rotationY;
  const shape = entry.shape ?? 'box';

  if (shape === 'capsule') {
    const hh = (entry.capsuleHalfHeight ?? 0) * scale;
    const r = (entry.capsuleRadius ?? 0) * scale;
    addFixedCapsule(physics, hh, r, _pos.clone(), worldRotY, Layers.PROP);
    return;
  }

  const hx = (entry.halfExtents?.[0] ?? 0) * scale;
  const hy = (entry.halfExtents?.[1] ?? 0) * scale;
  const hz = (entry.halfExtents?.[2] ?? 0) * scale;
  addFixedCuboid(
    physics,
    new THREE.Vector3(hx * 2, hy * 2, hz * 2),
    _pos.clone(),
    worldRotY,
    Layers.PROP,
  );
}
