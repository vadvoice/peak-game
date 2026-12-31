import { COMBAT_TUNING, CONFIG } from '@peak/game-config';
import type { CombatEvents } from '../combat/events';
import type { InputActions } from '../input/actions';
import type { HeroState } from './heroState';
import type { HeroRig } from './heroRig';

/** Outer locals of the hero update that the jump step reads. */
export type JumpStepFlags = {
  dashing: boolean;
  airDashing: boolean;
  airDashBraking: boolean;
  hopak: ReturnType<HeroRig['combat']['move']>;
  hopakU: number;
  hopakLaunch: boolean;
};

/** Ground and air jump launches, the jump-cut, the vault hop lift and gravity. Returns the pre-step vertical speed and whether the jump launched. */
export function stepJumpVertical(
  state: HeroState,
  rig: HeroRig,
  dt: number,
  input: InputActions,
  events: CombatEvents,
  f: JumpStepFlags,
): { prevVy: number; launch: boolean } {
  const { dashing, airDashing, hopak, hopakU, hopakLaunch } = f;
  const { controller, clips, animator, motion, loco, jump, command, combat, combatPhysics, pushGroundBurst, pushFootDust } = rig;
  loco.tickBuffer(dt, jump.phase() === 'land');

  const grounded = controller.computedGrounded();
  const prevVy = state.verticalVelocity;
  motion.setJumpPlant(jump.phase() === 'plant');
  const canGroundJump =
    !dashing &&
    !airDashing &&
    !command.active() &&
    !hopak &&
    loco.jumpBuffer() > 0;
  if (canGroundJump && jump.phase() === 'idle' && grounded) {
    const began = jump.tryBegin(clips.jumpStart.duration);
    if (began) {
      loco.consumeJumpBuffer();
      animator.playFull('jumpStart', {
        timeScale: began.timeScale,
        fadeIn: 0.04,
        fadeOut: 0.1,
        hold: true,
      });
    }
  } else if (
    canGroundJump &&
    !grounded &&
    loco.coyoteRemaining() > 0 &&
    loco.airHops() === 0
  ) {
    const began = jump.beginAirLaunch(clips.jumpStart.duration);
    if (began) {
      loco.consumeJumpBuffer();
      loco.markJumped();
      state.jumpCutArmed = true;
      state.verticalVelocity = CONFIG.player.jumpVelocity;
      motion.impulseJump();
      loco.emitJump(false, events);
      pushFootDust(events, 2);
      animator.playFull('jumpStart', {
        timeScale: began.timeScale,
        fadeIn: 0.04,
        fadeOut: 0.1,
        hold: true,
      });
    }
  } else if (
    canGroundJump &&
    !grounded &&
    loco.airHops() === 1 &&
    jump.phase() === 'air'
  ) {
    const began = jump.beginAirLaunch(clips.jumpStart.duration);
    if (began) {
      loco.consumeJumpBuffer();
      loco.markJumped();
      state.jumpCutArmed = true;
      state.verticalVelocity = CONFIG.player.tactile.doubleJumpVelocity;
      loco.emitJump(true, events);
      pushGroundBurst(events, 'airHop');
      animator.playFull('jumpStart', {
        timeScale: began.timeScale,
        fadeIn: 0.04,
        fadeOut: 0.1,
        hold: true,
      });
    }
  }

  const jumpTick = jump.tick(dt, grounded, state.verticalVelocity);
  if (jumpTick.launch) {
    state.verticalVelocity = CONFIG.player.jumpVelocity;
    loco.markJumped();
    state.jumpCutArmed = true;
    motion.impulseJump();
    loco.emitJump(false, events);
    pushGroundBurst(events, 'jump');
    pushFootDust(events, 2);
  }
  if (hopakLaunch) {
    jump.enterAir();
    loco.markJumped();
    state.jumpCutArmed = false;
    state.verticalVelocity = COMBAT_TUNING.launchVelocity;
    motion.impulseJump();
    pushGroundBurst(events, 'launch');
  }
  if (state.jumpCutArmed && state.verticalVelocity > 0 && !input.jumpHeld) {
    state.verticalVelocity *= CONFIG.player.tactile.jumpCutMul;
    state.jumpCutArmed = false;
  }
  if (jumpTick.enteredAir && !hopak) {
    animator.setActivity('jumpIdle');
  }
  if (jumpTick.enteredLand) {
    animator.playFull('jumpLand', {
      fadeIn: 0.05,
      fadeOut: 0.12,
    });
  }
  if (jumpTick.endedLand) {
    animator.releaseFullBodyOneShot(0.12);
  }

  // A physical vault hop drives vertical speed directly; gravity waits.
  const vaultLift = hopak ? combatPhysics.lift(hopak, combat.prevProgress(), hopakU, dt) : null;
  if (vaultLift !== null) {
    state.verticalVelocity = vaultLift;
  } else if (airDashing && !f.airDashBraking) {
    // Suspend vertical gravity for the air-dodge burst.
  } else if (grounded && !jump.airborne()) {
    state.verticalVelocity = Math.min(state.verticalVelocity, 0);
  } else if (
    (!grounded || jump.airborne()) &&
    !jumpTick.launch &&
    !hopakLaunch
  ) {
    const rise = CONFIG.player.jump.airGravity;
    const g = combatPhysics.hovering(hopak, hopakU)
      ? rise * COMBAT_TUNING.hoverGravityMul
      : state.verticalVelocity < 0
        ? rise *
          (state.comboFlight
            ? COMBAT_TUNING.landing.comboFallMul
            : CONFIG.player.tactile.fallGravityMul)
        : rise;
    state.verticalVelocity += g * dt;
  }
  return { prevVy, launch: jumpTick.launch };
}
