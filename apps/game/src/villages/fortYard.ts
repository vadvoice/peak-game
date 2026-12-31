import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import type { PhysicsWorld } from '../physics/world';
import { sampleHeight } from '../world/landform';
import type { HeightSampler } from '../world/types';

/** Roof / chimney emitter Y above terrain feet for fort kits. */
export const FORT_SMOKE_SOURCES: Array<{
  x: number;
  z: number;
  roofM: number;
}> = CONFIG.fort.buildings.flatMap((b) =>
  b.roofM != null ? [{ x: b.x, z: b.z, roofM: b.roofM }] : [],
);

/**
 * The fort yard's solids (palisade, gate, cabins, tower, well) are removed: non-breakable
 * solids are not in the strip. The fort's houses are breakable and placed by the strip builder
 * (`world/buildStripChunk.ts`). shortcut: this empty yard keeps its caller, drop the call with the strip builder's cleanup.
 */
export async function createFortYard(
  _physics: PhysicsWorld,
  scene: THREE.Scene,
  _sampler: HeightSampler = { sampleHeight },
): Promise<THREE.Group> {
  const root = new THREE.Group();
  root.name = 'fortYard';
  scene.add(root);
  return root;
}
