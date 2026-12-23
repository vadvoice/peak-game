import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import type { CannonPose } from '../lab/destruction/cannonContract';

/**
 * Torso and arm layer for the lab cannon poses (carry, load, push, pull, grip, pickup).
 *
 * Call `undo()` before `mixer.update`, then `lateUpdate(dt)` after. The controller wraps the
 * animator so this runs in that order. Offsets are local Euler on KayKit Rig_Medium bones;
 * legs are not touched (no leg IK, so the hips never lower here).
 */

const BONE_NAMES = ['spine', 'chest', 'head', 'upperarml', 'upperarmr'] as const;
type BoneName = (typeof BONE_NAMES)[number];

type BoneSlot = {
  bone: THREE.Object3D;
  mixerQuat: THREE.Quaternion;
  appliedQuat: THREE.Quaternion;
};

export type HeavyPose = {
  /** Target pose for the next frames. `progress` 0..1 drives pickup bend and load lean. */
  set: (pose: CannonPose, progress: number) => void;
  /** Restore the mixer pose on every offset bone. Call before `mixer.update`. */
  undo: () => void;
  /** Capture the fresh mixer pose and apply eased offsets. Call after `mixer.update`. */
  lateUpdate: (dt: number) => void;
};

/** Offsets in radians. spine / chest / head lean with +X (forward is +Z); reach raises the arms forward, hug brings them in. */
type Offsets = { spine: number; chest: number; head: number; reach: number; hug: number };

/** Ease time constant: about 0.25 s to settle. */
const EASE_TAU = 0.08;

const _euler = new THREE.Euler();
const _offset = new THREE.Quaternion();

const ZERO: Offsets = { spine: 0, chest: 0, head: 0, reach: 0, hug: 0 };

/** Target offsets for a pose, before the stoop scale. Writes into `out`. */
function targetFor(pose: CannonPose, progress: number, out: Offsets): Offsets {
  const p = progress;
  switch (pose) {
    case 'pickup': {
      // Bend down to the pile and back up: follows the progress of the bend.
      const bell = Math.sin(Math.PI * p);
      out.spine = 0.6 * bell;
      out.chest = 0.2 * bell;
      out.head = -0.3 * bell;
      out.reach = 0.3 * bell;
      out.hug = 0;
      return out;
    }
    case 'carry':
      out.spine = 0.25;
      out.chest = 0.15;
      out.head = -0.25;
      out.reach = 0.5;
      out.hug = 0.2;
      return out;
    case 'load':
      out.spine = 0.1 + 0.3 * p;
      out.chest = 0.1 * p;
      out.head = -0.2 * p;
      out.reach = 0.4 + 0.2 * p;
      out.hug = 0.1;
      return out;
    case 'push':
      out.spine = 0.45;
      out.chest = 0;
      out.head = -0.35;
      out.reach = 0.4;
      out.hug = 0;
      return out;
    case 'pull':
      out.spine = -0.15;
      out.chest = 0;
      out.head = 0.15;
      out.reach = 0.35;
      out.hug = 0;
      return out;
    case 'grip':
      out.spine = 0.2;
      out.chest = 0;
      out.head = 0;
      out.reach = 0.35;
      out.hug = 0;
      return out;
    default:
      return Object.assign(out, ZERO);
  }
}

function applyLocalEuler(bone: THREE.Object3D, x: number, y: number, z: number): void {
  _euler.set(x, y, z, 'XYZ');
  _offset.setFromEuler(_euler);
  bone.quaternion.multiply(_offset);
}

function quatNear(a: THREE.Quaternion, b: THREE.Quaternion): boolean {
  return (
    Math.abs(a.x - b.x) < 1e-5 &&
    Math.abs(a.y - b.y) < 1e-5 &&
    Math.abs(a.z - b.z) < 1e-5 &&
    Math.abs(a.w - b.w) < 1e-5
  );
}

export function createHeavyPose(characterRoot: THREE.Object3D): HeavyPose {
  const bones = {} as Record<BoneName, BoneSlot | null>;
  for (const name of BONE_NAMES) {
    const found = characterRoot.getObjectByName(name);
    bones[name] = found
      ? {
          bone: found,
          mixerQuat: new THREE.Quaternion(),
          appliedQuat: new THREE.Quaternion(),
        }
      : null;
  }

  let pose: CannonPose = 'none';
  let progress = 0;
  let offsetsApplied = false;
  /** Eased current offsets (already stoop-scaled). */
  const cur: Offsets = { ...ZERO };
  const want: Offsets = { ...ZERO };

  const undo = (): void => {
    if (!offsetsApplied) return;
    for (const name of BONE_NAMES) {
      const slot = bones[name];
      if (slot) slot.bone.quaternion.copy(slot.mixerQuat);
    }
    offsetsApplied = false;
  };

  return {
    set(next, p) {
      pose = next;
      progress = Math.min(1, Math.max(0, p));
    },
    undo,
    lateUpdate(dt) {
      // Undo is normally already done; this guards a missed call so offsets never compound.
      for (const name of BONE_NAMES) {
        const slot = bones[name];
        if (!slot) continue;
        if (offsetsApplied && quatNear(slot.bone.quaternion, slot.appliedQuat)) {
          slot.bone.quaternion.copy(slot.mixerQuat);
        }
        slot.mixerQuat.copy(slot.bone.quaternion);
      }
      offsetsApplied = false;

      const stoop = CONFIG.cannon.stoop;
      targetFor(pose, progress, want);
      const k = dt > 0 ? 1 - Math.exp(-dt / EASE_TAU) : 0;
      cur.spine += (want.spine * stoop - cur.spine) * k;
      cur.chest += (want.chest * stoop - cur.chest) * k;
      cur.head += (want.head * stoop - cur.head) * k;
      cur.reach += (want.reach * stoop - cur.reach) * k;
      cur.hug += (want.hug * stoop - cur.hug) * k;

      const spine = bones.spine;
      const chest = bones.chest;
      const head = bones.head;
      const armL = bones.upperarml;
      const armR = bones.upperarmr;
      if (spine) applyLocalEuler(spine.bone, cur.spine, 0, 0);
      if (chest) applyLocalEuler(chest.bone, cur.chest, 0, 0);
      if (head) applyLocalEuler(head.bone, cur.head, 0, 0);
      if (armL) applyLocalEuler(armL.bone, -cur.reach, 0, -cur.hug);
      if (armR) applyLocalEuler(armR.bone, -cur.reach, 0, cur.hug);

      for (const name of BONE_NAMES) {
        const slot = bones[name];
        if (slot) slot.appliedQuat.copy(slot.bone.quaternion);
      }
      offsetsApplied = true;
    },
  };
}
