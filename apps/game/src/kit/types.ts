import type * as THREE from 'three';
import type { PhysicsWorld } from '../physics/world';
import type { DebrisPool } from '../world/debrisPool';
import type { HeightSampler } from '../world/types';

/**
 * Shared kit contract. Any environment (strip, lab, mission) builds its pieces through these
 * types, so every piece gets the same physics, colliders, and destructible behaviour.
 */

/** Everything a kit piece needs from the host scene. */
export type KitDeps = {
  physics: PhysicsWorld;
  /** Scene for pieces that register their own root (cannons, targets, dummies). */
  scene: THREE.Scene;
  /** Parent group the piece is attached to (usually the environment's root). */
  parent: THREE.Object3D;
  debris: DebrisPool;
  /** Breakable budget: returns false when the frame has no break left. */
  takeSlot: () => boolean;
  /** Height source; pieces seat their base on it. */
  sampler: HeightSampler;
};

/** A placement point. `rotY` is the yaw in radians; default 0. */
export type KitAt = { x: number; z: number; rotY?: number };
