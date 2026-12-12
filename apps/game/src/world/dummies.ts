import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { Layers, groups } from '../physics/layers';
import type { PhysicsWorld } from '../physics/world';

export type Dummy = {
  mesh: THREE.Mesh;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
};

export function createDummies(
  physics: PhysicsWorld,
  scene: THREE.Scene,
): Dummy[] {
  const { rapier: RAPIER, world } = physics;
  const dummies: Dummy[] = [];
  const positions: Array<[number, number, number]> = [
    [2.5, 1.2, -2],
    [-2.2, 1.2, -4],
    [1.5, 1.2, -8],
    [-3, 1.2, -11],
    [3.5, 1.2, -14],
    [0, 1.2, -18],
  ];

  const mat = new THREE.MeshStandardMaterial({
    color: 0x5c6b7a,
    roughness: 0.7,
    metalness: 0.15,
  });

  for (const [x, y, z] of positions) {
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(x, y, z)
        .setLinearDamping(0.85)
        .setAngularDamping(2.2)
        .setCanSleep(true),
    );
    const collider = world.createCollider(
      RAPIER.ColliderDesc.capsule(0.4, 0.32)
        .setMass(25)
        .setFriction(0.6)
        .setRestitution(0.1)
        .setCollisionGroups(
          groups(
            Layers.DUMMY,
            Layers.GROUND |
              Layers.PLAYER |
              Layers.DUMMY |
              Layers.PROP |
              Layers.ALLY,
          ),
        ),
      body,
    );

    const mesh = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.32, 0.8, 4, 8),
      mat.clone(),
    );
    (mesh.material as THREE.MeshStandardMaterial).color.setHSL(
      0.55 + Math.random() * 0.08,
      0.25,
      0.4,
    );
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.skipCameraCollision = true;
    scene.add(mesh);

    dummies.push({ mesh, body, collider });
  }

  return dummies;
}

export function syncDummies(dummies: Dummy[]): void {
  for (const d of dummies) {
    const t = d.body.translation();
    const r = d.body.rotation();
    d.mesh.position.set(t.x, t.y, t.z);
    d.mesh.quaternion.set(r.x, r.y, r.z, r.w);
  }
}
