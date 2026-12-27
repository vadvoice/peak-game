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
import { createBerserkWind } from './berserkWind';
import {
  cancelSpiritSummon,
  playBerserkReady,
  playSpiritEmerge,
  playSpiritRecall,
  playSpiritSlam,
  playSpiritStep,
  playSpiritStrike,
  playSpiritSummon,
} from '../audio/spiritSfx';

/**
 * Berserk presentation shared by every scene that hosts the hero (the lab). Owns the
 * planted saber, the aura, the summon ritual, the giant spirit, the wind burst at the slam, the
 * blade smear and the meter. Game rules stay in player/berserkState.ts and mainCharacterController.ts.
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
  /** The wind burst pushes targets around (x, z) without damage (lab: shoveBlast over the live targets). */
  burstShove?: (x: number, z: number) => void;
  /** Bloom pulse 0..1 while the burst plays (composer.setBloomPulse). */
  bloomPulse?: (k: number) => void;
};

export type BerserkFx = {
  /** Before the hero's syncMesh: saber plant/recall, aura, swing smears. */
  update(dt: number): void;
  /** After the hero's syncMesh: summon lean, wind charge and spirit pose. */
  updateAfterSync(dt: number): void;
  /** HUD meter. Call once per frame. */
  renderHud(): void;
  /** Camera framing weight 0..1: eases to 1 while berserk is on (summon through return), back to 0 after. */
  cameraWeight(dt: number): number;
};

export async function createBerserkFx(deps: BerserkFxDeps): Promise<BerserkFx> {
  const { scene, hero, dust } = deps;
  const tune = COMBAT_TUNING.berserkSpirit;
  const burstSec = CONFIG.visualBerserk.windBurstSec;
  const reduced =
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  /** Feet height of the hero mesh (its position is the capsule centre). */
  const feetY = (): number => hero.mesh.position.y - (CONFIG.player.capsuleHalfHeight + CONFIG.player.capsuleRadius);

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
  const wind = createBerserkWind(scene);
  const smear = createBerserkStrikeFx(scene);
  const meter = createBerserkMeter(deps.app);

  // A missing spirit GLB must not kill the scene boot; the spirit is a visual extra.
  const spirit = await createBerserkSpirit({
    scene,
    hero,
    canEmerge: () => ritual.spiritReady(),
    onStrike: (x, y, z, reachM) => {
      // The swing lands `reachM` ahead of the hero (0 for a cut centred on him).
      const yaw = hero.yaw();
      const px = x + Math.sin(yaw) * reachM;
      const pz = z + Math.cos(yaw) * reachM;
      smear.spawn(px, y, pz, yaw);
      playSpiritStrike();
      dust.burst({ force: 'slam', x: px, y, z: pz, power: 0.8 });
      deps.addTrauma(tune.strikeTrauma, 0, 1);
      deps.screenKick?.(CONFIG.visualBerserk.strikeKick);
    },
    onFootfall: (x, y, z) => {
      playSpiritStep();
      dust.burst({ force: 'sprint', x, y, z, power: tune.footDustPower });
      deps.addTrauma(tune.footTrauma, 0, 1);
    },
  }).catch((err: unknown) => {
    console.warn('[berserk] spirit disabled:', err);
    return { update: () => {}, risen: () => false, dispose: () => {} };
  });

  let prevPhase = hero.berserk.phase;
  let camW = 0;
  let summonT = 0;
  let wasSummoning = false;
  let wasReady = false;
  let wasFull = false;
  let burstT = 0;
  let lastPulse = 0;

  /** The slam lands: the wind burst, the push, the bloom pulse and a kick of trauma. */
  const burst = (): void => {
    const x = hero.mesh.position.x;
    const z = hero.mesh.position.z;
    wind.burst(x, feetY(), z);
    playSpiritSlam();
    deps.burstShove?.(x, z);
    deps.addTrauma(tune.strikeTrauma, 0, 1);
    deps.screenKick?.(CONFIG.visualBerserk.strikeKick);
    burstT = reduced ? 0 : burstSec; // reduced motion: no bloom pulse
  };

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
      // The slam: planting ends, the saber is down.
      if (prevPhase === 'planting' && phase === 'unarmed') burst();
      if (prevPhase !== 'returning' && phase === 'returning') playSpiritRecall();
      prevPhase = phase;

      aura.setActive(hero.berserk.active());
      aura.update(dt);
      smear.update(dt);
      wind.update(dt);

      if (burstT > 0) burstT = Math.max(0, burstT - dt);
      const pulse = burstSec > 0 ? burstT / burstSec : 0;
      if (pulse > 0 || lastPulse > 0) deps.bloomPulse?.(pulse);
      lastPulse = pulse;
    },
    updateAfterSync(dt) {
      summonT = hero.berserk.phase === 'summoning' ? summonT + dt : 0;
      if (hero.berserk.phase === 'summoning') {
        wind.charge(summonT / COMBAT_TUNING.berserk.summonSec, hero.mesh.position.x, feetY(), hero.mesh.position.z, reduced);
      }
      ritual.update(dt, hero.berserk.phase);
      // Sound cues on the transformation's edges: summon start, then the blood landing (spirit rises).
      const summoning = hero.berserk.phase === 'summoning';
      if (summoning && !wasSummoning) playSpiritSummon();
      // A summon cut short (hit or stagger) drops straight to armed: fade the swell.
      if (!summoning && wasSummoning && hero.berserk.phase === 'armed') cancelSpiritSummon();
      wasSummoning = summoning;
      // Meter reaches max while armed: ring the ready chime once per fill.
      const full = hero.berserk.phase === 'armed' && hero.berserk.meter >= COMBAT_TUNING.berserk.meterMax;
      if (full && !wasFull) playBerserkReady();
      wasFull = full;
      const ready = ritual.spiritReady();
      if (ready && !wasReady) playSpiritEmerge();
      wasReady = ready;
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
