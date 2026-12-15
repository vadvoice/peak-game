import * as THREE from 'three';
import { CONFIG, Layers, targetHeightFor } from '@peak/game-config';
import { loadGltf } from '../assets/loadGltf';
import type { PhysicsWorld } from '../physics/world';
import { sampleHeight } from '../world/landform';
import { mountSolid } from '../world/seatSolid';

export type HireHub = {
  /** World XZ of the village well (wander leash home). */
  center: { x: number; z: number };
};

/**
 * South hub clearing: well + 2 izbas (scenery only; hire is on villagers).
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
  const { well, houses } = CONFIG.hub;

  const terrain = { sampleHeight };
  const wellRoot = wellGltf.scene.clone(true);
  mountSolid(physics, wellRoot, root, {
    x: well.x,
    z: well.z,
    rotY: 0.6,
    targetHeight: 2.0,
    sampler: terrain,
    membership: Layers.PROP,
  });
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

  scene.add(root);

  return {
    center: { x: well.x, z: well.z },
  };
}
