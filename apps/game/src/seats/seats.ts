import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import { worldVisibleBounds } from '../world/seatBounds';
import type { SeatCandidate } from './seatHold';

/** A chair or stool the hero can sit on. `alive` goes false once it breaks. */
export type SeatKind = 'chair' | 'stool';
export type SeatSource = { kind: SeatKind; root: THREE.Object3D; readonly alive: boolean };

const _box = new THREE.Box3();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _front = new THREE.Vector3();

/** Sit pose and prompt height, read live: a blast can slide the prop. Chair and stool face local +z. */
export function seatCandidate(seat: SeatSource): SeatCandidate {
  seat.root.updateWorldMatrix(true, false);
  seat.root.getWorldPosition(_pos);
  seat.root.getWorldQuaternion(_quat);
  _front.set(0, 0, 1).applyQuaternion(_quat);
  worldVisibleBounds(seat.root, _box);
  const tune = CONFIG.seat[seat.kind];
  const floorY = _box.min.y;
  // The mesh origin is the capsule centre, so the feet sit one half-body below it.
  const bodyCentreM = CONFIG.player.capsuleHalfHeight + CONFIG.player.capsuleRadius;
  return {
    pose: {
      x: _pos.x + _front.x * tune.forwardM,
      y: floorY + tune.liftM + bodyCentreM,
      z: _pos.z + _front.z * tune.forwardM,
      yaw: Math.atan2(_front.x, _front.z),
    },
    tipY: floorY + CONFIG.visualSupport.interactTooltip.seatM,
  };
}
