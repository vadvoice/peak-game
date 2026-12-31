import type RAPIER from '@dimforge/rapier3d-compat';
import type * as THREE from 'three';
import { Layers, type LayerId } from '@peak/game-config';
import { groups } from '../physics/layers';
import type { PhysicsWorld } from '../physics/world';

export type TrackedCollider = {
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
};

const STATIC_FILTER =
  Layers.PLAYER | Layers.DUMMY | Layers.PROP | Layers.ALLY;

function collisionGroups(membership: LayerId): number {
  return groups(membership, STATIC_FILTER);
}

export function removePropBody(physics: PhysicsWorld, body: RAPIER.RigidBody): void {
  physics.world.removeRigidBody(body);
}

/** Fixed body at a world pose. Colliders are offsets in this body's local space (meters). `name` shows in the physics debug labels. */
export function createFixedBody(
  physics: PhysicsWorld,
  position: THREE.Vector3,
  rotation: THREE.Quaternion,
  name = 'static',
): RAPIER.RigidBody {
  const { rapier: RAPIER, world } = physics;
  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.fixed()
      .setTranslation(position.x, position.y, position.z)
      .setRotation({ x: rotation.x, y: rotation.y, z: rotation.z, w: rotation.w }),
  );
  body.userData = { name };
  return body;
}

/** Cuboid on an existing fixed body. `halfExtents` and `localCenter` are body-local meters. */
/** Exact triangle collider on a fixed body, in the body frame (for doorways: the passage stays open). */
export function addBodyTrimesh(
  physics: PhysicsWorld,
  body: RAPIER.RigidBody,
  vertices: Float32Array,
  indices: Uint32Array,
  membership: LayerId,
): RAPIER.Collider {
  const { rapier: RAPIER, world } = physics;
  return world.createCollider(
    RAPIER.ColliderDesc.trimesh(vertices, indices)
      .setFriction(0.9)
      .setCollisionGroups(collisionGroups(membership)),
    body,
  );
}

/** Convex hull collider from flat xyz points in the body's local frame (sloped physics ramps). */
export function addBodyHull(
  physics: PhysicsWorld,
  body: RAPIER.RigidBody,
  points: readonly number[],
  membership: LayerId,
): RAPIER.Collider {
  const { rapier: RAPIER, world } = physics;
  const desc = RAPIER.ColliderDesc.convexHull(new Float32Array(points));
  if (!desc) throw new Error('addBodyHull: degenerate hull');
  return world.createCollider(
    desc.setFriction(0.9).setCollisionGroups(collisionGroups(membership)),
    body,
  );
}

export function addBodyCuboid(
  physics: PhysicsWorld,
  body: RAPIER.RigidBody,
  halfExtents: THREE.Vector3,
  localCenter: THREE.Vector3,
  membership: LayerId,
): RAPIER.Collider {
  const { rapier: RAPIER, world } = physics;
  return world.createCollider(
    RAPIER.ColliderDesc.cuboid(halfExtents.x, halfExtents.y, halfExtents.z)
      .setTranslation(localCenter.x, localCenter.y, localCenter.z)
      .setFriction(0.9)
      .setCollisionGroups(collisionGroups(membership)),
    body,
  );
}

/** Capsule on an existing fixed body (Y-up). Offsets are body-local meters. */
export function addBodyCapsule(
  physics: PhysicsWorld,
  body: RAPIER.RigidBody,
  halfHeight: number,
  radius: number,
  localCenter: THREE.Vector3,
  membership: LayerId,
): RAPIER.Collider {
  const { rapier: RAPIER, world } = physics;
  return world.createCollider(
    RAPIER.ColliderDesc.capsule(halfHeight, radius)
      .setTranslation(localCenter.x, localCenter.y, localCenter.z)
      .setFriction(0.9)
      .setCollisionGroups(collisionGroups(membership)),
    body,
  );
}
