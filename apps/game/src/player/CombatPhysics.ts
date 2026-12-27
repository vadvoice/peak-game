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
 *
 * Impulse moves (`ComboMove.impulse`, the berserk spirit swings) do not curve-displace:
 * `launchImpulse` sets a horizontal velocity that decays exponentially (`stepImpulse`).
 * The controller adds it to the KCC's desired movement each tick.
 */
export type CombatPhysics = {
  /** `grounded` = feet on the ground at the start; only then does the hop lift. */
  begin: (move: ComboMove, localX: number, localZ: number, grounded: boolean) => void;
  /** Vertical speed (m/s) that carries the hop over `prevU..u`, or null when no hop is live. */
  lift: (move: ComboMove, prevU: number, u: number, dt: number) => number | null;
  /** Move over: restore ground snap; any unfinished flip eases upright. */
  end: () => void;
  /** Metres to travel this tick along the move direction. Zero for impulse moves. */
  lunge: (move: ComboMove, prevU: number, u: number) => number;
  /** Impulse move starts: horizontal velocity (m/s) along (dirX, dirZ), total reach `lungeM`. */
  launchImpulse: (move: ComboMove, dirX: number, dirZ: number) => void;
  /** Live impulse velocity (m/s, x and z). Read-only view, one reused instance. */
  readonly impulse: THREE.Vector2;
  /**
   * Advance the impulse one tick. Returns this tick's displacement (m, x and z; reused
   * instance), exact for any dt: the sum over ticks is the total reach.
   */
  stepImpulse: (dt: number) => Readonly<THREE.Vector2>;
  /** Drop the impulse at once (hit or cancel); `reset` also clears it. */
  stopImpulse: () => void;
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
const _tilt = new THREE.Quaternion();
const _axisX = new THREE.Vector3(1, 0, 0);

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
  const impulse = new THREE.Vector2();
  const impulseStep = new THREE.Vector2();
  let bank = 0;
  let snapOn = true;
  let stallLeft = 0;
  let liftOn = false;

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
    impulse,
    begin(move, localX, localZ, grounded) {
      release();
      liftOn = grounded && !reducedMotion && (move.stunt?.liftM ?? 0) > 0;
      // Snap would pull the hop straight back down, so it waits for landing.
      setSnap(move.state !== 'AIR_COMBO' && move.state !== 'LAUNCHER' && !liftOn);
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
      liftOn = false;
      setSnap(true);
    },
    lift(move, prevU, u, dt) {
      const stunt = move.stunt;
      const height = stunt?.liftM;
      if (!liftOn || !stunt || !height) return null;
      const h = (x: number): number => height * Math.sin(phase(x, stunt.from, stunt.to) * Math.PI);
      return (h(u) - h(prevU)) / Math.max(dt, 1e-5);
    },
    lunge(move, prevU, u) {
      if (move.impulse) return 0;
      return move.lungeM * (lungeEase(move, u) - lungeEase(move, prevU));
    },
    launchImpulse(move, dirX, dirZ) {
      // Integral of v0·e^(−k t) over t is v0/k, so v0 = lungeM·k gives exactly lungeM of reach.
      const v0 = move.lungeM * COMBAT_TUNING.impulseDampPerSec;
      impulse.set(dirX * v0, dirZ * v0);
    },
    stepImpulse(dt) {
      if (dt <= 0) return impulseStep.set(0, 0);
      const rate = COMBAT_TUNING.impulseDampPerSec;
      const decay = Math.exp(-rate * dt);
      // ∫ v·e^(−k t) dt over one tick = v·(1−e^(−k dt))/k.
      impulseStep.copy(impulse).multiplyScalar((1 - decay) / rate);
      impulse.multiplyScalar(decay);
      return impulseStep;
    },
    stopImpulse() {
      impulse.set(0, 0);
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
      }

      _angles.copy(current).add(settle);
      _angles.z += bank;
      const tilt = stunt && !reducedMotion ? (stunt.tiltRad ?? 0) : 0;
      if (_angles.lengthSq() < 1e-8 && tilt === 0) return;
      // Tilt first, so the spin turns about a leaned axis (butterfly).
      if (tilt !== 0) visualRoot.quaternion.multiply(_tilt.setFromAxisAngle(_axisX, tilt));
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
      liftOn = false;
      impulse.set(0, 0);
      setSnap(true);
    },
  };
}
