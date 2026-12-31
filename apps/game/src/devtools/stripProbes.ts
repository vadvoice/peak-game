import { CONFIG } from '@peak/game-config';
import type { createCannonRig } from '../lab/destruction/cannon';
import type { createMainCharacter } from '../player/mainCharacterController';
import type { createEnemies } from '../units/enemy';
import { sampleHeight } from '../world/landform';

export interface StripProbeDeps {
  cannons: ReturnType<typeof createCannonRig>;
  mainCharacter: Awaited<ReturnType<typeof createMainCharacter>>;
  hostiles: Awaited<ReturnType<typeof createEnemies>>;
}

/** DEV-only window hooks for the strip scripts (cannon, shot placement, fight parity). */
export function installStripProbes({ cannons, mainCharacter, hostiles }: StripProbeDeps): void {
  if (!import.meta.env.DEV) return;
  // DEV cannon read-out and hit, mirroring the lab's (scripts/check-strip-cannon.mjs).
  const w = window as unknown as {
    __stripCannon?: () => unknown;
    __stripCannonHit?: (part: number, damage: number) => boolean;
  };
  w.__stripCannon = () => ({ hint: cannons.hint(), ...cannons.debugState() });
  w.__stripCannonHit = (part, damage) => cannons.hitPart(0, part, damage);
  // DEV placement hook for scripts/shot-strip.mjs: stand the hero at (x, z) facing yaw.
  (window as unknown as { __stripPlace: (x: number, z: number, yaw: number) => void }).__stripPlace = (x, z, yaw) => {
    const y = sampleHeight(x, z) + CONFIG.player.capsuleHalfHeight + CONFIG.player.capsuleRadius + 0.2;
    mainCharacter.body.setTranslation({ x, y, z }, true);
    mainCharacter.setYaw(yaw);
  };
  // Fight probe for scripts/check-fight-parity.mjs: same shape as the lab's __labPack.
  (window as unknown as { __stripPack: unknown }).__stripPack = {
    hero: () => {
      const t = mainCharacter.body.translation();
      return { x: t.x, y: t.y, z: t.z, yaw: mainCharacter.yaw(), hp: mainCharacter.hp, knockedDown: mainCharacter.knockedDown, move: mainCharacter.combatMoveId() };
    },
    heal: () => {
      mainCharacter.hp = mainCharacter.maxHp;
    },
    place: (x: number, z: number, yaw?: number) => {
      const y = sampleHeight(x, z) + CONFIG.player.capsuleHalfHeight + CONFIG.player.capsuleRadius + 0.2;
      mainCharacter.body.setTranslation({ x, y, z }, true);
      if (yaw !== undefined) mainCharacter.setYaw(yaw);
    },
    foes: () =>
      hostiles.map((e) => {
        const p = e.position();
        return { archetype: e.archetype, phase: e.brain.phase, x: p.x, z: p.z, hp: e.hp, alive: e.alive };
      }),
  };
}
