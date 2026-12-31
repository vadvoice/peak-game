import * as THREE from 'three';
import { COMBAT_TUNING, CONFIG } from '@peak/game-config';
import type { MainCharacter } from '../player/mainCharacterController';
import { heroHidden } from '../player/revengeState';
import { createRevengeMeter } from '../ui/revengeMeter';
import { hudState } from '../ui/hudState';
import { createRevengeAura } from './revengeAura';
import { createRevengeRitual } from './revengeRitual';
import { createRevengeSpirit } from './revengeSpirit';
import { createRevengeStrikeFx } from './revengeStrike';
import { createRevengeWeapon } from './revengeWeapon';
import { createRevengeWind } from './revengeWind';
import {
  cancelSpiritSummon,
  playRevengeReady,
  playSpiritEmerge,
  playSpiritRecall,
  playSpiritSlam,
  playSpiritStep,
  playSpiritStrike,
  playSpiritSummon,
} from '../audio/spiritSfx';

/**
 * Revenge presentation shared by every scene that hosts the hero (the lab). Owns the
 * planted saber, the aura, the summon ritual, the giant spirit, the wind burst at the slam, the
 * blade smear and the status line. Game rules stay in player/revengeState.ts and mainCharacterController.ts.
 */

export type RevengeFxDeps = {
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
  /** Ground height under (x, z): the planted saber and the summon seat on it. Optional: flat at y = 0 (lab pad). */
  groundY?: (x: number, z: number) => number;
};

export type RevengeFx = {
  /** Before the hero's syncMesh: saber plant/recall, aura, swing smears. */
  update(dt: number): void;
  /** After the hero's syncMesh: summon lean, wind charge and spirit pose. */
  updateAfterSync(dt: number): void;
  /** HUD status line. Call once per frame. */
  renderHud(): void;
  /** Camera framing weight 0..1: eases to 1 while revenge is on (summon through return), back to 0 after. */
  cameraWeight(dt: number): number;
};

export async function createRevengeFx(deps: RevengeFxDeps): Promise<RevengeFx> {
  const { scene, hero, dust } = deps;
  const tune = COMBAT_TUNING.revengeSpirit;
  const burstSec = CONFIG.visualRevenge.windBurstSec;
  const reduced =
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  /** Feet height of the hero mesh (its position is the capsule centre). */
  const feetY = (): number => hero.mesh.position.y - (CONFIG.player.capsuleHalfHeight + CONFIG.player.capsuleRadius);

  const blade = hero.weaponBlade();
  const socket = hero.mesh.getObjectByName('handslotr') ?? null;
  const weapon =
    blade && socket
      ? createRevengeWeapon({
          weapon: blade.weapon,
          blade,
          socket,
          scene,
          sampler: { sampleHeight: deps.groundY ?? (() => 0) },
        })
      : null;
  const aura = createRevengeAura({ hero: hero.mesh, scene });
  const ritual = createRevengeRitual({ scene, hero });
  const wind = createRevengeWind(scene);
  const smear = createRevengeStrikeFx(scene);
  const meter = createRevengeMeter(deps.app);

  // A missing spirit GLB must not kill the scene boot; the spirit is a visual extra.
  const spirit = await createRevengeSpirit({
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
      deps.screenKick?.(CONFIG.visualRevenge.strikeKick);
    },
    onFootfall: (x, y, z) => {
      playSpiritStep();
      dust.burst({ force: 'sprint', x, y, z, power: tune.footDustPower });
      deps.addTrauma(tune.footTrauma, 0, 1);
    },
  }).catch((err: unknown) => {
    console.warn('[revenge] spirit disabled:', err);
    return { update: () => {}, risen: () => false, dispose: () => {} };
  });

  let prevPhase = hero.revenge.phase;
  let camW = 0;
  let summonT = 0;
  let wasSummoning = false;
  let wasReady = false;
  let wasArmedReady = false;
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
    deps.screenKick?.(CONFIG.visualRevenge.strikeKick);
    burstT = reduced ? 0 : burstSec; // reduced motion: no bloom pulse
  };

  return {
    update(dt) {
      const phase = hero.revenge.phase;
      if (weapon) {
        if (prevPhase === 'summoning' && phase === 'planting') {
          const at = hero.revenge.plantedAt();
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

      aura.setActive(hero.revenge.active());
      aura.update(dt);
      smear.update(dt);
      wind.update(dt);

      if (burstT > 0) burstT = Math.max(0, burstT - dt);
      const pulse = burstSec > 0 ? burstT / burstSec : 0;
      if (pulse > 0 || lastPulse > 0) deps.bloomPulse?.(pulse);
      lastPulse = pulse;
    },
    updateAfterSync(dt) {
      summonT = hero.revenge.phase === 'summoning' ? summonT + dt : 0;
      if (hero.revenge.phase === 'summoning') {
        wind.charge(summonT / COMBAT_TUNING.revenge.summonSec, hero.mesh.position.x, feetY(), hero.mesh.position.z, reduced);
      }
      ritual.update(dt, hero.revenge.phase);
      // Sound cues on the transformation's edges: summon start, then the blood landing (spirit rises).
      const summoning = hero.revenge.phase === 'summoning';
      if (summoning && !wasSummoning) playSpiritSummon();
      // A summon cut short (hit or stagger) drops straight to armed: fade the swell.
      if (!summoning && wasSummoning && hero.revenge.phase === 'armed') cancelSpiritSummon();
      wasSummoning = summoning;
      // Armed and off cooldown: ring the ready chime once per cooldown clear.
      const armedReady = hero.revenge.phase === 'armed' && hero.revenge.cooldown <= 0;
      if (armedReady && !wasArmedReady) playRevengeReady();
      wasArmedReady = armedReady;
      const ready = ritual.spiritReady();
      if (ready && !wasReady) playSpiritEmerge();
      wasReady = ready;
      spirit.update(dt);
      // The spirit is the body from its full rise until the return starts. Visibility only: physics is untouched.
      hero.mesh.visible = !heroHidden(hero.revenge.phase, spirit.risen(), hero.downed);
    },
    cameraWeight(dt) {
      const target = hero.revenge.active() ? 1 : 0;
      camW += (target - camW) * (1 - Math.exp(-dt * CONFIG.visualRevenge.cameraEaseHz));
      return camW;
    },
    renderHud() {
      hudState.revenge.phase = hero.revenge.phase;
      hudState.revenge.cooldown = hero.revenge.cooldown;
      meter.render();
    },
  };
}
