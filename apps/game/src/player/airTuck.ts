import * as THREE from 'three';
import { COMBAT_TUNING } from '@peak/game-config';
import { Spring1D } from '../feel/springUtils';

/**
 * Air tuck for stunts: spine and legs fold in while the hero is airborne on a flip, then an
 * underdamped spring carries the fold past rest on landing (the bounce).
 *
 * Same contract as heavyPose: call `undo()` before `mixer.update`, `lateUpdate(dt)` after.
 * Bone names are GLTF-sanitised (`upperleg.l` loads as `upperlegl`). Offsets are local X
 * rotations; forward lean is +X on spine and thigh, knee bends with -X on the shin.
 */

type Part = { name: string; rad: number };
type Slot = { bone: THREE.Object3D; mixer: THREE.Quaternion; rad: number };

export type AirTuck = {
  /** 1 = fully tucked (airborne on a stunt), 0 = rest. */
  setTarget: (target: number) => void;
  /** Restore the mixer pose on every tucked bone. Call before `mixer.update`. */
  undo: () => void;
  /** Snapshot the fresh mixer pose and apply the spring's current fold. Call after `mixer.update`. */
  lateUpdate: (dt: number) => void;
  /** Current fold (may overshoot past 0 right after landing). */
  amount: () => number;
};

const _euler = new THREE.Euler();
const _offset = new THREE.Quaternion();

export function createAirTuck(characterRoot: THREE.Object3D): AirTuck {
  const t = COMBAT_TUNING.airTuck;
  const parts: Part[] = [
    { name: 'spine', rad: t.spineRad },
    { name: 'chest', rad: t.chestRad },
    { name: 'upperlegl', rad: t.thighRad },
    { name: 'upperlegr', rad: t.thighRad },
    { name: 'lowerlegl', rad: -t.kneeRad },
    { name: 'lowerlegr', rad: -t.kneeRad },
  ];
  const slots: Slot[] = [];
  for (const p of parts) {
    const bone = characterRoot.getObjectByName(p.name);
    if (bone) slots.push({ bone, mixer: new THREE.Quaternion(), rad: p.rad });
  }

  const spring = new Spring1D(0, t.omega);
  let applied = false;

  const undo = (): void => {
    if (!applied) return;
    for (const s of slots) s.bone.quaternion.copy(s.mixer);
    applied = false;
  };

  return {
    setTarget(target) {
      spring.setTarget(target);
    },
    undo,
    lateUpdate(dt) {
      const amount = spring.updateUnderdamped(dt, t.zeta);
      if (Math.abs(amount) < 1e-4) return;
      for (const s of slots) {
        s.mixer.copy(s.bone.quaternion);
        _euler.set(s.rad * amount, 0, 0);
        _offset.setFromEuler(_euler);
        s.bone.quaternion.multiply(_offset);
      }
      applied = true;
    },
    amount: () => spring.value,
  };
}
