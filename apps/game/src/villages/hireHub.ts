import * as THREE from 'three';
import { CONFIG, targetHeightFor } from '@peak/game-config';
import { enableShadows, loadGltf, placeProp } from '../assets/loadGltf';
import { ensureInteractOutline } from '../feel/interactOutline';
import type { PhysicsWorld } from '../physics/world';
import { sampleHeight } from '../world/landform';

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

function placeClone(
  src: THREE.Object3D,
  parent: THREE.Group,
  x: number,
  z: number,
  rotY: number,
  targetHeight: number,
  feetY: number,
): THREE.Object3D {
  const inst = src.clone(true);
  enableShadows(inst);
  inst.rotation.y = rotY;
  placeProp(inst, { targetHeight, feetY });
  inst.position.x += x;
  inst.position.z += z;
  parent.add(inst);
  return inst;
}

/**
 * South hub clearing: well + 2 izbas + hire radius (P4).
 * Proximity volume is distance-based (no extra collision layer).
 */
export async function createHireHub(
  _physics: PhysicsWorld,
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

  const wellFeet = sampleHeight(well.x, well.z);
  const wellRoot = placeClone(
    wellGltf.scene,
    root,
    well.x,
    well.z,
    0.6,
    2.0,
    wellFeet,
  );
  ensureInteractOutline(wellRoot);
  for (const h of houses) {
    placeClone(
      houseGltf.scene,
      root,
      h.x,
      h.z,
      h.rotY,
      houseH * 0.95,
      sampleHeight(h.x, h.z),
    );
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
