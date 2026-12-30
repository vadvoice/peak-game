// Terrain for a generated mission: heightfield, river water, near cover, and (async) grass, trees,
// rocks and edge from one MapSpec.
import { CONFIG } from '@peak/game-config';
import * as THREE from 'three';
import { moodFor, type MapSpec } from '@peak/scenarios';
import type { PhysicsWorld } from '../../physics/world';
import { addRiverWater } from '../../world/riverWater';
import { createNearCover, type NearCover } from '../../world/nearCover';
import { addGrassClumps, addNatureKitProps } from '../../world/foliage';
import { addStripEdgeCap } from '../../world/edgeCap';
import { addFarRing, makeRand, type FarRing } from '../../world/farRing';
import { addGeneratedVerge } from '../../world/dressing';
import { buildLandformChunk, getStripHeightSampler } from '../../world/landform';
import type { CoverageMap } from '../../world/coverageMap';
import type { HeightSampler, WorldContext } from '../../world/types';
import { mapSpecToCoverage } from './coverageFromSpec';
// Feature layers between the points of interest: the coordinator calls this after `dressGeneratedCover`.
export { dressGeneratedFeatures } from './features';

export type GeneratedTerrain = {
  map: CoverageMap;
  sampler: HeightSampler;
  water: THREE.Group | null;
  nearCover: NearCover;
  far: FarRing;
};

/**
 * Builds the generated map's ground: heightfield (rolls, knolls, road, yards, river carve, ford,
 * rim), paint baked into its vertex colours, river ribbon and near cover. Sets the module-level
 * strip sampler, so one generated or strip terrain per page.
 * Grass, trees, rocks and edge: `dressGeneratedCover` (async; call it after this).
 */
export function buildGeneratedTerrain(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  spec: MapSpec,
): GeneratedTerrain {
  const map = mapSpecToCoverage(spec);
  // Read by the atmosphere's fog every frame (rendering/atmosphere.ts): the mood's hollow mist.
  scene.userData.mistInHollows = moodFor(spec).mistInHollows;
  // The landform layer does not read `sun`; the strip passes the real light.
  const ctx: WorldContext = { scene, physics, sun: undefined as unknown as THREE.DirectionalLight, config: CONFIG };
  buildLandformChunk(ctx, map.bounds, map);
  const sampler = getStripHeightSampler();
  const water = map.river ? addRiverWater(scene, sampler, map) : null;
  const nearCover = createNearCover(scene, map);
  nearCover.update(spec.start.x, spec.start.z, sampler);
  // Far hills past the map corners (the map is inside the ring's inner radius).
  const far = addFarRing(scene, spec.seed, new THREE.Color(CONFIG.standaloneWorld.fogColor));
  return { map, sampler, water, nearCover, far };
}

/**
 * Generated map cover: grass clumps and bushes, trees and rocks by density, edge cliffs and
 * containment. Same layers as the strip's `buildStripChunk` / `dressStripBackground`, with the
 * generated CoverageMap. Pass the sampler from `buildGeneratedTerrain`.
 */
export async function dressGeneratedCover(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  sampler: HeightSampler,
  map: CoverageMap,
): Promise<void> {
  await addGrassClumps(scene, sampler, undefined, map);
  await addNatureKitProps(physics, scene, sampler, map);
  await addStripEdgeCap(physics, scene, sampler, map);
  await addGeneratedVerge(physics, scene, sampler, map, makeRand(mapSeed(map)));
}

/** The CoverageMap carries no seed; its settlements and road do, so the verge is stable per map. */
export function mapSeed(map: CoverageMap): number {
  let h = 17;
  for (const s of map.settlements) h = Math.imul(h ^ Math.round(s.x * 10 + 1000), 16777619) ^ Math.round(s.z * 10 + 1000);
  for (const p of map.road.points) h = Math.imul(h ^ Math.round(p.z * 10 + 1000), 16777619);
  return h >>> 0;
}
