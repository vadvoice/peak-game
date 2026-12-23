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
  /** Target pose for the next frames. `progress` 0..1 drives pickup bend, load lean, and the crank/traverse click phase. `dir` (-1, 0, 1) is the traverse turn sign. */
  set: (pose: CannonPose, progress: number, dir?: number) => void;
  /** Restore the mixer pose on every offset bone. Call before `mixer.update`. */
  undo: () => void;
  /** Capture the fresh mixer pose and apply eased offsets. Call after `mixer.update`. */
  lateUpdate: (dt: number) => void;
};

/** Offsets in radians. spine / chest / head lean with +X (forward is +Z); yaw turns the spine about Y; reach raises the arms forward, hug brings them in. */
export type Offsets = { spine: number; chest: number; head: number; yaw: number; reach: number; hug: number };

/** Locomotion gait for a cannon pose: carry walks on normal loco; push, pull and the rest use the crouch gait. */
export function cannonGait(pose: CannonPose): 'heavy' | null {
  return pose === 'none' || pose === 'pickup' || pose === 'carry' ? null : 'heavy';
}

/** Ease time constant: about 0.25 s to settle. */
const EASE_TAU = 0.08;

/** Cannon one-shot crossfade (s); the sword stays hidden for the same window after load. */
export const CANNON_BLEND_SEC = 0.12;
/** Aim lead-in (s): grip hold after load before the aim pose. */
export const CANNON_LEAD_IN_SEC = 0.25;
/** Flinch recoil (s): spine snaps back, then eases to rest. Timed here, not by the caller. */
export const CANNON_FLINCH_SEC = 0.3;

const _euler = new THREE.Euler();
const _offset = new THREE.Quaternion();

const ZERO: Offsets = { spine: 0, chest: 0, head: 0, yaw: 0, reach: 0, hug: 0 };

/** Target offsets for a pose, before the stoop scale. Writes into `out`. */
function targetFor(pose: CannonPose, progress: number, out: Offsets, dir: number): Offsets {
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
    case 'crank': {
      // One detent click per cycle: the lean is sharpest on the click and eases back before the next.
      const k = (1 - p) * (1 - p);
      out.spine = 0.25 * k;
      out.chest = 0.1 * k;
      out.head = -0.15 * k;
      out.reach = 0.45;
      out.hug = 0.15;
      return out;
    }
    case 'traverse': {
      // Hands low on the trail; the torso swings toward the turn and back over each click.
      out.spine = 0.2;
      out.chest = 0.05;
      out.head = -0.1;
      out.yaw = 0.2 * dir * Math.sin(Math.PI * p);
      out.reach = 0.15;
      out.hug = 0.1;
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
    case 'ram': {
      // Two-hand thrust: the push pose on a bell, so the hands drive out and come back.
      const bell = Math.sin(Math.PI * p);
      targetFor('push', 0, out, dir);
      out.spine *= bell;
      out.chest *= bell;
      out.head *= bell;
      out.reach *= bell;
      out.hug *= bell;
      return out;
    }
    case 'light':
      // Torch / match held out in one hand, close to the chest; the legs stay on loco.
      out.spine = 0.1;
      out.chest = 0.05;
      out.head = -0.1;
      out.reach = 0.3;
      out.hug = 0.1;
      return out;
    case 'flinch': {
      // `p` is the recoil clock 0..1 over CANNON_FLINCH_SEC: snap back, then ease to rest.
      const u = p < 0.25 ? p / 0.25 : Math.cos((Math.PI / 2) * ((p - 0.25) / 0.75));
      out.spine = -0.3 * u;
      out.chest = -0.1 * u;
      out.head = 0.15 * u;
      out.yaw = 0;
      out.reach = 0;
      out.hug = 0;
      return out;
    }
    default:
      return Object.assign(out, ZERO);
  }
}

/** Pure offsets for a pose (no ease, no stoop). Used by check-gait. */
export function poseOffsets(pose: CannonPose, progress: number, dir = 0): Offsets {
  return targetFor(pose, progress, { ...ZERO }, dir);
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
  /** Flinch clock (s); pinned at the end of the recoil except right after entering 'flinch'. */
  let flinchT = CANNON_FLINCH_SEC;
  let traverseDir = 0;
  let offsetsApplied = false;
  /** Eased current offsets (already stoop-scaled). */
  const cur: Offsets = { ...ZERO };
  const want: Offsets = { ...ZERO };
  const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

  const undo = (): void => {
    if (!offsetsApplied) return;
    for (const name of BONE_NAMES) {
      const slot = bones[name];
      if (slot) slot.bone.quaternion.copy(slot.mixerQuat);
    }
    offsetsApplied = false;
  };

  return {
    set(next, p, dir = 0) {
      // A flinch runs its own clock: it holds (ignoring other poses and re-triggers) until the clock ends.
      const flinching = pose === 'flinch' && flinchT < CANNON_FLINCH_SEC;
      if (next === 'flinch') {
        if (!flinching) flinchT = 0;
        pose = 'flinch';
        return;
      }
      if (flinching) return;
      pose = next;
      progress = clamp01(p);
      traverseDir = dir;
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
      if (flinchT < CANNON_FLINCH_SEC) flinchT += dt;
      const clock = pose === 'flinch' ? Math.min(1, flinchT / CANNON_FLINCH_SEC) : progress;
      targetFor(pose, clock, want, traverseDir);
      const k = dt > 0 ? 1 - Math.exp(-dt / EASE_TAU) : 0;
      cur.spine += (want.spine * stoop - cur.spine) * k;
      cur.chest += (want.chest * stoop - cur.chest) * k;
      cur.head += (want.head * stoop - cur.head) * k;
      cur.yaw += (want.yaw * stoop - cur.yaw) * k;
      cur.reach += (want.reach * stoop - cur.reach) * k;
      cur.hug += (want.hug * stoop - cur.hug) * k;

      const spine = bones.spine;
      const chest = bones.chest;
      const head = bones.head;
      const armL = bones.upperarml;
      const armR = bones.upperarmr;
      if (spine) applyLocalEuler(spine.bone, cur.spine, cur.yaw, 0);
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
