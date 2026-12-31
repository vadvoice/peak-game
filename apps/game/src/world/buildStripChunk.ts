import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import type { PhysicsWorld } from '../physics/world';
import { createFortYard } from '../villages/fortYard';
import { buildCastle } from '../castle/buildCastle';
import { addBreakableHouse } from './stripBreakables';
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
import { stripCoverageMap, type CoverageMap } from './coverageMap';
import type { HeightSampler } from './types';

export type BuildStripChunkOptions = {
  softFoliage?: SoftFoliageSystem;
  /**
   * Critical boot: path, palisade, fort, verge, grass.
   * Nature kit + edge cliffs load later via `dressStripBackground`.
   */
  criticalOnly?: boolean;
  /** Coverage map; default is the strip. */
  map?: CoverageMap;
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
  const map = opts.map ?? stripCoverageMap();
  const roadX = map.road.points[0].x;

  // Visual path strip on the flattened heightfield corridor (no physics — sampler is ground truth).
  // TODO visual path box centre z (10) and length (110) are strip literals, not derived from map.road.
  const pathY = sampler.sampleHeight(roadX, 10) + 0.03;
  const path = new THREE.Mesh(
    new THREE.BoxGeometry(map.road.halfWidthM * 2, 0.06, 110),
    createPathPaintMaterial(),
  );
  path.position.set(roadX, pathY, 10);
  path.receiveShadow = true;
  path.userData.skipCameraCollision = true;
  scene.add(path);

  // Palisade / gate colliders are created with each seated segment (no absolute boxes).
  // No gate-floor slab — heightfield + path stamp own the threshold (P1-02).
  await createFortYard(physics, scene, sampler);
  await Promise.all(
    CONFIG.fort.buildings
      .filter((b) => b.kind === 'house')
      .map((b) => addBreakableHouse(physics, scene, debris, () => breakBudget.tryConsumeBreak(), sampler, b)),
  );
  // The castle's layout is strip-only: a generated map gets none of it.
  if (map === stripCoverageMap()) {
    await buildCastle(physics, scene, debris, () => breakBudget.tryConsumeBreak(), sampler);
  }
  const { destructibles } = await addPathVerge(
    physics,
    scene,
    debris,
    breakBudget,
    sampler,
    map,
  );
  await addGrassClumps(scene, sampler, softFoliage, map);
  if (!criticalOnly) {
    await addNatureKitProps(physics, scene, sampler, map);
    // Perimeter mountains + containment walls — finish strip edge, no void fall-off
    await addStripEdgeCap(physics, scene, sampler, map);
  }
  return destructibles;
}

/** Post-Play background dress: trees/rocks + perimeter edge. */
export async function dressStripBackground(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  sampler: HeightSampler,
  map: CoverageMap = stripCoverageMap(),
): Promise<void> {
  await addNatureKitProps(physics, scene, sampler, map);
  await addStripEdgeCap(physics, scene, sampler, map);
}
