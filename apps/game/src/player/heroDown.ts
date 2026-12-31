import { COMBAT_TUNING, CONFIG } from '@peak/game-config';
import type { CombatEvents } from '../combat/events';
import { Layers, groups } from '../physics/layers';
import type { HeroState } from './heroState';
import type { HeroRig } from './heroRig';

/**
 * Knockdown and the downed (dead, awaiting respawn) body. Moved verbatim from the hero update.
 * Returns true when the hero is down, so the caller stops the frame.
 */
export function stepDowned(
  state: HeroState,
  rig: HeroRig,
  dt: number,
  frozen: boolean,
  events: CombatEvents,
): boolean {
  const { body, collider, controller, animator, motion, loco, jump, command, dash, clayRig, visualLag, resetCombat } = rig;
  if (state.knockedDown) {
    // Knocked down: no input, no attacks. The body flies on the blow's slide until it lands,
    // squashes on touchdown, lies for a short beat, then gets up fast.
    state.horizontalSpeed = 0;
    state.locoLocalX = 0;
    state.locoLocalZ = 0;
    jump.reset();
    command.reset();
    resetCombat();
    loco.reset();
    clayRig.reset();
    visualLag.snap(0, 0, 0);
    if (!frozen) {
      state.knockAge += dt;
      const decay = Math.exp(-8 * dt);
      state.knockVx *= decay;
      state.knockVz *= decay;
      // A fall that never grounds (void, ledge) still ends: force the touchdown after a cap.
      if (!state.knockLanded && state.knockAge > COMBAT_TUNING.heroKnockdown.maxFallSec) state.knockLanded = true;
      if (!state.knockLanded) {
        state.verticalVelocity += CONFIG.physics.gravity * COMBAT_TUNING.heroKnockdown.fallGravityMul * dt;
        state.fallPeak = Math.max(state.fallPeak, -state.verticalVelocity);
      }
      const fallStep = { x: state.knockVx * dt, y: state.verticalVelocity * dt, z: state.knockVz * dt };
      controller.computeColliderMovement(collider, fallStep);
      const mv = controller.computedMovement();
      const p = body.translation();
      body.setNextKinematicTranslation({ x: p.x + mv.x, y: p.y + mv.y, z: p.z + mv.z });
      if (!state.knockLanded && controller.computedGrounded()) {
        state.knockLanded = true;
        state.verticalVelocity = 0;
        // Touchdown stops the slide dead: no ice skate, and the get-up happens where the hero landed.
        state.knockVx = 0;
        state.knockVz = 0;
        motion.impulseLand(state.fallPeak);
        events.push({ kind: 'land', impactSpeed: state.fallPeak });
      }
      if (state.knockLanded) state.knockLeft -= dt;
      if (state.knockLanded && state.knockLeft <= 0) {
        state.knockedDown = false;
        animator.playFull('lieStandUp', {
          fadeIn: 0.04,
          fadeOut: 0.14,
          timeScale: COMBAT_TUNING.heroKnockdown.getUpTimeScale,
        });
        events.push({ kind: 'mainCharacterGetUp' });
      }
    }
    return true;
  }
  if (state.downed) {
    state.horizontalSpeed = 0;
    state.locoLocalX = 0;
    state.locoLocalZ = 0;
    if (dash.active()) {
      dash.reset();
      motion.setDashOverlay('idle');
    }
    jump.reset();
    command.reset();
    resetCombat();
    loco.reset();
    clayRig.reset();
    visualLag.snap(0, 0, 0);
    return true;
  }
  return false;
}

/** Downed fall: the hero drops until a floor is found. */
export function tickDownedBody(state: HeroState, rig: HeroRig, dt: number): void {
  const { body, world, RAPIER, visualLag, capsuleHalfHeight, capsuleRadius } = rig;
  if (!state.downed) return;
  visualLag.snap(0, 0, 0);
  const t = body.translation();
  const half =
    capsuleHalfHeight + capsuleRadius + CONFIG.physics.controllerOffset;
  const floor = world.castRay(
    new RAPIER.Ray(t, { x: 0, y: -1, z: 0 }),
    20,
    true,
    undefined,
    groups(Layers.PLAYER, Layers.GROUND | Layers.PROP),
    undefined,
    body,
  );
  const drop = floor ? floor.timeOfImpact - half : 0;
  if (drop <= 0.02) return;
  state.verticalVelocity =
    Math.min(state.verticalVelocity, 0) + CONFIG.physics.gravity * dt;
  const y = t.y - Math.min(drop, -state.verticalVelocity * dt);
  body.setTranslation({ x: t.x, y, z: t.z }, true);
  body.setNextKinematicTranslation({ x: t.x, y, z: t.z });
}
