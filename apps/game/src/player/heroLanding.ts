import { COMBAT_TUNING, CONFIG } from '@peak/game-config';
import type { CombatEvents } from '../combat/events';
import { shortestYawDelta } from './heroHelpers';
import type { HeroState } from './heroState';
import type { HeroRig } from './heroRig';
import type { MoveResult } from './heroMove';

/** Outer locals of the hero update that the landing step reads. */
export type LandingFlags = Pick<MoveResult, 'prevVy' | 'launch' | 'pos' | 'mv'> & {
  dashing: boolean;
  airDashing: boolean;
  sprintOn: boolean;
  hopak: ReturnType<HeroRig['combat']['move']>;
  hopakU: number;
  strikeBegan: boolean;
};

/** Touchdown bursts, landing and footsteps, feel, and the motion, stunt and juice tail. */
export function stepLanding(
  state: HeroState,
  rig: HeroRig,
  dt: number,
  events: CombatEvents,
  f: LandingFlags,
): void {
  const { prevVy, launch, pos, mv, dashing, airDashing, sprintOn, hopak, hopakU, strikeBegan } = f;
  const {
    controller, mesh, animator, motion, loco, jump, command, combat, combatPhysics, combatCtx,
    visualLag, vaultGhosts, airTuck, reducedMotion, tintIFrames, pushGroundBurst, pushFootDust,
    feetY, moveDir, vaultTouchdown,
  } = rig;

  const groundedNow = controller.computedGrounded();
  // One slam burst per touchdown frame: the slam move and the heavy landing below can both fire.
  let slamPushed = false;
  if (state.vaultLanding && groundedNow) {
    state.vaultLanding = false;
    vaultTouchdown(events);
  }
  if (
    groundedNow &&
    hopak?.slam &&
    (strikeBegan ||
      (jump.airborne() && hopakU >= hopak.anticipationEnd))
  ) {
    pushGroundBurst(events, 'slam');
    slamPushed = true;
  }
  if (!groundedNow && combat.active()) state.comboFlight = true;
  if (groundedNow && hopak && jump.airborne()) {
    // Slams and rolls ride through touchdown; air kicks yield to Jump_Land.
    if (combat.noteLanded()) jump.reset();
    else combatPhysics.end();
  }
  const landTick = jump.noteGrounded(groundedNow);
  if (landTick.enteredLand) {
    animator.playFull('jumpLand', {
      fadeIn: 0.05,
      fadeOut: 0.12,
    });
  }
  if (state.wasGrounded && !groundedNow && jump.phase() === 'idle') {
    jump.enterAir();
    loco.noteLeftGround(false);
    if (!hopak) animator.setActivity('jumpIdle');
  }
  let landedNow = false;
  let impactSpeed = 0;
  if (!state.wasGrounded && groundedNow) {
    loco.noteLanded();
    const heavyLanding = state.comboFlight;
    state.comboFlight = false;
    impactSpeed = Math.max(0, -prevVy);
    if (heavyLanding) {
      impactSpeed *= COMBAT_TUNING.landing.comboImpactMul;
      if (!slamPushed) pushGroundBurst(events, 'slam');
    }
    motion.impulseLand(impactSpeed);
    pushFootDust(events, 2);
    if (prevVy < -CONFIG.juice.motion.landVyMin) {
      loco.emitLand(impactSpeed, events);
      // Hard landing kicks dust up; a harder hit throws more of it.
      pushGroundBurst(events, 'impact', undefined, undefined, Math.min(1, impactSpeed / CONFIG.player.tactile.landImpactMax));
    }
    landedNow = true;
    state.jumpCutArmed = false;
  }
  if (groundedNow && state.verticalVelocity < 0) {
    state.verticalVelocity = 0;
  }
  state.wasGrounded = groundedNow;
  loco.tickFootsteps(
    dt,
    groundedNow && !dashing && !airDashing,
    {
      x: pos.x,
      y: feetY(pos.y + mv.y),
      z: pos.z,
    },
    events,
  );
  loco.storeFeel({
    vx: state.lastMoveX,
    vz: state.lastMoveZ,
    vy: state.verticalVelocity,
    yaw: state.yaw,
    moveDirX: moveDir.x,
    moveDirZ: moveDir.z,
    grounded: groundedNow,
    accel: state.forwardAccel,
    launched: launch,
    landed: landedNow,
    impactSpeed,
  });

  if (jump.phase() === 'air' && !combat.active()) {
    animator.setActivity('jumpIdle');
  }

  mesh.rotation.y = state.yaw;

  const yawRate = shortestYawDelta(state.prevYaw, state.yaw) / Math.max(dt, 1e-5);
  state.prevYaw = state.yaw;
  motion.update(dt, {
    speed: state.horizontalSpeed,
    // Kicks bank in `combatPhysics`, airborne included.
    yawRate: hopak ? 0 : yawRate,
    grounded: groundedNow,
    sprinting:
      !dashing &&
      !airDashing &&
      !jump.blocksMove() &&
      !command.active() &&
      !hopak &&
      sprintOn &&
      state.horizontalSpeed > 0.5,
    stance: 'follow',
    accel: state.forwardAccel,
    vy: state.verticalVelocity,
  });
  airTuck.setTarget(combat.move()?.stunt && !combatCtx.grounded ? 1 : 0);
  combatPhysics.applyStunt(dt, combat.move(), hopakU, yawRate);
  tintIFrames(dt, !reducedMotion && combat.move()?.state === 'VAULT' && combat.invulnerable());
  vaultGhosts.update(dt);
  visualLag.update(dt);
  const turnDust = motion.consumeDust();
  if (turnDust !== 0) pushFootDust(events, turnDust);
}
