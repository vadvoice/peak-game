import type * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import { playCannonEvent, preloadCannonAudio } from '../audio/cannonAudio';
import { lureHostiles } from '../ai/enemyPeace';
import type { Damageable } from '../combat/melee';
import type { PhysicsWorld } from '../physics/world';
import type { DebrisPool } from '../world/debrisPool';
import { createCannonRig, type CannonRig } from './cannon';
import type { CannonEvent } from './cannonContract';
import { createCannonFx, type CannonFx, type CannonFxDeps } from './cannonFx';
import { loadCannonAssets, loadCannonTextures } from './cannonModel';
import { loadGunPostAssets } from './gunPost';

export type CannonRuntimeArgs = {
  scene: THREE.Scene;
  physics: PhysicsWorld;
  debris: DebrisPool;
  /** Ground height under (x, z): the lab pad is flat; the strip passes its heightfield. */
  groundAt: (x: number, z: number) => number;
  /** Co-op shared breaks: wraps each gun-post piece so a hit goes to the server. */
  wrapTarget?: (id: string, target: Damageable) => Damageable;
  /** FX presentation deps: dust, juice, trauma shake and the composer's bloom pulse. */
  fx: CannonFxDeps;
  /** Peaceful guards turn toward a shot (`lureHostiles`). */
  hostiles: Parameters<typeof lureHostiles>[0];
  /** Environment reaction to each event (the lab's and the strip's hold prompt). */
  onEvent?: (ev: CannonEvent) => void;
};

/** The rig's methods plus the FX and the raw rig: one handle for every environment. */
export type CannonRuntime = CannonRig & {
  rig: CannonRig;
  fx: CannonFx;
  /** Clears the FX (sparks, flash, dust, smoke) on respawn. */
  clear(): void;
  /** Per-frame FX step (outside the fixed-step loop). */
  updateFx(dt: number): void;
};

/**
 * The one cannon runtime: owns the FX, the audio, the assets, the sink and the rig. Environments
 * add cannons with `add` (or `placeObject(deps, 'cannon', at)`) and drive `update` and `updateFx`.
 */
export async function createCannonRuntime(args: CannonRuntimeArgs): Promise<CannonRuntime> {
  const { scene, physics, debris, groundAt, wrapTarget, fx: fxDeps, hostiles, onEvent } = args;
  preloadCannonAudio();
  const fx = createCannonFx(scene, fxDeps, CONFIG.cannon);
  await loadCannonTextures();
  const cannonAssets = await loadCannonAssets();
  const postAssets = await loadGunPostAssets();
  const rig = createCannonRig(
    scene,
    physics,
    [],
    (ev) => {
      fx.handle(ev);
      playCannonEvent(ev);
      // Muzzle and impact are both loud: peaceful guards turn toward the shot.
      if (ev.kind === 'fire' || ev.kind === 'burst') lureHostiles(hostiles, ev.x, ev.z);
      onEvent?.(ev);
    },
    postAssets,
    cannonAssets,
    debris,
    wrapTarget,
    groundAt,
  );
  // Methods are plain closures (no `this`), so spreading them costs nothing per frame.
  return {
    ...rig,
    rig,
    fx,
    clear: () => fx.clear(),
    updateFx: (dt) => fx.update(dt),
  };
}
