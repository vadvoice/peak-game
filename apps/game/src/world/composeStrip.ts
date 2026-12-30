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
import { stripCoverageMap, type CoverageMap } from './coverageMap';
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
  /** Coverage map; default is the strip. */
  map?: CoverageMap;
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
  const map = args.map ?? stripCoverageMap();

  const ctx: WorldContext = {
    scene,
    physics,
    sun,
    config: CONFIG,
  };

  const b = map.bounds;
  // Heightfield + sampler must exist before distance / dressing.
  buildLandformChunk(ctx, b, map);

  const sampler = getStripHeightSampler();
  // F proxy ring seeds C far mass (V0: no unload / soft-follow).
  const coordinator = createChunkCoordinator();
  const proxyRing = coordinator.getProxyRing({
    x: (b.minX + b.maxX) * 0.5,
    z: (b.minZ + b.maxZ) * 0.5,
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
    map,
  });

  // Near cover on the critical Play path so spawn feet are not bald.
  const nearCover = createNearCover(scene, map);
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
