import { CONFIG } from '@peak/game-config';
import type * as THREE from 'three';
import type { PhysicsWorld } from '../physics/world';
import { buildTestChunk } from './buildTestChunk';
import { createChimneySmoke, type ChimneySmoke } from './chimneySmoke';
import type { DebrisPool } from './debrisPool';
import type {
  DestructibleBreakBudget,
  DestructibleProp,
} from './destructibles';
import { FORT_SMOKE_SOURCES } from './dressing';
import { addRiverWater } from './riverWater';
import type { HeightSampler } from './types';

export type DressChunkArgs = {
  physics: PhysicsWorld;
  scene: THREE.Scene;
  debris: DebrisPool;
  breakBudget: DestructibleBreakBudget;
  sampler: HeightSampler;
};

export type DressChunkResult = {
  destructibles: DestructibleProp[];
  smoke: ChimneySmoke;
};

/**
 * Stream D midground: height-aware kits/verge/foliage, river water band, chimney smoke.
 * Compose calls this after landform sampler exists.
 */
export async function dressChunk(
  args: DressChunkArgs,
): Promise<DressChunkResult> {
  const { physics, scene, debris, breakBudget, sampler } = args;

  addRiverWater(scene, sampler);

  const destructibles = await buildTestChunk(
    physics,
    scene,
    debris,
    breakBudget,
    sampler,
  );

  const smokeSources = [
    ...FORT_SMOKE_SOURCES.map((s) => ({
      x: s.x,
      z: s.z,
      y: sampler.sampleHeight(s.x, s.z) + s.roofM,
    })),
    ...CONFIG.hub.houses.map((h) => ({
      x: h.x,
      z: h.z,
      y: sampler.sampleHeight(h.x, h.z) + 3.5,
    })),
  ];
  const smoke = createChimneySmoke(scene, smokeSources);

  return { destructibles, smoke };
}
