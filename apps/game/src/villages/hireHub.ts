import * as THREE from 'three';
import { CONFIG, Layers, targetHeightFor } from '@peak/game-config';
import { loadGltf } from '../assets/loadGltf';
import { ensureInteractOutline } from '../feel/interactOutline';
import type { PhysicsWorld } from '../physics/world';
import { sampleHeight } from '../world/landform';
import { mountSolid } from '../world/seatSolid';

export type HireHub = {
  /** World XZ of the hire well. */
  center: { x: number; z: number };
  radius: number;
  /** True when Hetman is inside the hire volume. */
  contains: (x: number, z: number) => boolean;
  /** Soft debug ring (skip camera collision). */
  marker: THREE.Object3D;
  /** Well mesh root for interact outline. */
  interactRoot: THREE.Object3D;
};

/**
 * South hub clearing: well + 2 izbas + hire radius (P4).
 * Proximity volume is distance-based (no extra collision layer).
 */
export async function createHireHub(
  physics: PhysicsWorld,
  scene: THREE.Scene,
): Promise<HireHub> {
  const root = new THREE.Group();
  root.name = 'hireHub';

  const [houseGltf, wellGltf] = await Promise.all([
    loadGltf('/models/environment/house.glb'),
    loadGltf('/models/environment/well.glb'),
  ]);

  const houseH = targetHeightFor('shipped-house', CONFIG.world);
  const { well, houses, hireRadius } = CONFIG.hub;

  const terrain = { sampleHeight };
  const wellFeet = sampleHeight(well.x, well.z);
  const wellRoot = wellGltf.scene.clone(true);
  mountSolid(physics, wellRoot, root, {
    x: well.x,
    z: well.z,
    rotY: 0.6,
    targetHeight: 2.0,
    sampler: terrain,
    membership: Layers.PROP,
  });
  ensureInteractOutline(wellRoot);
  for (const h of houses) {
    const house = houseGltf.scene.clone(true);
    mountSolid(physics, house, root, {
      x: h.x,
      z: h.z,
      rotY: h.rotY,
      targetHeight: houseH * 0.95,
      sampler: terrain,
      membership: Layers.PROP,
    });
  }

  // Ground ring — readable hire volume without HUD spam.
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(hireRadius - 0.15, hireRadius, 48),
    new THREE.MeshBasicMaterial({
      color: 0xc45a3a,
      transparent: true,
      opacity: 0.35,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(well.x, wellFeet + 0.04, well.z);
  ring.userData.skipCameraCollision = true;
  root.add(ring);

  scene.add(root);

  return {
    center: { x: well.x, z: well.z },
    radius: hireRadius,
    contains(x, z) {
      return Math.hypot(x - well.x, z - well.z) <= hireRadius;
    },
    marker: ring,
    interactRoot: wellRoot,
  };
}
