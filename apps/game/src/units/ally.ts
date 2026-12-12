import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { CONFIG } from '@peak/game-config';
import { Layers, groups } from '../physics/layers';
import type { PhysicsWorld } from '../physics/world';

export type Ally = {
  mesh: THREE.Mesh;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  yaw: number;
  /** Multiplier on follow/charge horizontal speed. */
  speedScale: number;
  /** Extra meters behind ideal Follow slot. */
  slotLag: number;
  /** Last grounded capsule-center Y (independent of Hetman jump). */
  groundedY: number;
  setTranslation: (x: number, y: number, z: number) => void;
  syncMesh: () => void;
};

export function createAlly(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  spawn: { x: number; y: number; z: number },
  opts: { tintHue?: number; speedScale?: number; slotLag?: number } = {},
): Ally {
  const { rapier: RAPIER, world } = physics;
  const { capsuleHalfHeight, capsuleRadius } = CONFIG.party;
  const tintHue = opts.tintHue ?? 0.08;

  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(
      spawn.x,
      spawn.y,
      spawn.z,
    ),
  );

  const collider = world.createCollider(
    RAPIER.ColliderDesc.capsule(capsuleHalfHeight, capsuleRadius)
      .setFriction(0.7)
      .setCollisionGroups(
        groups(
          Layers.ALLY,
          Layers.GROUND | Layers.DUMMY | Layers.PROP,
        ),
      ),
    body,
  );

  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color().setHSL(tintHue, 0.35, 0.42),
    roughness: 0.75,
    metalness: 0.08,
  });
  const mesh = new THREE.Mesh(
    new THREE.CapsuleGeometry(
      capsuleRadius,
      capsuleHalfHeight * 2,
      4,
      8,
    ),
    mat,
  );
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData.skipCameraCollision = true;
  scene.add(mesh);

  const ally: Ally = {
    mesh,
    body,
    collider,
    yaw: 0,
    speedScale: opts.speedScale ?? 1,
    slotLag: opts.slotLag ?? 0,
    groundedY: spawn.y,
    setTranslation(x, y, z) {
      body.setNextKinematicTranslation({ x, y, z });
    },
    syncMesh() {
      const t = body.translation();
      mesh.position.set(t.x, t.y, t.z);
      mesh.rotation.y = ally.yaw;
    },
  };

  return ally;
}
