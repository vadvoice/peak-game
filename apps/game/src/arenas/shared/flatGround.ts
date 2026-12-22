import * as THREE from 'three';
import { Layers } from '@peak/game-config';
import { groups } from '../../physics/layers';
import type { PhysicsWorld } from '../../physics/world';

export type FlatArenaGround = {
  mesh: THREE.Mesh;
};

/** Flat practice pad — Rapier cuboid + shaded plane at y = 0. */
export function createFlatArenaGround(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  halfExtentM = 22,
): FlatArenaGround {
  const { rapier: RAPIER, world } = physics;
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  const thickness = 0.2;
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(halfExtentM, thickness, halfExtentM)
      .setTranslation(0, -thickness, 0)
      .setFriction(1)
      .setCollisionGroups(
        groups(
          Layers.GROUND,
          Layers.PLAYER |
            Layers.DUMMY |
            Layers.PROP |
            Layers.ALLY |
            Layers.DEBRIS,
        ),
      ),
    body,
  );

  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(halfExtentM * 2, halfExtentM * 2, 1, 1),
    new THREE.MeshStandardMaterial({
      color: 0x4c5d4a,
      roughness: 0.94,
      metalness: 0.02,
    }),
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.receiveShadow = true;
  mesh.name = 'arena-ground';
  scene.add(mesh);

  const grid = new THREE.GridHelper(
    halfExtentM * 2,
    halfExtentM,
    0x6a7a62,
    0x3a4438,
  );
  grid.position.y = 0.015;
  grid.name = 'arena-grid';
  scene.add(grid);

  return { mesh };
}