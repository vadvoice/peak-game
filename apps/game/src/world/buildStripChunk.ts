import * as THREE from 'three';
import type { PhysicsWorld } from '../physics/world';
import { createFortYard } from '../villages/fortYard';
import { addPathVerge } from './dressing';
import type { DebrisPool } from './debrisPool';
import type {
  DestructibleBreakBudget,
  DestructibleProp,
} from './destructibles';
import { addStripEdgeCap } from './edgeCap';
import { addGrassClumps, addNatureKitProps } from './foliage';
import { createPathPaintMaterial } from './groundPaint';
import type { SoftFoliageSystem } from './softFoliage';
import type { HeightSampler } from './types';

export type BuildStripChunkOptions = {
  softFoliage?: SoftFoliageSystem;
  /**
   * Critical boot: path, palisade, fort, verge, grass.
   * Nature kit + edge cliffs load later via `dressStripBackground`.
   */
  criticalOnly?: boolean;
};

/**
 * Authored V0 strip midground: path dress, fort/palisade, verge, foliage.
 * Ground mesh/physics owned by landform; props use `sampler` feet Y.
 * Called from `dressChunk` after river water (OPEN-WORLD stream D).
 */
export async function buildStripChunk(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  debris: DebrisPool,
  breakBudget: DestructibleBreakBudget,
  sampler: HeightSampler = { sampleHeight: () => 0 },
  opts: BuildStripChunkOptions = {},
): Promise<DestructibleProp[]> {
  const softFoliage = opts.softFoliage;
  const criticalOnly = opts.criticalOnly === true;

  // Visual path strip on the flattened heightfield corridor (no physics — sampler is ground truth).
  const pathY = sampler.sampleHeight(0, 10) + 0.03;
  const path = new THREE.Mesh(
    new THREE.BoxGeometry(4.5, 0.06, 110),
    createPathPaintMaterial(),
  );
  path.position.set(0, pathY, 10);
  path.receiveShadow = true;
  path.userData.skipCameraCollision = true;
  scene.add(path);

  // Palisade / gate colliders are created with each seated segment (no absolute boxes).
  // No gate-floor slab — heightfield + path stamp own the threshold (P1-02).
  await createFortYard(physics, scene, sampler);
  const { destructibles } = await addPathVerge(
    physics,
    scene,
    debris,
    breakBudget,
    sampler,
  );
  await addGrassClumps(scene, sampler, softFoliage);
  if (!criticalOnly) {
    await addNatureKitProps(physics, scene, sampler);
    // Perimeter mountains + containment walls — finish strip edge, no void fall-off
    await addStripEdgeCap(physics, scene, sampler);
  }
  return destructibles;
}

/** Post-Play background dress: trees/rocks + perimeter edge. */
export async function dressStripBackground(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  sampler: HeightSampler,
): Promise<void> {
  await addNatureKitProps(physics, scene, sampler);
  await addStripEdgeCap(physics, scene, sampler);
}
