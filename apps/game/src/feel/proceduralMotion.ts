import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import type { Order } from '../ai/orders';
import { captureRestScale } from '../assets/loadGltf';

export type DashVisualPhase = 'idle' | 'windup' | 'burst' | 'recover';
export type StrikeVisualPhase = 'idle' | 'windup' | 'active' | 'recover';
export type StrikeSide = 'left' | 'right' | 'center';

export type ProceduralMotionInput = {
  speed: number;
  yawRate: number;
  grounded: boolean;
  sprinting: boolean;
  /** Squad formation pose; MainCharacter stays `'follow'` (locomotion only). */
  stance?: Order;
};

export type ProceduralMotion = {
  visualRoot: THREE.Group;
  update: (dt: number, input: ProceduralMotionInput) => void;
  impulseJump: () => void;
  impulseLand: () => void;
  impulseBark: () => void;
  impulseHop: () => void;
  impulseRecoil: () => void;
  setDashOverlay: (phase: DashVisualPhase) => void;
  setStrikeOverlay: (phase: StrikeVisualPhase, side?: StrikeSide) => void;
  /** 0, 1, or 2 puffs queued this tick (turn dust). */
  consumeDust: () => 0 | 1 | 2;
  reset: () => void;
};

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function expLerp(current: number, target: number, rate: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-rate * dt));
}

/**
 * Parent the fitted glTF under a unit-scale group. Juice writes this group
 * only; Rapier `mesh` stay upright and the mixer root keeps fitHeight scale.
 */
export function attachCharacterVisual(
  mesh: THREE.Group,
  gltfRoot: THREE.Object3D,
): { visualRoot: THREE.Group; restScale: THREE.Vector3 } {
  const visualRoot = new THREE.Group();
  visualRoot.name = 'visualRoot';
  visualRoot.add(gltfRoot);
  mesh.add(visualRoot);
  return { visualRoot, restScale: captureRestScale(visualRoot) };
}

export function createProceduralMotion(
  visualRoot: THREE.Group,
  restScale: THREE.Vector3,
  seed: number,
): ProceduralMotion {
  const cfg = CONFIG.juice.motion;
  const reduced = prefersReducedMotion();
  const phase = seed * Math.PI * 2;
  const breathHz = cfg.breathHz * (0.85 + (seed * 7) % 0.3);
  const bobHz = cfg.bobHz * (0.85 + (seed * 11) % 0.3);

  let pitch = 0;
  let roll = 0;
  let bobY = 0;
  let sx = 1;
  let sy = 1;
  let sz = 1;
  let dashPhase: DashVisualPhase = 'idle';
  let strikePhase: StrikeVisualPhase = 'idle';
  let strikeSide: StrikeSide = 'center';
  let strikePitch = 0;
  let strikeYaw = 0;
  let recoilZ = 0;
  let clock = seed * 10;
  let turnDustCd = 0;
  let dustQueued: 0 | 1 | 2 = 0;
  let stanceY = 0;
  let stancePitch = 0;
  let hopLift = 0;
  let barkRecover = false;
  let wasSprinting = false;

  const applyPose = (): void => {
    const dash = CONFIG.player.dash.stretch;
    let dx = 1;
    let dy = 1;
    let dz = 1;
    let dashPitch = 0;
    if (!reduced && dashPhase === 'windup') {
      dx = 1 + dash;
      dy = 1 - dash * 0.65;
      dz = 1 + dash;
      dashPitch = dash * 0.85;
    } else if (!reduced && dashPhase === 'burst') {
      dx = 1 - dash * 0.55;
      dy = 1 - dash * 0.65;
      dz = 1 + dash;
      dashPitch = -dash * 0.35;
    } else if (!reduced && dashPhase === 'recover') {
      dx = 1 + dash * 0.25;
      dy = 1 - dash * 0.2;
      dz = 1 + dash * 0.25;
      dashPitch = dash * 0.2;
    }

    const striking = strikePhase !== 'idle';
    const breath =
      reduced || dashPhase !== 'idle' || striking
        ? 0
        : Math.sin(clock * Math.PI * 2 * breathHz + phase) * cfg.breathAmp;

    const idlePose = dashPhase === 'idle' && !striking;
    visualRoot.rotation.x = idlePose
      ? pitch + stancePitch + breath * 0.35
      : dashPhase !== 'idle'
        ? dashPitch
        : strikePitch;
    visualRoot.rotation.y = reduced ? 0 : strikeYaw;
    visualRoot.rotation.z = idlePose ? roll : 0;
    visualRoot.position.y = idlePose ? bobY + hopLift + stanceY : hopLift;
    visualRoot.position.z = reduced ? 0 : recoilZ;
    visualRoot.scale.set(
      restScale.x * sx * dx * (1 + breath),
      restScale.y * sy * dy * (1 - breath * 0.6),
      restScale.z * sz * dz * (1 + breath),
    );
  };

  const impulseToward = (x: number, y: number, z: number): void => {
    if (reduced) return;
    sx = x;
    sy = y;
    sz = z;
  };

  return {
    visualRoot,
    update(dt, input) {
      clock += dt;
      turnDustCd = Math.max(0, turnDustCd - dt);
      const cmd = CONFIG.juice.command;
      const recoverMs = barkRecover ? cmd.barkSquashMs : cfg.squashRecoverMs;
      const recover = recoverMs / 1000;
      const squashRate = recover > 1e-4 ? 1 / recover : 20;
      sx = expLerp(sx, 1, squashRate * 4, dt);
      sy = expLerp(sy, 1, squashRate * 4, dt);
      sz = expLerp(sz, 1, squashRate * 4, dt);
      if (Math.abs(sx - 1) < 0.002) sx = 1;
      if (Math.abs(sy - 1) < 0.002) sy = 1;
      if (Math.abs(sz - 1) < 0.002) sz = 1;
      if (barkRecover && sx === 1 && sy === 1 && sz === 1) barkRecover = false;

      hopLift = expLerp(hopLift, 0, cfg.damp * 1.6, dt);
      if (Math.abs(hopLift) < 0.002) hopLift = 0;

      const stance = input.stance ?? 'follow';
      const targetStanceY = stance === 'hold' ? cmd.holdY : 0;
      const targetStancePitch =
        stance === 'hold'
          ? -cmd.holdPitch
          : stance === 'charge'
            ? -cmd.chargePitch
            : 0;
      stanceY = expLerp(stanceY, targetStanceY, cfg.damp, dt);
      stancePitch = expLerp(stancePitch, targetStancePitch, cfg.damp, dt);

      if (strikePhase === 'recover') {
        strikePitch = expLerp(strikePitch, 0, cfg.damp, dt);
        strikeYaw = expLerp(strikeYaw, 0, cfg.damp, dt);
        if (Math.abs(strikePitch) < 0.004 && Math.abs(strikeYaw) < 0.004) {
          strikePitch = 0;
          strikeYaw = 0;
          strikePhase = 'idle';
        }
      }
      recoilZ = expLerp(recoilZ, 0, cfg.damp * 1.4, dt);
      if (Math.abs(recoilZ) < 0.002) recoilZ = 0;

      if (reduced) {
        pitch = 0;
        roll = 0;
        bobY = 0;
        sx = 1;
        sy = 1;
        sz = 1;
        strikePitch = 0;
        strikeYaw = 0;
        recoilZ = 0;
        applyPose();
        return;
      }

      const sprint = CONFIG.player.sprintSpeed;
      const speed01 = THREE.MathUtils.clamp(input.speed / Math.max(sprint, 1e-3), 0, 1);
      const targetPitch = input.grounded ? -speed01 * cfg.leanPitchMax : 0;
      const bank01 = THREE.MathUtils.clamp(
        input.yawRate / Math.max(cfg.yawRateRef, 1e-3),
        -1,
        1,
      );
      const targetRoll = input.grounded ? -bank01 * cfg.bankRollMax : 0;
      pitch = expLerp(pitch, targetPitch, cfg.damp, dt);
      roll = expLerp(roll, targetRoll, cfg.damp, dt);

      const bob =
        input.grounded && input.speed > 0.45
          ? Math.sin(clock * Math.PI * 2 * bobHz + phase) *
            cfg.bobAmp *
            speed01
          : 0;
      bobY = expLerp(bobY, bob, cfg.damp, dt);

      if (
        input.grounded &&
        input.sprinting &&
        Math.abs(input.yawRate) >= cfg.turnYawRate &&
        turnDustCd <= 0
      ) {
        dustQueued = 1;
        turnDustCd = cfg.turnDustCooldownMs / 1000;
      }

      if (
        stance === 'charge' &&
        input.grounded &&
        input.sprinting &&
        !wasSprinting
      ) {
        dustQueued = dustQueued === 0 ? 1 : dustQueued;
      }
      wasSprinting = input.sprinting;

      applyPose();
    },
    impulseJump() {
      const j = cfg.jumpStretch;
      barkRecover = false;
      impulseToward(j.x, j.y, j.z);
    },
    impulseLand() {
      const l = cfg.landSquash;
      barkRecover = false;
      impulseToward(l.x, l.y, l.z);
    },
    impulseBark() {
      if (reduced) return;
      const cmd = CONFIG.juice.command;
      barkRecover = true;
      impulseToward(cmd.barkSquashXZ, cmd.barkStretchY, cmd.barkSquashXZ);
    },
    impulseHop() {
      if (reduced) return;
      const cmd = CONFIG.juice.command;
      barkRecover = false;
      impulseToward(cmd.hopSquashXZ, cmd.hopStretchY, cmd.hopSquashXZ);
      hopLift = cmd.hopLift;
    },
    impulseRecoil() {
      if (reduced) return;
      recoilZ = -0.14;
    },
    setDashOverlay(phase) {
      dashPhase = phase;
      if (phase === 'idle' && !reduced) {
        visualRoot.rotation.x = pitch;
      }
      applyPose();
    },
    setStrikeOverlay(phase, side) {
      strikePhase = phase;
      if (side) strikeSide = side;
      if (reduced) {
        strikePitch = 0;
        strikeYaw = 0;
        applyPose();
        return;
      }
      const yawSign =
        strikeSide === 'left' ? -1 : strikeSide === 'right' ? 1 : 0;
      if (phase === 'windup') {
        strikePitch = strikeSide === 'center' ? 0.28 : 0.22;
        strikeYaw = yawSign * 0.22 + (strikeSide === 'center' ? 0 : -0.05 * yawSign);
      } else if (phase === 'active') {
        strikePitch = strikeSide === 'center' ? -0.32 : -0.26;
        strikeYaw = yawSign * 0.3;
      } else if (phase === 'recover') {
        // Fight-tips overshoot: push past active lean, then damp to idle.
        const o = cfg.strikeRecoverOvershoot;
        strikePitch *= o;
        strikeYaw *= o;
      } else if (phase === 'idle') {
        strikeSide = 'center';
      }
      applyPose();
    },
    consumeDust() {
      const n = dustQueued;
      dustQueued = 0;
      return n;
    },
    reset() {
      pitch = 0;
      roll = 0;
      bobY = 0;
      sx = 1;
      sy = 1;
      sz = 1;
      dashPhase = 'idle';
      strikePhase = 'idle';
      strikeSide = 'center';
      strikePitch = 0;
      strikeYaw = 0;
      recoilZ = 0;
      turnDustCd = 0;
      dustQueued = 0;
      stanceY = 0;
      stancePitch = 0;
      hopLift = 0;
      barkRecover = false;
      wasSprinting = false;
      visualRoot.rotation.x = 0;
      visualRoot.rotation.y = 0;
      visualRoot.rotation.z = 0;
      visualRoot.position.y = 0;
      visualRoot.position.z = 0;
      visualRoot.scale.copy(restScale);
    },
  };
}
