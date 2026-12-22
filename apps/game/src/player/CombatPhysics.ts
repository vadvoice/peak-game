import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import {
  COMBAT_TUNING,
  CONFIG,
  type ComboMove,
} from '@peak/game-config';

/**
 * Hopak movement. The hero is a kinematic body, so lunges and launches are
 * displacements/velocities fed to the character controller, which keeps wall
 * and ground collision. Flips only ever touch `visualRoot`.
 */
export type CombatPhysics = {
  begin: (move: ComboMove, localX: number, localZ: number) => void;
  /** Move over: restore ground snap; any unfinished flip eases upright. */
  end: () => void;
  /** Metres to travel this tick along the move direction. */
  lunge: (move: ComboMove, prevU: number, u: number) => number;
  /** Clamp into the hover band when an air attack starts. */
  hoverEntryVy: (vy: number) => number;
  /** An air kick connected: extend the float past the strike. */
  stall: () => void;
  /** True while the move floats at reduced gravity. */
  hovering: (move: ComboMove | null, u: number) => boolean;
  /**
   * Layer flip + bank on `visualRoot`. Call right after
   * `ProceduralMotion.update`, which rewrites the root pose every tick.
   */
  applyStunt: (
    dt: number,
    move: ComboMove | null,
    u: number,
    yawRate: number,
  ) => void;
  /** Live flip rate (rad/s) as pitch / yaw / roll. One reused instance. */
  readonly spinRate: Readonly<THREE.Vector3>;
  reset: () => void;
};

const TAU = Math.PI * 2;
/** x = pitch, y = yaw, z = roll. */
const _angles = new THREE.Vector3();
const _euler = new THREE.Euler();
const _quat = new THREE.Quaternion();

/** Same orientation, nearest to zero. */
function wrap(a: number): number {
  return a - TAU * Math.round(a / TAU);
}

function phase(u: number, from: number, to: number): number {
  return THREE.MathUtils.clamp((u - from) / (to - from), 0, 1);
}

function lungeEase(move: ComboMove, u: number): number {
  const p = phase(u, move.anticipationEnd, move.strikeEnd);
  return 1 - Math.pow(1 - p, COMBAT_TUNING.lungeEaseK);
}

export function createCombatPhysics(
  controller: RAPIER.KinematicCharacterController,
  visualRoot: THREE.Object3D,
  reducedMotion: boolean,
): CombatPhysics {
  const spin = new THREE.Vector3();
  const current = new THREE.Vector3();
  const settle = new THREE.Vector3();
  const spinRate = new THREE.Vector3();
  let bank = 0;
  let snapOn = true;
  let stallLeft = 0;

  const setSnap = (on: boolean): void => {
    if (on === snapOn) return;
    snapOn = on;
    if (on) controller.enableSnapToGround(CONFIG.physics.snapToGround);
    else controller.disableSnapToGround();
  };

  /** Hand the live flip angle to the decaying residual. */
  const release = (): void => {
    settle.add(current);
    settle.set(wrap(settle.x), wrap(settle.y), wrap(settle.z));
    current.set(0, 0, 0);
    spin.set(0, 0, 0);
  };

  return {
    spinRate,
    begin(move, localX, localZ) {
      release();
      setSnap(move.state !== 'AIR_COMBO' && move.state !== 'LAUNCHER');
      const stunt = move.stunt;
      if (!stunt || reducedMotion) return;
      const angle = stunt.turns * TAU;
      if (move.state === 'VAULT') {
        // Tumble toward travel: +pitch tips the head to +Z, -roll to +X.
        if (Math.abs(localZ) >= Math.abs(localX)) {
          spin.x = localZ < 0 ? -angle : angle;
        } else {
          spin.z = localX > 0 ? -angle : angle;
        }
      } else if (stunt.axis === 'pitch') spin.x = angle;
      else if (stunt.axis === 'yaw') spin.y = angle;
      else spin.z = angle;
    },
    end() {
      release();
      setSnap(true);
    },
    lunge(move, prevU, u) {
      return move.lungeM * (lungeEase(move, u) - lungeEase(move, prevU));
    },
    hoverEntryVy(vy) {
      return THREE.MathUtils.clamp(
        vy,
        COMBAT_TUNING.hoverVyMin,
        COMBAT_TUNING.hoverVyMax,
      );
    },
    stall() {
      stallLeft = COMBAT_TUNING.hoverStallSec;
    },
    hovering(move, u) {
      if (move?.state !== 'AIR_COMBO') return false;
      if (move.slam) return u < move.anticipationEnd;
      // A whiff drops out of the float once the kick is spent.
      return stallLeft > 0 || u < (move.hit?.activeWindow[1] ?? 0);
    },
    applyStunt(dt, move, u, yawRate) {
      stallLeft = Math.max(0, stallLeft - dt);
      const bankTarget =
        move && !reducedMotion
          ? -THREE.MathUtils.clamp(
              yawRate / COMBAT_TUNING.bankYawRateRef,
              -1,
              1,
            ) * COMBAT_TUNING.bankMaxRad
          : 0;
      bank += (bankTarget - bank) * (1 - Math.exp(-COMBAT_TUNING.bankDamp * dt));
      settle.multiplyScalar(Math.exp(-COMBAT_TUNING.stuntSettleRate * dt));

      const stunt = move?.stunt;
      spinRate.set(0, 0, 0);
      if (stunt && !reducedMotion) {
        spinRate.copy(current).negate();
        const p = phase(u, stunt.from, stunt.to);
        current.copy(spin).multiplyScalar(THREE.MathUtils.smoothstep(p, 0, 1));
        spinRate.add(current).divideScalar(Math.max(dt, 1e-5));
        visualRoot.position.y += (stunt.liftM ?? 0) * Math.sin(p * Math.PI);
      }

      _angles.copy(current).add(settle);
      _angles.z += bank;
      if (_angles.lengthSq() < 1e-8) return;
      _euler.set(_angles.x, _angles.y, _angles.z, 'YXZ');
      visualRoot.quaternion.multiply(_quat.setFromEuler(_euler));
    },
    reset() {
      spin.set(0, 0, 0);
      current.set(0, 0, 0);
      settle.set(0, 0, 0);
      spinRate.set(0, 0, 0);
      bank = 0;
      stallLeft = 0;
      setSnap(true);
    },
  };
}
