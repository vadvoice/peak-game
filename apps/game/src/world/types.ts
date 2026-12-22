import type { GameConfig } from '@peak/game-config';
import type * as THREE from 'three';
import type { PhysicsWorld } from '../physics/world';

/** Shared boot/runtime handle for world layer modules (A–F). */
export type WorldContext = {
  scene: THREE.Scene;
  physics: PhysicsWorld;
  sun: THREE.DirectionalLight;
  config: GameConfig;
};

/** Terrain height query (strip sampler after `buildLandformChunk`). */
export type HeightSampler = {
  sampleHeight(x: number, z: number): number;
};

/** Optional registered world layer (update/dispose hooks for future orchestration). */
export type WorldLayer = {
  readonly id: string;
  update?(dt: number): void;
  dispose?(): void;
};
