import type * as THREE from 'three';
import { CONFIG, EAGLE_TUNING } from '@peak/game-config';
import type { CombatEvents } from '../combat/events';
import type { Damageable } from '../combat/melee';
import { lureHostiles } from '../ai/enemyPeace';
import type { MainCharacter } from '../player/mainCharacterController';
import type { GameComposer } from '../rendering/createComposer';
import { sampleHeight } from '../world/landform';
import { createEagleStrike, type EagleStrike } from './eagleStrike';

export type EagleWorldDeps = {
  scene: THREE.Scene;
  mainCharacter: MainCharacter;
  dust: { burst(ev: { force: 'slam'; x: number; y: number; z: number }): void };
  follow: { addTrauma(amount: number, dirX?: number, dirZ?: number): void };
  composer: Pick<GameComposer, 'setBloomPulse'>;
  hostiles: Parameters<typeof lureHostiles>[0];
  events: CombatEvents;
};

/** The eagle strike as both worlds wire it: the slam dusts, scares guards, shakes the camera and pulses bloom. */
export function createEagleWorldStrike(
  d: EagleWorldDeps,
  targets: (out: Damageable[]) => void,
): Promise<EagleStrike> {
  const { mainCharacter } = d;
  return createEagleStrike({
    scene: d.scene,
    hero: () => {
      const p = mainCharacter.body.translation();
      return { x: p.x, y: p.y - (CONFIG.player.capsuleHalfHeight + CONFIG.player.capsuleRadius), z: p.z };
    },
    heroFacing: () => ({ x: Math.sin(mainCharacter.yaw()), z: Math.cos(mainCharacter.yaw()) }),
    groundY: sampleHeight,
    targets,
    events: d.events,
    onImpact: (x, _y, z) => {
      d.dust.burst({ force: 'slam', x, y: 0, z });
      lureHostiles(d.hostiles, x, z);
      d.follow.addTrauma(EAGLE_TUNING.strike.trauma, 0, 1);
      d.composer.setBloomPulse('revenge', EAGLE_TUNING.strike.bloom);
    },
  });
}
