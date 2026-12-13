import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import { captureRestScale } from '../assets/loadGltf';

export type DashVisualPhase = 'idle' | 'windup' | 'burst';

export type ProceduralMotionInput = {
  speed: number;
  yawRate: number;
  grounded: boolean;
  sprinting: boolean;
};

export type ProceduralMotion = {
  visualRoot: THREE.Group;
  update: (dt: number, input: ProceduralMotionInput) => void;
  impulseJump: () => void;
  impulseLand: () => void;
  setDashOverlay: (phase: DashVisualPhase) => void;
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
  let clock = seed * 10;
  let turnDustCd = 0;
  let dustQueued: 0 | 1 | 2 = 0;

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
    }

    const breath =
      reduced || dashPhase !== 'idle'
        ? 0
        : Math.sin(clock * Math.PI * 2 * breathHz + phase) * cfg.breathAmp;

    visualRoot.rotation.x = dashPhase === 'idle' ? pitch + breath * 0.35 : dashPitch;
    visualRoot.rotation.z = dashPhase === 'idle' ? roll : 0;
    visualRoot.position.y = dashPhase === 'idle' ? bobY : 0;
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
      const recover = cfg.squashRecoverMs / 1000;
      const squashRate = recover > 1e-4 ? 1 / recover : 20;
      sx = expLerp(sx, 1, squashRate * 4, dt);
      sy = expLerp(sy, 1, squashRate * 4, dt);
      sz = expLerp(sz, 1, squashRate * 4, dt);
      if (Math.abs(sx - 1) < 0.002) sx = 1;
      if (Math.abs(sy - 1) < 0.002) sy = 1;
      if (Math.abs(sz - 1) < 0.002) sz = 1;

      if (reduced) {
        pitch = 0;
        roll = 0;
        bobY = 0;
        sx = 1;
        sy = 1;
        sz = 1;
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

      applyPose();
    },
    impulseJump() {
      const j = cfg.jumpStretch;
      impulseToward(j.x, j.y, j.z);
    },
    impulseLand() {
      const l = cfg.landSquash;
      impulseToward(l.x, l.y, l.z);
    },
    setDashOverlay(phase) {
      dashPhase = phase;
      if (phase === 'idle' && !reduced) {
        visualRoot.rotation.x = pitch;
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
      turnDustCd = 0;
      dustQueued = 0;
      visualRoot.rotation.x = 0;
      visualRoot.rotation.z = 0;
      visualRoot.position.y = 0;
      visualRoot.scale.copy(restScale);
    },
  };
}
