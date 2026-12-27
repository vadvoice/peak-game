import * as THREE from 'three';
import { CONFIG, COMBAT_TUNING } from '@peak/game-config';
import type { BerserkPhase } from '../player/berserkState';
import { createBloodFx, type BloodStream } from './berserkBlood';
import { createGroundFlash, createRitualColumn, type GroundFlash, type RitualColumn } from './berserkGlow';
import { currentGroundDecals } from './groundDecals';

/**
 * Berserk summon ritual (Q), presentation only. Shares its look with the G kindling ritual
 * (helpVisuals.ts): embers spiral in, a sigil draws on the ground, a core grows. A blood drop
 * falls onto his head during the taunt raise, and the blood (berserkBlood.ts) sprays at the laugh
 * peak and on landing, drips during the raise, mists at the feet and splats the ground. The spirit
 * may rise once the drop lands (`spiritReady`). Timing and gameplay stay in berserkState.ts.
 *
 * The hero's pose comes from the BerserkTaunt clip (player/mainCharacterController.ts). This module
 * writes no bones: a procedural lean would fight the clip, so it was removed.
 *
 * Reduced motion: embers, drop and splash are hidden and blood keeps only the ground splats.
 * The sigil and core still fade in (static scale and opacity).
 */

export type BerserkRitual = {
  update(dt: number, phase: BerserkPhase): void;
  /** True once the blood has landed during a live summon. */
  spiritReady(): boolean;
  dispose(): void;
};

export type RitualHero = { mesh: THREE.Object3D };

const TAU = Math.PI * 2;
const EMBER_COLOR = 0xb01818;
const SIGIL_COLOR = 0xff4a2a;
const CORE_COLOR = 0xffb070;
const BLOOD_COLOR = 0x6e0606;
const SPLASH_COLOR = 0x8a0a0a;
const FLASH_COLOR = 0xffb070;
const FEET_DROP = CONFIG.player.capsuleHalfHeight + CONFIG.player.capsuleRadius;
// Fraction of headM where the spray leaves the body (chest, not the head).
const CHEST_FRAC = 0.6;
// Splash starts small and grows to splashRadiusM.
const SPLASH_START_M = 0.1;
const GROUND_LIFT_M = 0.02;

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const easeOutCubic = (t: number): number => 1 - (1 - t) ** 3;

export function createBerserkRitual(opts: { scene: THREE.Scene; hero: RitualHero }): BerserkRitual {
  const tune = COMBAT_TUNING.berserkRitual;
  const summonSec = COMBAT_TUNING.berserk.summonSec;
  const reduced =
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const { hero } = opts;

  const landAt = tune.dropStartSec + tune.dropFallSec;
  const blood = createBloodFx({ scene: opts.scene, reduced });
  const stream: BloodStream = { x: 0, y: 0, z: 0, drip: false };

  // Ground group: sigil, embers and core share one transform, placed at the hero's feet.
  const group = new THREE.Group();
  group.visible = false;
  opts.scene.add(group);

  const sigilGeo = new THREE.RingGeometry(0.94, 1, 64).rotateX(-Math.PI / 2);
  const sigilMat = new THREE.MeshBasicMaterial({
    color: SIGIL_COLOR,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const sigil = new THREE.Mesh(sigilGeo, sigilMat);
  sigil.position.y = GROUND_LIFT_M;
  sigil.raycast = () => {};
  sigil.userData.skipCameraCollision = true;

  const emberAngle = new Float32Array(tune.embersCount);
  const emberRadius = new Float32Array(tune.embersCount);
  for (let i = 0; i < tune.embersCount; i++) {
    // Golden-ratio jitter keeps the spread deterministic, as in helpVisuals.
    const jitter = (i * 0.618034) % 1;
    emberAngle[i] = (i / tune.embersCount) * TAU + jitter * 0.5;
    emberRadius[i] = tune.emberRingM * (0.65 + 0.35 * jitter);
  }
  const emberAttr = new THREE.BufferAttribute(new Float32Array(tune.embersCount * 3), 3);
  const emberGeo = new THREE.BufferGeometry();
  emberGeo.setAttribute('position', emberAttr);
  const emberMat = new THREE.PointsMaterial({
    color: EMBER_COLOR,
    size: 0.12,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const embers = new THREE.Points(emberGeo, emberMat);
  embers.frustumCulled = false;
  embers.raycast = () => {};
  embers.userData.skipCameraCollision = true;
  embers.visible = !reduced;

  const coreGeo = new THREE.SphereGeometry(1, 12, 8);
  const coreMat = new THREE.MeshBasicMaterial({
    color: CORE_COLOR,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const core = new THREE.Mesh(coreGeo, coreMat);
  core.position.y = tune.coreHeightM;
  core.raycast = () => {};
  core.userData.skipCameraCollision = true;

  group.add(sigil, embers, core);

  // Light column rising out of the sigil, and a ground flash at the landing (glow pieces in berserkGlow.ts).
  const column: RitualColumn = createRitualColumn(CORE_COLOR);
  group.add(column.sprite);
  const flash: GroundFlash = createGroundFlash(opts.scene, FLASH_COLOR);

  // Blood drop: one pooled ellipsoid falling onto the head, then a splash ring on landing.
  const dropGeo = new THREE.SphereGeometry(1, 10, 8);
  const dropMat = new THREE.MeshBasicMaterial({ color: BLOOD_COLOR });
  const drop = new THREE.Mesh(dropGeo, dropMat);
  drop.scale.set(tune.dropSizeM, tune.dropSizeM * 1.8, tune.dropSizeM);
  drop.raycast = () => {};
  drop.userData.skipCameraCollision = true;
  drop.visible = false;
  opts.scene.add(drop);

  const splashGeo = new THREE.RingGeometry(0.8, 1, 40).rotateX(-Math.PI / 2);
  const splashMat = new THREE.MeshBasicMaterial({
    color: SPLASH_COLOR,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const splash = new THREE.Mesh(splashGeo, splashMat);
  splash.raycast = () => {};
  splash.userData.skipCameraCollision = true;
  splash.visible = false;
  opts.scene.add(splash);

  let running = false;
  let t = 0;
  let sprayedLaugh = false;
  let sprayedLanding = false;

  const setEmbers = (p: number): void => {
    const arr = emberAttr.array as Float32Array;
    const n = tune.embersCount;
    for (let i = 0; i < n; i++) {
      // Each ember starts later than the one before (over the first half), as in helpVisuals.
      const e = clamp01((p - (i / n) * 0.5) / 0.5);
      const angle = emberAngle[i]! + e * tune.emberTurns * TAU;
      const r = emberRadius[i]! * (1 - e);
      arr[i * 3] = Math.cos(angle) * r;
      arr[i * 3 + 1] = tune.emberLiftM * e;
      arr[i * 3 + 2] = Math.sin(angle) * r;
    }
    emberAttr.needsUpdate = true;
    emberMat.opacity = 0.95 * p;
  };

  const hide = (): void => {
    column.hide();
    group.visible = false;
    drop.visible = false;
    splash.visible = false;
  };

  return {
    update(dt, phase) {
      if (phase === 'summoning' && !running) {
        running = true;
        t = 0;
        sprayedLaugh = false;
        sprayedLanding = false;
      }
      // Interrupted by a hit or death: drop the whole ritual at once. Blood already in the air fades out.
      if (running && phase === 'armed') {
        running = false;
        hide();
      }
      if (running) {
        t += dt;
        if (t > summonSec + tune.releaseSec) {
          running = false;
          hide();
        }
      }
      flash.update(dt);
      if (!running) {
        blood.update(dt, null);
        return;
      }

      const p = clamp01(t / summonSec);
      const feetY = hero.mesh.position.y - FEET_DROP;
      const hx = hero.mesh.position.x;
      const hz = hero.mesh.position.z;
      group.visible = true;
      group.position.set(hx, feetY, hz);
      const sigilSpin = reduced ? 0 : t * 0.6;
      sigil.rotation.y = sigilSpin;
      sigil.scale.setScalar(
        tune.sigilRadiusM * THREE.MathUtils.lerp(tune.sigilStartScale, 1, easeOutCubic(p)),
      );
      // The sigil pulses over the charge (static under reduced motion).
      const sigilPulse = reduced ? 1 : 0.8 + 0.2 * Math.sin(TAU * CONFIG.visualBerserk.ritualPulseHz * t);
      sigilMat.opacity = 0.8 * p * sigilPulse;
      setEmbers(p);
      core.scale.setScalar(tune.coreRadiusM * p);
      coreMat.opacity = 0.9 * p;
      column.update(p, t, reduced);

      // Blood drop: falls with gravity-like easing onto the head, then splashes. Hidden under reduced motion.
      const fall = clamp01((t - tune.dropStartSec) / tune.dropFallSec);
      if (!reduced && t >= tune.dropStartSec && fall < 1) {
        drop.visible = true;
        const top = feetY + tune.headM + tune.dropHeightM;
        drop.position.set(hx, THREE.MathUtils.lerp(top, feetY + tune.headM, fall * fall), hz);
      } else {
        drop.visible = false;
      }
      const sinceLand = t - landAt;
      if (!reduced && sinceLand >= 0 && sinceLand < tune.splashSec) {
        const s = sinceLand / tune.splashSec;
        splash.visible = true;
        splash.position.set(hx, feetY + tune.headM, hz);
        splash.scale.setScalar(THREE.MathUtils.lerp(SPLASH_START_M, tune.splashRadiusM, easeOutCubic(s)));
        splashMat.opacity = 1 - s;
      } else {
        splash.visible = false;
      }

      // Blood events: spray at the laugh peak (chest), spray and splats on landing (head, ground).
      if (!sprayedLaugh && t >= tune.sprayLaughSec) {
        sprayedLaugh = true;
        blood.spray(hx, feetY + tune.headM * CHEST_FRAC, hz);
      }
      if (!sprayedLanding && t >= landAt) {
        sprayedLanding = true;
        // Landing: a flash under the spirit's feet and a scorch mark (blood-pool decal pool, scaled up).
        if (!reduced) flash.trigger(hx, feetY, hz);
        currentGroundDecals()?.spawn(hx, hz, CONFIG.visualBerserk.scorchScale);
        blood.spray(hx, feetY + tune.headM, hz);
        blood.splats(hx, feetY + GROUND_LIFT_M, hz);
      }
      const streaming = t < summonSec;
      stream.x = hx;
      stream.y = feetY;
      stream.z = hz;
      stream.drip = t >= landAt;
      blood.update(dt, streaming ? stream : null);
    },
    spiritReady() {
      return running && t >= landAt;
    },
    dispose() {
      blood.dispose();
      column.dispose();
      flash.dispose();
      group.removeFromParent();
      drop.removeFromParent();
      splash.removeFromParent();
      sigilGeo.dispose();
      sigilMat.dispose();
      emberGeo.dispose();
      emberMat.dispose();
      coreGeo.dispose();
      coreMat.dispose();
      dropGeo.dispose();
      dropMat.dispose();
      splashGeo.dispose();
      splashMat.dispose();
    },
  };
}
