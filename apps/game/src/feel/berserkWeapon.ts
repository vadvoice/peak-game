import * as THREE from 'three';
import { COMBAT_TUNING } from '@peak/game-config';
import type { WeaponBlade } from '../units/weapon';
import type { HeightSampler } from '../world/types';

/**
 * Berserk saber plant / recall. Visual only: no state rules (those live in the
 * controller), no collider. Plant drives the blade tip into sampled ground with the
 * grip straight up; recall flies it back to the hand socket and restores its home local pose.
 */

const UP = new THREE.Vector3(0, 1, 0);
const _dir = new THREE.Vector3();
const _tip = new THREE.Vector3();
const _align = new THREE.Quaternion();

export type BerserkWeapon = {
  readonly phase: 'hand' | 'planting' | 'planted' | 'recalling';
  /** Call when Q plants. Only valid in 'hand'; otherwise a no-op. */
  plant(x: number, z: number, yawRad: number): void;
  /** Call when Q recalls. Only valid in 'planted'; otherwise a no-op. */
  recall(): void;
  update(dt: number): void;
  /** Planted base in world XZ, or null unless 'planting' or 'planted'. */
  plantedPosition(): { x: number; z: number } | null;
  /** Restore the saber to the socket and clear state. */
  dispose(): void;
};

const reducedMotion = (): boolean =>
  typeof window !== 'undefined' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function createBerserkWeapon(opts: {
  weapon: THREE.Object3D;
  blade: WeaponBlade;
  socket: THREE.Object3D;
  scene: THREE.Object3D;
  sampler: HeightSampler;
}): BerserkWeapon {
  const { weapon, blade, socket, scene, sampler } = opts;
  weapon.traverse((o) => {
    o.userData.skipCameraCollision = true;
  });

  // Home local pose, captured once; restored on every return to the socket.
  const homeMat = new THREE.Matrix4().compose(
    weapon.position,
    weapon.quaternion,
    weapon.scale,
  );
  const homePos = weapon.position.clone();
  const homeQuat = weapon.quaternion.clone();
  const homeScale = weapon.scale.clone();

  let phase: BerserkWeapon['phase'] = 'hand';
  let elapsed = 0;
  let plantX = 0;
  let plantZ = 0;

  // Reused per-frame scratch (no allocations in update).
  const fromPos = new THREE.Vector3();
  const fromQuat = new THREE.Quaternion();
  const fromScale = new THREE.Vector3();
  const toPos = new THREE.Vector3();
  const toQuat = new THREE.Quaternion();
  const toScale = new THREE.Vector3();
  const outPos = new THREE.Vector3();
  const outQuat = new THREE.Quaternion();
  const outScale = new THREE.Vector3();
  const mat = new THREE.Matrix4();
  const invScene = new THREE.Matrix4();

  /** Snapshot the weapon's current world pose into the `from` slots. */
  const snapshotFrom = (): void => {
    weapon.updateWorldMatrix(true, false);
    mat.copy(weapon.matrixWorld).decompose(fromPos, fromQuat, fromScale);
  };

  /** Write a world-space pose into the weapon's local transform under `scene`. */
  const setWorld = (
    pos: THREE.Vector3,
    quat: THREE.Quaternion,
    scale: THREE.Vector3,
  ): void => {
    scene.updateWorldMatrix(true, false);
    invScene.copy(scene.matrixWorld).invert();
    mat
      .compose(pos, quat, scale)
      .premultiply(invScene)
      .decompose(weapon.position, weapon.quaternion, weapon.scale);
  };

  /** Back on the socket with the home local pose. */
  const finishRecall = (): void => {
    weapon.removeFromParent();
    socket.add(weapon);
    weapon.position.copy(homePos);
    weapon.quaternion.copy(homeQuat);
    weapon.scale.copy(homeScale);
    phase = 'hand';
    elapsed = 0;
  };

  return {
    get phase() {
      return phase;
    },

    plant(x, z, yawRad) {
      if (phase !== 'hand') return;
      snapshotFrom();
      // Re-parent to the world-space scene, keeping the world pose we just read.
      weapon.removeFromParent();
      scene.add(weapon);
      plantX = x;
      plantZ = z;
      // Blade tip (farthest from the grip) on the ground, grip straight up, then yaw about world up.
      toQuat.setFromAxisAngle(UP, yawRad);
      _dir.subVectors(blade.gripLocal, blade.tipLocal).multiply(fromScale).normalize();
      _align.setFromUnitVectors(_dir, UP);
      toQuat.multiply(_align);
      _tip.copy(blade.tipLocal).multiply(fromScale).applyQuaternion(toQuat);
      toPos.set(x - _tip.x, sampler.sampleHeight(x, z) - _tip.y, z - _tip.z);
      elapsed = 0;
      if (reducedMotion()) {
        setWorld(toPos, toQuat, fromScale);
        phase = 'planted';
        return;
      }
      phase = 'planting';
    },

    recall() {
      if (phase !== 'planted') return;
      if (reducedMotion()) {
        finishRecall();
        return;
      }
      snapshotFrom();
      elapsed = 0;
      phase = 'recalling';
    },

    update(dt) {
      if (phase === 'planting') {
        elapsed += dt;
        const t = Math.min(1, elapsed / COMBAT_TUNING.berserk.plantSec);
        outPos.lerpVectors(fromPos, toPos, t);
        outQuat.slerpQuaternions(fromQuat, toQuat, t);
        setWorld(outPos, outQuat, fromScale);
        if (t >= 1) {
          phase = 'planted';
          elapsed = 0;
        }
      } else if (phase === 'recalling') {
        elapsed += dt;
        const t = Math.min(1, elapsed / COMBAT_TUNING.berserk.recallSec);
        if (t >= 1) {
          finishRecall();
          return;
        }
        // Target follows the hand each frame: the socket moves with the hero.
        socket.updateWorldMatrix(true, false);
        mat.multiplyMatrices(socket.matrixWorld, homeMat);
        mat.decompose(toPos, toQuat, toScale);
        outPos.lerpVectors(fromPos, toPos, t);
        outQuat.slerpQuaternions(fromQuat, toQuat, t);
        outScale.lerpVectors(fromScale, toScale, t);
        setWorld(outPos, outQuat, outScale);
      }
    },

    plantedPosition() {
      if (phase !== 'planting' && phase !== 'planted') return null;
      return { x: plantX, z: plantZ };
    },

    dispose() {
      if (phase !== 'hand') finishRecall();
      phase = 'hand';
    },
  };
}
