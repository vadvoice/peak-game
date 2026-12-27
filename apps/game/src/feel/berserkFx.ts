import * as THREE from 'three';
import { COMBAT_TUNING, CONFIG } from '@peak/game-config';
import type { MainCharacter } from '../player/mainCharacterController';
import { heroHidden } from '../player/berserkState';
import { createBerserkMeter } from '../ui/berserkMeter';
import { createBerserkAura } from './berserkAura';
import { createBerserkRitual } from './berserkRitual';
import { createBerserkSpirit } from './berserkSpirit';
import { createBerserkStrikeFx } from './berserkStrike';
import { createBerserkWeapon } from './berserkWeapon';

/**
 * Berserk presentation shared by every scene that hosts the hero (the lab). Owns the
 * planted saber, the aura, the summon ritual, the giant spirit, the swing ground rings and the meter.
 * Game rules stay in player/berserkState.ts and mainCharacterController.ts.
 */

export type BerserkFxDeps = {
  scene: THREE.Scene;
  /** HUD root element (the meter lives here). */
  app: HTMLElement;
  hero: MainCharacter;
  dust: { burst(ev: { force: 'slam' | 'sprint'; x: number; y: number; z: number; power: number }): void };
  addTrauma(amount: number, dirX: number, dirZ: number): void;
  /** Hit screen kick (composer's hitScreen.kick, 0..1). Optional: the strike still lands without it. */
  screenKick?: (strength: number) => void;
};

export type BerserkFx = {
  /** Before the hero's syncMesh: saber plant/recall, aura, swing rings. */
  update(dt: number): void;
  /** After the hero's syncMesh: summon lean and spirit pose. */
  updateAfterSync(dt: number): void;
  /** HUD meter. Call once per frame. */
  renderHud(): void;
  /** Camera framing weight 0..1: eases to 1 while berserk is on (summon through return), back to 0 after. */
  cameraWeight(dt: number): number;
};

export async function createBerserkFx(deps: BerserkFxDeps): Promise<BerserkFx> {
  const { scene, hero, dust } = deps;
  const tune = COMBAT_TUNING.berserkSpirit;

  // Flat pad at y = 0 (createFlatGround), so a constant sampler seats the planted saber.
  const blade = hero.weaponBlade();
  const socket = hero.mesh.getObjectByName('handslotr') ?? null;
  const weapon =
    blade && socket
      ? createBerserkWeapon({
          weapon: blade.weapon,
          blade,
          socket,
          scene,
          sampler: { sampleHeight: () => 0 },
        })
      : null;
  const aura = createBerserkAura({ hero: hero.mesh, scene });
  const ritual = createBerserkRitual({ scene, hero });
  const rings = createBerserkStrikeFx(scene);
  const meter = createBerserkMeter(deps.app);

  // A missing spirit GLB must not kill the scene boot; the spirit is a visual extra.
  const spirit = await createBerserkSpirit({
    scene,
    hero,
    canEmerge: () => ritual.spiritReady(),
    onStrike: (x, y, z, reachM, radiusM) => {
      // The swing lands `reachM` ahead of the hero (0 for a cut centred on him).
      const yaw = hero.yaw();
      const px = x + Math.sin(yaw) * reachM;
      const pz = z + Math.cos(yaw) * reachM;
      rings.spawn(px, y, pz, radiusM, yaw);
      dust.burst({ force: 'slam', x: px, y, z: pz, power: 0.8 });
      deps.addTrauma(tune.strikeTrauma, 0, 1);
      deps.screenKick?.(CONFIG.visualBerserk.strikeKick);
    },
    onFootfall: (x, y, z) => {
      dust.burst({ force: 'sprint', x, y, z, power: 0.6 });
    },
  }).catch((err: unknown) => {
    console.warn('[berserk] spirit disabled:', err);
    return { update: () => {}, risen: () => false, dispose: () => {} };
  });

  let prevPhase = hero.berserk.phase;
  let camW = 0;
  return {
    update(dt) {
      const phase = hero.berserk.phase;
      if (weapon) {
        if (prevPhase === 'summoning' && phase === 'planting') {
          const at = hero.berserk.plantedAt();
          if (at) weapon.plant(at.x, at.z, hero.yaw());
        } else if (prevPhase !== 'returning' && phase === 'returning') {
          weapon.recall();
        } else if (phase === 'armed' && prevPhase !== 'armed') {
          weapon.dispose();
        }
        weapon.update(dt);
      }
      prevPhase = phase;
      aura.setActive(hero.berserk.active());
      aura.update(dt);
      rings.update(dt);
    },
    updateAfterSync(dt) {
      ritual.update(dt, hero.berserk.phase);
      spirit.update(dt);
      // The spirit is the body from its full rise until the return starts. Visibility only: physics is untouched.
      hero.mesh.visible = !heroHidden(hero.berserk.phase, spirit.risen(), hero.downed);
    },
    cameraWeight(dt) {
      const target = hero.berserk.active() ? 1 : 0;
      camW += (target - camW) * (1 - Math.exp(-dt * CONFIG.visualBerserk.cameraEaseHz));
      return camW;
    },
    renderHud() {
      meter.render({
        phase: hero.berserk.phase,
        meter: hero.berserk.meter,
        meterMax: COMBAT_TUNING.berserk.meterMax,
        planted: hero.berserk.plantedAt() !== null,
      });
    },
  };
}
