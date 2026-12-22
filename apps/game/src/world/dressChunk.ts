import { CONFIG } from '@peak/game-config';
import type * as THREE from 'three';
import type { PhysicsWorld } from '../physics/world';
import {
  createOrangePinpricks,
  type OrangePinpricks,
} from '../rendering/pinpricks';
import { buildStripChunk } from './buildStripChunk';
import { createChimneySmoke, type ChimneySmoke } from './chimneySmoke';
import type { DebrisPool } from './debrisPool';
import type {
  DestructibleBreakBudget,
  DestructibleProp,
} from './destructibles';
import { FORT_SMOKE_SOURCES } from '../villages/fortYard';
import { addRiverWater } from './riverWater';
import type { SoftFoliageSystem } from './softFoliage';
import type { HeightSampler } from './types';

export type DressChunkArgs = {
  physics: PhysicsWorld;
  scene: THREE.Scene;
  debris: DebrisPool;
  breakBudget: DestructibleBreakBudget;
  sampler: HeightSampler;
  softFoliage?: SoftFoliageSystem;
  /** Skip nature kit + edge cliffs (loaded after Play). */
  criticalOnly?: boolean;
};

export type DressChunkResult = {
  destructibles: DestructibleProp[];
  smoke: ChimneySmoke;
  pinpricks: OrangePinpricks;
};

/**
 * Stream D midground: river → strip dress → chimney smoke + orange pinpricks.
 * Compose calls this after landform sampler exists.
 */
export async function dressChunk(
  args: DressChunkArgs,
): Promise<DressChunkResult> {
  const {
    physics,
    scene,
    debris,
    breakBudget,
    sampler,
    softFoliage,
    criticalOnly,
  } = args;

  addRiverWater(scene, sampler);

  const destructibles = await buildStripChunk(
    physics,
    scene,
    debris,
    breakBudget,
    sampler,
    { softFoliage, criticalOnly },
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
  const pinpricks = createOrangePinpricks(scene, smokeSources);

  return { destructibles, smoke, pinpricks };
}
