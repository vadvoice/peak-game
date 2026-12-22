import * as THREE from 'three';
import { COMBAT_TUNING, CONFIG } from '@peak/game-config';
import type { Order } from '../ai/orders';
import { captureRestScale } from '../assets/loadGltf';
import { HitRecoil } from './hitRecoil';
import { Spring1D } from './springUtils';

export type DashVisualPhase = 'idle' | 'windup' | 'burst' | 'recover';
export type AirDashVisualPhase = 'idle' | 'burst' | 'recover';
export type StrikeVisualPhase = 'idle' | 'windup' | 'active' | 'recover';
export type StrikeSide = 'left' | 'right' | 'center';

export type ProceduralMotionInput = {
  speed: number;
  yawRate: number;
  grounded: boolean;
  sprinting: boolean;
  /** Squad formation pose; MainCharacter stays `'follow'` (locomotion only). */
  stance?: Order;
  /** Forward accel (m/s²) for tactile pitch. */
  accel?: number;
  /** Vertical velocity for apex hang / arm-adjacent stretch. */
  vy?: number;
};

export type ProceduralMotionOpts = {
  /** Main-hero tactile squash / pivot / apex / land bounce. */
  tactile?: boolean;
  /** Root origin to soles (m). Grounded squash then keeps the feet planted. */
  footOffsetM?: number;
};

export type ProceduralMotion = {
  visualRoot: THREE.Group;
  update: (dt: number, input: ProceduralMotionInput) => void;
  impulseJump: () => void;
  impulseLand: (impactSpeed?: number) => void;
  impulsePivot: () => void;
  impulseDoubleJump: () => void;
  impulseBark: () => void;
  impulseHop: () => void;
  /** Jolt along a blow (world XZ), then spring back. */
  impulseRecoil: (dirX: number, dirZ: number, yaw: number) => void;
  setDashOverlay: (phase: DashVisualPhase) => void;
  setAirDashOverlay: (phase: AirDashVisualPhase) => void;
  setJumpPlant: (on: boolean) => void;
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
  opts: ProceduralMotionOpts = {},
): ProceduralMotion {
  const cfg = CONFIG.juice.motion;
  const tactile = !!opts.tactile;
  const tcfg = CONFIG.player.tactile;
  const reduced = prefersReducedMotion();
  const squash = COMBAT_TUNING.juice.squash;
  const footOffset = opts.footOffsetM ?? 0;
  const squashY = new Spring1D(1, tcfg.landSpringHz * Math.PI * 2);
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
  const recoil = new HitRecoil();
  let clock = seed * 10;
  let turnDustCd = 0;
  let dustQueued: 0 | 1 | 2 = 0;
  let stanceY = 0;
  let stancePitch = 0;
  let hopLift = 0;
  let barkRecover = false;
  let wasSprinting = false;
  let airDashPhase: AirDashVisualPhase = 'idle';
  let jumpPlant = false;
  let plantDip = 0;
  let flipT = 0;
  let squashLive = false;
  let squashHold = 0;
  let footAnchor = 1;
  let pivotDipLeft = 0;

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

    let ax = 1;
    let ay = 1;
    let az = 1;
    let airPitch = 0;
    if (!reduced && airDashPhase === 'burst') {
      ax = tcfg.airDashStretch.x;
      ay = tcfg.airDashStretch.y;
      az = tcfg.airDashStretch.z;
      airPitch = tcfg.airDashPitch;
    } else if (!reduced && airDashPhase === 'recover') {
      ax = 1.04;
      ay = 0.96;
      az = 1.06;
      airPitch = tcfg.airDashPitch * 0.25;
    }

    const flip =
      !reduced && flipT > 0
        ? (1 - flipT / Math.max(1e-4, tcfg.doubleJumpFlipSec)) * Math.PI * 2
        : 0;

    const idlePose =
      dashPhase === 'idle' && airDashPhase === 'idle' && !striking;
    visualRoot.rotation.x = idlePose
      ? pitch + stancePitch + breath * 0.35 + flip
      : airDashPhase !== 'idle'
        ? airPitch + flip
        : dashPhase !== 'idle'
          ? dashPitch
          : strikePitch;
    visualRoot.rotation.y = reduced ? 0 : strikeYaw;
    visualRoot.rotation.z = idlePose ? roll : 0;
    const scaleY = sy * dy * ay * (1 - breath * 0.6);
    visualRoot.position.y =
      (idlePose ? bobY + hopLift + stanceY + plantDip : hopLift + plantDip) -
      footAnchor * footOffset * (1 - scaleY);
    recoil.apply(visualRoot);
    visualRoot.scale.set(
      restScale.x * sx * dx * ax * (1 + breath),
      restScale.y * scaleY,
      restScale.z * sz * dz * az * (1 + breath),
    );
  };

  const impulseToward = (x: number, y: number, z: number): void => {
    if (reduced) return;
    sx = x;
    sy = y;
    sz = z;
  };

  /** Volume-preserving deform: hold at `y`, then spring back to rest. */
  const impulseSquash = (y: number, holdSec: number): void => {
    if (reduced) return;
    const xz = 1 / Math.sqrt(y);
    impulseToward(xz, y, xz);
    squashY.snap(y);
    squashHold = holdSec;
    squashLive = true;
  };

  return {
    visualRoot,
    update(dt, input) {
      footAnchor = input.grounded ? 1 : expLerp(footAnchor, 0, cfg.damp, dt);
      clock += dt;
      turnDustCd = Math.max(0, turnDustCd - dt);
      pivotDipLeft = Math.max(0, pivotDipLeft - dt);
      flipT = Math.max(0, flipT - dt);
      const cmd = CONFIG.juice.command;
      if (squashLive && squashHold > 0) {
        squashHold -= dt;
      } else if (squashLive) {
        squashY.setTarget(1);
        sy = squashY.updateUnderdamped(dt, tcfg.landSpringDamp);
        if (Math.abs(sy - 1) < 0.004 && Math.abs(squashY.velocity) < 0.04) {
          sy = 1;
          squashLive = false;
        }
        sx = 1 / Math.sqrt(sy);
        sz = sx;
      } else {
        const recoverMs = barkRecover ? cmd.barkSquashMs : cfg.squashRecoverMs;
        const recover = recoverMs / 1000;
        const squashRate = recover > 1e-4 ? 1 / recover : 20;
        sx = expLerp(sx, 1, squashRate * 4, dt);
        sy = expLerp(sy, 1, squashRate * 4, dt);
        sz = expLerp(sz, 1, squashRate * 4, dt);
        if (Math.abs(sx - 1) < 0.002) sx = 1;
        if (Math.abs(sy - 1) < 0.002) sy = 1;
        if (Math.abs(sz - 1) < 0.002) sz = 1;
      }
      if (barkRecover && sx === 1 && sy === 1 && sz === 1) barkRecover = false;

      const plantTarget =
        !reduced && (jumpPlant || pivotDipLeft > 0)
          ? tcfg.jumpAnticipationY
          : 0;
      plantDip = expLerp(plantDip, plantTarget, cfg.damp * 1.8, dt);
      if (!jumpPlant && Math.abs(plantDip) < 0.002) plantDip = 0;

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
      recoil.update(dt);

      if (reduced) {
        pitch = 0;
        roll = 0;
        bobY = 0;
        sx = 1;
        sy = 1;
        sz = 1;
        strikePitch = 0;
        strikeYaw = 0;
        plantDip = 0;
        flipT = 0;
        applyPose();
        return;
      }

      const sprint = CONFIG.player.sprintSpeed;
      const speed01 = THREE.MathUtils.clamp(input.speed / Math.max(sprint, 1e-3), 0, 1);
      const accel = input.accel ?? 0;
      const vy = input.vy ?? 0;
      let targetPitch = input.grounded ? -speed01 * cfg.leanPitchMax : 0;
      if (tactile && input.grounded) {
        const accel01 = THREE.MathUtils.clamp(accel / 80, -1, 1);
        targetPitch -= Math.max(0, accel01) * tcfg.accelPitchMax;
      }
      if (tactile && !input.grounded && Math.abs(vy) < tcfg.apexVy) {
        targetPitch = 0;
        if (!squashLive) {
          sx = expLerp(sx, tcfg.apexStretch.x, cfg.damp, dt);
          sy = expLerp(sy, tcfg.apexStretch.y, cfg.damp, dt);
          sz = expLerp(sz, tcfg.apexStretch.z, cfg.damp, dt);
        }
      }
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
      barkRecover = false;
      jumpPlant = false;
      if (tactile) {
        impulseSquash(squash.stretchY, 0);
        return;
      }
      const j = cfg.jumpStretch;
      impulseToward(j.x, j.y, j.z);
    },
    impulseLand(impactSpeed) {
      barkRecover = false;
      if (tactile) {
        const impact = impactSpeed ?? tcfg.landImpactMin;
        const u = THREE.MathUtils.clamp(
          (impact - tcfg.landImpactMin) /
            Math.max(1e-3, tcfg.landImpactMax - tcfg.landImpactMin),
          0,
          1,
        );
        impulseSquash(
          THREE.MathUtils.lerp(squash.softLandY, squash.slamY, u),
          squash.holdSec * u,
        );
        return;
      }
      const l = cfg.landSquash;
      impulseToward(l.x, l.y, l.z);
    },
    impulsePivot() {
      if (reduced || !tactile) return;
      const p = tcfg.pivotSquash;
      barkRecover = false;
      squashLive = false;
      impulseToward(p.x, p.y, p.z);
      pivotDipLeft = tcfg.pivotDipMs / 1000;
    },
    impulseDoubleJump() {
      if (reduced) return;
      flipT = tcfg.doubleJumpFlipSec;
      barkRecover = false;
      jumpPlant = false;
      if (tactile) {
        impulseSquash(squash.stretchY, 0);
        return;
      }
      const j = cfg.jumpStretch;
      impulseToward(j.x, j.y, j.z);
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
    impulseRecoil(dirX, dirZ, yaw) {
      if (reduced) return;
      recoil.kick(dirX, dirZ, yaw);
      // Hitstop skips `update`, so show the jolt on the frozen frame too.
      recoil.apply(visualRoot);
    },
    setDashOverlay(phase) {
      dashPhase = phase;
      if (phase === 'idle' && !reduced) {
        visualRoot.rotation.x = pitch;
      }
      applyPose();
    },
    setAirDashOverlay(phase) {
      airDashPhase = phase;
      applyPose();
    },
    setJumpPlant(on) {
      jumpPlant = on;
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
      recoil.reset();
      turnDustCd = 0;
      dustQueued = 0;
      stanceY = 0;
      stancePitch = 0;
      hopLift = 0;
      barkRecover = false;
      wasSprinting = false;
      airDashPhase = 'idle';
      jumpPlant = false;
      plantDip = 0;
      flipT = 0;
      squashLive = false;
      footAnchor = 1;
      pivotDipLeft = 0;
      visualRoot.rotation.x = 0;
      visualRoot.rotation.y = 0;
      visualRoot.rotation.z = 0;
      visualRoot.position.set(0, 0, 0);
      visualRoot.scale.copy(restScale);
    },
  };
}
