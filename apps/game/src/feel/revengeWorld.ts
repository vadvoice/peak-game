import type * as THREE from 'three';
import { COMBAT_TUNING } from '@peak/game-config';
import type { Damageable } from '../combat/melee';
import type { GameComposer } from '../rendering/createComposer';
import type { MainCharacter } from '../player/mainCharacterController';
import { shoveBlast } from '../world/chaosBudget';
import { sampleHeight } from '../world/landform';
import { createRevengeFx, type RevengeFx, type RevengeFxDeps } from './revengeFx';

export type RevengeWorldDeps = {
  scene: THREE.Scene;
  app: HTMLElement;
  hero: MainCharacter;
  dust: RevengeFxDeps['dust'];
  follow: { addTrauma(amount: number, dirX?: number, dirZ?: number): void };
  composer: Pick<GameComposer, 'hitScreen' | 'setBloomPulse'>;
};

/**
 * The Spirit of Revenge FX as both worlds wire it (lab and strip). The wind burst shoves what
 * `burstTargets` lists, with no damage; `onBurst` runs after the shove (the lab's co-op burst).
 */
export function createRevengeWorldFx(
  d: RevengeWorldDeps,
  burstTargets: (out: Damageable[]) => void,
  onBurst?: () => void,
): Promise<RevengeFx> {
  return createRevengeFx({
    scene: d.scene,
    app: d.app,
    hero: d.hero,
    dust: d.dust,
    addTrauma: (amount, dirX, dirZ) => d.follow.addTrauma(amount, dirX, dirZ),
    screenKick: (s) => d.composer.hitScreen.kick(s),
    burstShove: (x, z) => {
      const targets: Damageable[] = [];
      burstTargets(targets);
      shoveBlast(targets, x, z, COMBAT_TUNING.revenge.burstRadiusM, COMBAT_TUNING.revenge.burstImpulse);
      onBurst?.();
    },
    bloomPulse: (k) => d.composer.setBloomPulse('revenge', k),
    groundY: sampleHeight,
  });
}
