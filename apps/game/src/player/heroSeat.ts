import { CONFIG } from '@peak/game-config';
import type { InputActions } from '../input/actions';
import type { SeatPose } from './mainCharacterTypes';
import type { HeroState } from './heroState';
import type { HeroRig } from './heroRig';

/** Stand from the seat into the stand-up clip (no-op if not seated or already standing). */
export function startStandUp(state: HeroState, rig: HeroRig): void {
  const { clips, animator } = rig;
  if (!state.seat || state.seat.phase === 'up') return;
  state.seat.phase = 'up';
  state.seat.left = clips.sitChairStandUp.duration;
  animator.setActivity(null);
  animator.playFull('sitChairStandUp', { fadeIn: 0.06, fadeOut: 0.14 });
}

/** Seat blend and sit/stand timing. Returns true while seated, so the caller stops the frame. */
export function stepSeat(state: HeroState, rig: HeroRig, dt: number, input: InputActions): boolean {
  const { mesh, animator, command } = rig;
  state.seatBlend = state.seat
    ? Math.min(1, state.seatBlend + dt / CONFIG.seat.blendSec)
    : Math.max(0, state.seatBlend - dt / CONFIG.seat.blendSec);
  if (state.seat) {
    // Any move, action or E stands up; presses during the sit-down are drained and ignored.
    const exit = input.consumeSeatExit();
    if (state.seat.phase === 'down') {
      state.seat.left -= dt;
      if (state.seat.left <= 0) {
        state.seat.phase = 'idle';
        animator.setActivity('sitIdle');
      }
    } else if (state.seat.phase === 'idle') {
      if (exit) startStandUp(state, rig);
    } else {
      state.seat.left -= dt;
      if (state.seat.left <= 0) state.seat = null;
    }
    if (state.seat) {
      state.horizontalSpeed = 0;
      state.locoLocalX = 0;
      state.locoLocalZ = 0;
      mesh.rotation.y = state.yaw;
      command.reset();
      return true;
    }
  }
  return false;
}

/** Whether the hero may sit now (the seat-hold prompt and `sit` both read this). */
export function canSeat(state: HeroState, rig: HeroRig): boolean {
  const { controller, jump, command, dash, combat } = rig;
  return (
    state.alive &&
    !state.downed &&
    !state.knockedDown &&
    state.seat === null &&
    state.hitstun <= 0 &&
    state.restActivity === null &&
    state.campStandUpLeft <= 0 &&
    state.revengeState.phase === 'armed' &&
    !dash.active() &&
    !jump.active() &&
    !command.active() &&
    !combat.active() &&
    controller.computedGrounded()
  );
}

/** Sit down at a seat pose: the sit-down clip plays, then the idle loop. Guard with `canSeat`. */
export function sitDown(state: HeroState, rig: HeroRig, pose: SeatPose): void {
  const { clips, animator } = rig;
  state.seat = { phase: 'down', left: clips.sitChairDown.duration };
  state.seatTarget = pose;
  state.yaw = pose.yaw;
  state.prevYaw = state.yaw;
  animator.setActivity(null);
  animator.playFull('sitChairDown', { fadeIn: 0.06, fadeOut: 0.14 });
}
