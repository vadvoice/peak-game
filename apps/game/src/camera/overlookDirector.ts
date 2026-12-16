import { CONFIG } from '@peak/game-config';
import type { FollowCamera } from './followCamera';

export type OverlookMainCharacterPos = {
  x: number;
  z: number;
};

export type OverlookDirector = {
  update(dt: number, mainCharacterPos: OverlookMainCharacterPos): void;
  dispose(): void;
};

function inTrigger(x: number, z: number): boolean {
  const t = CONFIG.overlook.trigger;
  return x >= t.minX && x <= t.maxX && z >= t.minZ && z <= t.maxZ;
}

/**
 * Temporary overlook framing bias over the combat follow cam.
 * Trigger = SW ridge AABB in CONFIG.overlook; does not own world geometry.
 */
export function createOverlookDirector(follow: FollowCamera): OverlookDirector {
  let weight = 0;

  return {
    update(dt: number, mainCharacterPos: OverlookMainCharacterPos): void {
      const cfg = CONFIG.overlook;
      const want =
        cfg.enabled && inTrigger(mainCharacterPos.x, mainCharacterPos.z) ? 1 : 0;
      const blendSec = want > weight ? cfg.blendInSec : cfg.blendOutSec;
      const step = blendSec > 1e-6 ? dt / blendSec : 1;
      if (want > weight) {
        weight = Math.min(1, weight + step);
      } else if (want < weight) {
        weight = Math.max(0, weight - step);
      }
      follow.setOverlookWeight(weight);
    },
    dispose(): void {
      weight = 0;
      follow.setOverlookWeight(0);
    },
  };
}
