import * as THREE from 'three';
import { COMBAT_TUNING, CONFIG } from '@peak/game-config';
import { Spring1D, Spring3D } from '../feel/springUtils';
import type { LocoFeelSample } from './StylizedLocomotionController';

/**
 * Post-mixer KayKit bone layer for the main hero.
 *
 * Call `undo()` before `mixer.update`, then `lateUpdate` after.
 * Combo melee offsets win while a swing is live — skip this layer then.
 *
 * KayKit Rig_Medium names: chest, head, upperarml, upperarmr.
 */

const BONE_NAMES = ['chest', 'head', 'upperarml', 'upperarmr'] as const;
type BoneName = (typeof BONE_NAMES)[number];

type BoneSlot = {
  bone: THREE.Object3D;
  mixerQuat: THREE.Quaternion;
  appliedQuat: THREE.Quaternion;
};

const _euler = new THREE.Euler();
const _offset = new THREE.Quaternion();

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function cacheBone(root: THREE.Object3D, name: BoneName): BoneSlot | null {
  const found = root.getObjectByName(name);
  if (!found) return null;
  return {
    bone: found,
    mixerQuat: new THREE.Quaternion(),
    appliedQuat: new THREE.Quaternion(),
  };
}

function quatNear(a: THREE.Quaternion, b: THREE.Quaternion): boolean {
  return (
    Math.abs(a.x - b.x) < 1e-5 &&
    Math.abs(a.y - b.y) < 1e-5 &&
    Math.abs(a.z - b.z) < 1e-5 &&
    Math.abs(a.w - b.w) < 1e-5
  );
}

function applyLocalEuler(
  bone: THREE.Object3D,
  x: number,
  y: number,
  z: number,
): void {
  _euler.set(x, y, z, 'XYZ');
  _offset.setFromEuler(_euler);
  bone.quaternion.multiply(_offset);
}

function hzToOmega(hz: number): number {
  return Math.max(1, hz) * Math.PI * 2;
}

export type ClaySpringRig = {
  undo: () => void;
  lateUpdate: (dt: number, sample: LocoFeelSample, comboLive: boolean) => void;
  reset: () => void;
};

/** Above this step the under-damped spring would overshoot into noise. */
const MAX_SPRING_DT = 1 / 30;

export function createClaySpringRig(
  characterRoot: THREE.Object3D,
  /** Flip rate (rad/s, pitch / yaw / roll) the torso trails behind. */
  spinRate: Readonly<THREE.Vector3>,
): ClaySpringRig {
  const cfg = CONFIG.player.tactile;
  const follow = COMBAT_TUNING.juice.followThrough;
  const reduced = prefersReducedMotion();
  const bones: Record<BoneName, BoneSlot | null> = {
    chest: cacheBone(characterRoot, 'chest'),
    head: cacheBone(characterRoot, 'head'),
    upperarml: cacheBone(characterRoot, 'upperarml'),
    upperarmr: cacheBone(characterRoot, 'upperarmr'),
  };
  const headLag = new Spring3D(0, 0, 0, hzToOmega(cfg.headSpringHz));
  const lagX = new Spring1D(0, hzToOmega(follow.springHz));
  const lagY = new Spring1D(0, hzToOmega(follow.springHz));
  const lagZ = new Spring1D(0, hzToOmega(follow.springHz));
  const trail = (spring: Spring1D, rate: number, dt: number): number => {
    const u = THREE.MathUtils.clamp(rate / follow.fullSpinRate, -1, 1);
    spring.setTarget(-u * follow.maxRad);
    return spring.updateUnderdamped(
      Math.min(dt, MAX_SPRING_DT),
      follow.damping,
    );
  };
  let offsetsApplied = false;
  let prevVy = 0;
  let leadYaw = 0;
  let leadPitch = 0;
  let armSplay = 0;

  const undo = (): void => {
    if (!offsetsApplied) return;
    for (const name of BONE_NAMES) {
      const slot = bones[name];
      if (!slot) continue;
      slot.bone.quaternion.copy(slot.mixerQuat);
    }
    offsetsApplied = false;
  };

  const captureMixerPose = (): void => {
    for (const name of BONE_NAMES) {
      const slot = bones[name];
      if (!slot) continue;
      if (offsetsApplied && quatNear(slot.bone.quaternion, slot.appliedQuat)) {
        slot.bone.quaternion.copy(slot.mixerQuat);
      }
      slot.mixerQuat.copy(slot.bone.quaternion);
    }
    offsetsApplied = false;
  };

  return {
    undo,
    lateUpdate(dt, sample, comboLive) {
      captureMixerPose();
      if (reduced || comboLive || dt < 0) return;
      const step = dt > 0 ? dt : 0;

      const fx = Math.sin(sample.yaw);
      const fz = Math.cos(sample.yaw);
      const moveLen = Math.hypot(sample.moveDirX, sample.moveDirZ);
      let targetLead = 0;
      if (moveLen > 0.2 && sample.grounded) {
        const cross = fx * sample.moveDirZ - fz * sample.moveDirX;
        const dot = fx * sample.moveDirX + fz * sample.moveDirZ;
        targetLead = THREE.MathUtils.clamp(
          Math.atan2(cross, dot),
          -cfg.boneLeadRad,
          cfg.boneLeadRad,
        );
      }
      const leadRate = 1 - Math.exp(-14 * step);
      leadYaw += (targetLead - leadYaw) * leadRate;
      const pitchTarget = sample.grounded
        ? THREE.MathUtils.clamp(sample.accel / 80, -1, 1) * 0.08
        : 0;
      leadPitch += (pitchTarget - leadPitch) * leadRate;

      const vyKick = sample.launched ? -0.12 : sample.landed ? 0.1 : 0;
      const vyDelta = sample.vy - prevVy;
      prevVy = sample.vy;
      headLag.setTarget(
        -vyDelta * 0.012 + vyKick,
        leadPitch * 0.6,
        -leadYaw * 0.45,
      );
      headLag.update(step);

      const down = !sample.grounded ? Math.max(0, -sample.vy) : 0;
      const splayTarget =
        THREE.MathUtils.clamp(down / 12, 0, 1) * cfg.armSplayMax;
      armSplay += (splayTarget - armSplay) * leadRate;

      const twistX = trail(lagX, spinRate.x, step);
      const twistY = trail(lagY, spinRate.y, step);
      const twistZ = trail(lagZ, spinRate.z, step);

      const chest = bones.chest;
      const head = bones.head;
      const armL = bones.upperarml;
      const armR = bones.upperarmr;
      if (chest) {
        applyLocalEuler(
          chest.bone,
          leadPitch + twistX,
          leadYaw + twistY,
          twistZ,
        );
      }
      if (head) {
        applyLocalEuler(
          head.bone,
          headLag.value.x + twistX * follow.headMul,
          leadYaw * 1.15 + headLag.value.y + twistY * follow.headMul,
          headLag.value.z + twistZ * follow.headMul,
        );
      }
      if (armL) applyLocalEuler(armL.bone, -armSplay, 0, armSplay * 0.35);
      if (armR) applyLocalEuler(armR.bone, -armSplay, 0, -armSplay * 0.35);

      for (const name of BONE_NAMES) {
        const slot = bones[name];
        if (!slot) continue;
        slot.appliedQuat.copy(slot.bone.quaternion);
      }
      offsetsApplied = true;
    },
    reset() {
      undo();
      headLag.snap(0, 0, 0);
      lagX.snap(0);
      lagY.snap(0);
      lagZ.snap(0);
      prevVy = 0;
      leadYaw = 0;
      leadPitch = 0;
      armSplay = 0;
    },
  };
}
