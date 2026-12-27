import { CONFIG } from '@peak/game-config';
import type * as THREE from 'three';
import type { PhysicsWorld } from '../physics/world';
import type { OrangePinpricks } from '../rendering/pinpricks';
import type { NightLanterns } from '../rendering/nightLanterns';
import type { ChimneySmoke } from './chimneySmoke';
import { createChunkCoordinator } from './chunkCoordinator';
import type { DebrisPool } from './debrisPool';
import type {
  DestructibleBreakBudget,
  DestructibleProp,
} from './destructibles';
import { createDistanceMass } from './distanceMass';
import { dressChunk } from './dressChunk';
import { buildLandformChunk, getStripHeightSampler } from './landform';
import { createNearCover, type NearCover } from './nearCover';
import type { SoftFoliageSystem } from './softFoliage';
import type { WorldContext } from './types';

export type ComposeStripArgs = {
  physics: PhysicsWorld;
  scene: THREE.Scene;
  sun: THREE.DirectionalLight;
  debris: DebrisPool;
  breakBudget: DestructibleBreakBudget;
  softFoliage?: SoftFoliageSystem;
  /** Critical boot: defer nature kit + edge cliffs. */
  criticalOnly?: boolean;
};

export type ComposeStripResult = {
  destructibles: DestructibleProp[];
  smoke: ChimneySmoke;
  pinpricks: OrangePinpricks;
  lanterns: NightLanterns;
  nearCover: NearCover;
};

/**
 * Orchestrates the live hub→fort strip for V0.
 * Main depends on this — not `buildStripChunk` / `dressChunk` directly.
 * Landform (B) owns ground mesh/physics; midground via `dressChunk` (D).
 */
export async function composeStrip(
  args: ComposeStripArgs,
): Promise<ComposeStripResult> {
  const { physics, scene, sun, debris, breakBudget, softFoliage, criticalOnly } =
    args;

  const ctx: WorldContext = {
    scene,
    physics,
    sun,
    config: CONFIG,
  };

  const { stripWidthM, stripLengthM, stripCenterZ } = CONFIG.landform;
  const halfW = stripWidthM / 2;
  const halfL = stripLengthM / 2;
  // Heightfield + sampler must exist before distance / dressing.
  buildLandformChunk(ctx, {
    minX: -halfW,
    maxX: halfW,
    minZ: stripCenterZ - halfL,
    maxZ: stripCenterZ + halfL,
  });

  const sampler = getStripHeightSampler();
  // F proxy ring seeds C far mass (V0: no unload / soft-follow).
  const coordinator = createChunkCoordinator();
  const proxyRing = coordinator.getProxyRing({
    x: 0,
    z: stripCenterZ,
  });
  createDistanceMass(scene, sampler, proxyRing);

  const dressed = await dressChunk({
    physics,
    scene,
    debris,
    breakBudget,
    sampler,
    softFoliage,
    criticalOnly,
  });

  // Near cover on the critical Play path so spawn feet are not bald.
  const nearCover = createNearCover(scene);
  const seed = CONFIG.camp.fire;
  nearCover.update(seed.x, seed.z, sampler);

  return {
    destructibles: dressed.destructibles,
    smoke: dressed.smoke,
    pinpricks: dressed.pinpricks,
    lanterns: dressed.lanterns,
    nearCover,
  };
}
