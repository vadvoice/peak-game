import * as THREE from 'three';
import { COMBAT_TUNING, CONFIG } from '@peak/game-config';
import type { CombatEvents } from '../combat/events';
import type { ProceduralMotion } from '../feel/proceduralMotion';
import { moveFx } from '../feel/moveFx';

/**
 * Main-hero tactile locomotion: ramped XZ, reverse pivots, coyote / buffer,
 * once-per-air air-dodge, and frame-accurate feedback events.
 *
 * Frame contract (fixed step, no per-tick heap):
 * 1. `tickPlanar` ramps velocity toward camera-relative input.
 * 2. Caller writes Rapier KCC desired from `vx/vz` + vertical.
 * 3. `noteGrounded` / jump / land stay on the jump FSM.
 * 4. Feedback pushes `CombatEvent`s; presentation drains once per frame.
 *
 * Ground dash stays the authored `Dodge_*` verb in `dash.ts`. Air-dodge is
 * the short horizontal burst usable once per airborne state.
 */

export type LocomotionFeedback = {
  onFootstep?: (foot: 'L' | 'R', speedRatio: number) => void;
  onPivotTurn?: (position: THREE.Vector3) => void;
  onJump?: (isDoubleJump: boolean) => void;
  onLand?: (impactSpeed: number) => void;
  onDashStart?: (direction: THREE.Vector3) => void;
};

export type PlanarTickIn = {
  dt: number;
  desiredX: number;
  desiredZ: number;
  maxSpeed: number;
  sprint: boolean;
  grounded: boolean;
  locked: boolean;
};

export type SprintState = { armed: boolean; sprinting: boolean };

/**
 * One 'sprint' as the hero breaks into a sprint, one 'skid' as they stop from
 * it. `ratio` is speed inside walk..sprint. The skid waits for the speed to
 * drop, so swapping keys (one tick with no stick) does not count as a stop.
 */
export function stepSprintCue(
  s: SprintState,
  ratio: number,
  stick: boolean,
  sprint: boolean,
  grounded: boolean,
): 'sprint' | 'skid' | null {
  const { startAt, resetAt } = COMBAT_TUNING.juice.sprintCue;
  let cue: 'sprint' | 'skid' | null = null;
  if (s.sprinting && !stick && ratio < startAt) {
    s.sprinting = false;
    if (grounded) cue = 'skid';
  } else if (!s.sprinting && stick && ratio >= startAt && grounded) {
    s.sprinting = true;
    if (s.armed) cue = 'sprint';
    s.armed = false;
  }
  if (ratio <= resetAt && !(stick && sprint)) {
    s.armed = true;
    s.sprinting = false;
  }
  return cue;
}

export type PlanarTickOut = {
  vx: number;
  vz: number;
  speed: number;
  pivoted: boolean;
  /** Dust to kick up this tick. */
  cue: 'sprint' | 'skid' | null;
  accel: number;
};

export type AirDashTick = {
  active: boolean;
  braking: boolean;
  dirX: number;
  dirZ: number;
  speed: number;
};

export type StylizedLocomotionController = {
  vx: () => number;
  vz: () => number;
  coyoteRemaining: () => number;
  jumpBuffer: () => number;
  usedJump: () => boolean;
  airHops: () => number;
  airDashReady: () => boolean;
  airDashActive: () => boolean;
  airDashDir: () => { x: number; z: number };
  sample: () => LocoFeelSample;
  queueJump: () => void;
  consumeJumpBuffer: () => boolean;
  tickBuffer: (dt: number, landLocked: boolean) => void;
  noteLeftGround: (jumped: boolean) => void;
  noteLanded: () => void;
  markJumped: () => void;
  tickPlanar: (input: PlanarTickIn) => PlanarTickOut;
  /** A dash, swing or gesture took over, so its own dust replaces the sprint's. */
  breakSprint: () => void;
  tryBeginAirDash: (
    axes: { x: number; z: number },
    cameraYaw: number,
    pos: { x: number; y: number; z: number },
    events: CombatEvents,
  ) => boolean;
  tickAirDash: (dt: number) => AirDashTick;
  tickFootsteps: (
    dt: number,
    grounded: boolean,
    pos: { x: number; y: number; z: number },
    events: CombatEvents,
  ) => void;
  emitJump: (isDoubleJump: boolean, events: CombatEvents) => void;
  emitLand: (
    impactSpeed: number,
    events: CombatEvents,
  ) => void;
  emitPivot: (
    pos: { x: number; y: number; z: number },
    events: CombatEvents,
  ) => void;
  storeFeel: (partial: Partial<LocoFeelSample>) => void;
  reset: () => void;
};

export type LocoFeelSample = {
  vx: number;
  vz: number;
  vy: number;
  yaw: number;
  moveDirX: number;
  moveDirZ: number;
  grounded: boolean;
  accel: number;
  launched: boolean;
  landed: boolean;
  impactSpeed: number;
};

const _dashDir = new THREE.Vector3();
const _pivotPos = new THREE.Vector3();
const _planarOut: PlanarTickOut = {
  vx: 0,
  vz: 0,
  speed: 0,
  pivoted: false,
  cue: null,
  accel: 0,
};
const _airOut: AirDashTick = {
  active: false,
  braking: false,
  dirX: 0,
  dirZ: 0,
  speed: 0,
};

export function createStylizedLocomotionController(
  motion: ProceduralMotion,
  feedback: LocomotionFeedback = {},
): StylizedLocomotionController {
  const cfg = CONFIG.player.tactile;
  let vx = 0;
  let vz = 0;
  let coyote = 0;
  let buffer = 0;
  let jumped = false;
  let hops = 0;
  let airDashLeft = true;
  let airDashT = 0;
  let airBrakeT = 0;
  let airDirX = 0;
  let airDirZ = 1;
  let strideAcc = 0;
  let nextFoot: 'L' | 'R' = 'L';
  let prevSpeed = 0;
  const sprintState: SprintState = { armed: true, sprinting: false };
  const feel: LocoFeelSample = {
    vx: 0,
    vz: 0,
    vy: 0,
    yaw: 0,
    moveDirX: 0,
    moveDirZ: 1,
    grounded: true,
    accel: 0,
    launched: false,
    landed: false,
    impactSpeed: 0,
  };

  const tickPlanar = (input: PlanarTickIn): PlanarTickOut => {
    const { dt, desiredX, desiredZ, maxSpeed, locked } = input;
    _planarOut.pivoted = false;
    _planarOut.cue = null;
    if (locked || dt <= 0) {
      if (locked) {
        vx = 0;
        vz = 0;
      }
      const speed = Math.hypot(vx, vz);
      _planarOut.vx = vx;
      _planarOut.vz = vz;
      _planarOut.speed = speed;
      _planarOut.accel = 0;
      prevSpeed = speed;
      return _planarOut;
    }

    const want = desiredX * desiredX + desiredZ * desiredZ > 1e-8;
    const tx = want ? desiredX * maxSpeed : 0;
    const tz = want ? desiredZ * maxSpeed : 0;
    const curSp = Math.hypot(vx, vz);
    const desSp = Math.hypot(tx, tz);

    if (want && curSp > 2) {
      const inv = 1 / curSp;
      const dot = vx * inv * desiredX + vz * inv * desiredZ;
      if (dot < cfg.pivotDot) {
        vx = 0;
        vz = 0;
        _planarOut.pivoted = true;
        motion.impulsePivot();
      }
    }

    const rate =
      desSp + 1e-4 >= Math.hypot(vx, vz)
        ? maxSpeed / Math.max(1e-4, cfg.accelSec)
        : Math.max(curSp, maxSpeed) / Math.max(1e-4, cfg.brakeSec);
    const dx = tx - vx;
    const dz = tz - vz;
    const dist = Math.hypot(dx, dz);
    const maxDelta = rate * dt;
    if (dist <= maxDelta || dist < 1e-6) {
      vx = tx;
      vz = tz;
    } else {
      const s = maxDelta / dist;
      vx += dx * s;
      vz += dz * s;
    }

    const speed = Math.hypot(vx, vz);
    const accel = (speed - prevSpeed) / Math.max(dt, 1e-5);
    prevSpeed = speed;
    if (_planarOut.pivoted) {
      // The skid already marks the turn; no second burst speeding up again.
      sprintState.armed = false;
      sprintState.sprinting = false;
      if (input.grounded) _planarOut.cue = 'skid';
    } else {
      const { walkSpeed, sprintSpeed } = CONFIG.player;
      _planarOut.cue = stepSprintCue(
        sprintState,
        (speed - walkSpeed) / (sprintSpeed - walkSpeed),
        want,
        input.sprint,
        input.grounded,
      );
    }
    _planarOut.vx = vx;
    _planarOut.vz = vz;
    _planarOut.speed = speed;
    _planarOut.accel = accel;
    return _planarOut;
  };

  return {
    vx: () => vx,
    vz: () => vz,
    coyoteRemaining: () => coyote,
    jumpBuffer: () => buffer,
    usedJump: () => jumped,
    airHops: () => hops,
    airDashReady: () => airDashLeft && airDashT <= 0 && airBrakeT <= 0,
    airDashActive: () => airDashT > 0 || airBrakeT > 0,
    airDashDir: () => ({ x: airDirX, z: airDirZ }),
    sample: () => feel,
    queueJump() {
      buffer = cfg.jumpBufferSec;
    },
    consumeJumpBuffer() {
      if (buffer <= 0) return false;
      buffer = 0;
      return true;
    },
    tickBuffer(dt, landLocked) {
      coyote = Math.max(0, coyote - dt);
      if (!landLocked) buffer = Math.max(0, buffer - dt);
    },
    noteLeftGround(fromJump) {
      if (!fromJump) coyote = cfg.coyoteSec;
    },
    noteLanded() {
      coyote = 0;
      jumped = false;
      hops = 0;
      airDashLeft = true;
      airDashT = 0;
      airBrakeT = 0;
    },
    markJumped() {
      jumped = true;
      hops += 1;
      coyote = 0;
    },
    tickPlanar,
    breakSprint() {
      sprintState.armed = false;
      sprintState.sprinting = false;
    },
    tryBeginAirDash(axes, cameraYaw, pos, events) {
      if (!airDashLeft || airDashT > 0 || airBrakeT > 0) return false;
      const fx = -Math.sin(cameraYaw);
      const fz = -Math.cos(cameraYaw);
      const rx = Math.cos(cameraYaw);
      const rz = -Math.sin(cameraYaw);
      let x = rx * axes.x + fx * -axes.z;
      let z = rz * axes.x + fz * -axes.z;
      const len = Math.hypot(x, z);
      if (len < 1e-6) return false;
      x /= len;
      z /= len;
      airDirX = x;
      airDirZ = z;
      airDashT = cfg.airDashMs / 1000;
      airDashLeft = false;
      vx = x * cfg.airDashSpeed;
      vz = z * cfg.airDashSpeed;
      motion.setAirDashOverlay('burst');
      moveFx.dashStart();
      _dashDir.set(x, 0, z);
      feedback.onDashStart?.(_dashDir);
      events.push({
        kind: 'dashStart',
        x: pos.x,
        y: pos.y,
        z: pos.z,
        dirX: x,
        dirZ: z,
      });
      return true;
    },
    tickAirDash(dt) {
      _airOut.active = false;
      _airOut.braking = false;
      _airOut.dirX = airDirX;
      _airOut.dirZ = airDirZ;
      _airOut.speed = 0;
      if (airDashT > 0) {
        airDashT = Math.max(0, airDashT - dt);
        _airOut.active = true;
        _airOut.speed = cfg.airDashSpeed;
        if (airDashT <= 0) {
          airBrakeT = cfg.airDashBrakeMs / 1000;
          motion.setAirDashOverlay('recover');
        }
        return _airOut;
      }
      if (airBrakeT > 0) {
        airBrakeT = Math.max(0, airBrakeT - dt);
        const u = cfg.airDashBrakeMs / 1000;
        const remain = u > 1e-4 ? airBrakeT / u : 0;
        _airOut.active = true;
        _airOut.braking = true;
        _airOut.speed = cfg.airDashSpeed * remain;
        vx = airDirX * _airOut.speed;
        vz = airDirZ * _airOut.speed;
        if (airBrakeT <= 0) motion.setAirDashOverlay('idle');
        return _airOut;
      }
      return _airOut;
    },
    tickFootsteps(dt, grounded, pos, events) {
      if (!grounded || dt <= 0) return;
      const speed = Math.hypot(vx, vz);
      if (speed < 0.55) {
        strideAcc = 0;
        return;
      }
      strideAcc += speed * dt;
      if (strideAcc < cfg.strideM) return;
      strideAcc -= cfg.strideM;
      const ratio = THREE.MathUtils.clamp(
        speed / Math.max(CONFIG.player.sprintSpeed, 1e-3),
        0,
        1,
      );
      const foot = nextFoot;
      nextFoot = foot === 'L' ? 'R' : 'L';
      feedback.onFootstep?.(foot, ratio);
      events.push({ kind: 'footstep', foot, speedRatio: ratio });
      events.push({
        kind: 'footDust',
        x: pos.x,
        y: pos.y,
        z: pos.z,
        count: 1,
      });
    },
    emitJump(isDoubleJump, events) {
      moveFx.jump();
      feedback.onJump?.(isDoubleJump);
      events.push({ kind: 'jump', isDoubleJump });
      if (isDoubleJump) motion.impulseDoubleJump();
    },
    emitLand(impactSpeed, events) {
      moveFx.land(impactSpeed);
      feedback.onLand?.(impactSpeed);
      events.push({ kind: 'land', impactSpeed });
    },
    emitPivot(pos, events) {
      _pivotPos.set(pos.x, pos.y, pos.z);
      feedback.onPivotTurn?.(_pivotPos);
      events.push({
        kind: 'pivotTurn',
        x: pos.x,
        y: pos.y,
        z: pos.z,
      });
    },
    storeFeel(partial) {
      if (partial.vx !== undefined) feel.vx = partial.vx;
      if (partial.vz !== undefined) feel.vz = partial.vz;
      if (partial.vy !== undefined) feel.vy = partial.vy;
      if (partial.yaw !== undefined) feel.yaw = partial.yaw;
      if (partial.moveDirX !== undefined) feel.moveDirX = partial.moveDirX;
      if (partial.moveDirZ !== undefined) feel.moveDirZ = partial.moveDirZ;
      if (partial.grounded !== undefined) feel.grounded = partial.grounded;
      if (partial.accel !== undefined) feel.accel = partial.accel;
      feel.launched = partial.launched ?? false;
      feel.landed = partial.landed ?? false;
      feel.impactSpeed = partial.impactSpeed ?? 0;
    },
    reset() {
      vx = 0;
      vz = 0;
      coyote = 0;
      buffer = 0;
      jumped = false;
      hops = 0;
      airDashLeft = true;
      airDashT = 0;
      airBrakeT = 0;
      strideAcc = 0;
      nextFoot = 'L';
      prevSpeed = 0;
      sprintState.armed = true;
      sprintState.sprinting = false;
      feel.vx = 0;
      feel.vz = 0;
      feel.vy = 0;
      feel.grounded = true;
      feel.accel = 0;
      feel.launched = false;
      feel.landed = false;
      feel.impactSpeed = 0;
      motion.setAirDashOverlay('idle');
    },
  };
}
