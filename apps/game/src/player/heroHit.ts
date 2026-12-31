import { COMBAT_TUNING, CONFIG } from '@peak/game-config';
import { NO_HIT, type HitResult, type MeleeHit } from '../combat/melee';
import { createRevengeState, interruptPlant } from './revengeState';
import type { HeroState } from './heroState';
import type { HeroRig } from './heroRig';

/** Damage, i-frames, knockback, death or knockdown for one incoming hit. Returns the result for the attacker. */
export function takeHitStep(state: HeroState, rig: HeroRig, hit: MeleeHit): HitResult {
  const { dash, jump, loco, command, combat, animator, heroBlend, motion, cancelCombat, resetCombat } = rig;
    dash.phase() === 'windup' || dash.phase() === 'burst';
  const dashIFrames =
    dash.phase() === 'windup' || dash.phase() === 'burst';
  if (!state.alive || state.downed || hit.damage <= 0 || state.iFrames > 0 || dashIFrames || combat.invulnerable()) {
    return NO_HIT;
  }
  state.hp = Math.max(0, state.hp - hit.damage);
  state.iFrames = CONFIG.combat.mainCharacterIFramesMs / 1000;
  state.hitstun = COMBAT_TUNING.heroHitstunSec;
  state.sinceHurt = 0;
  if (state.seat) {
    state.seat = null;
    state.seatBlend = 0;
    animator.setActivity(null);
  }
  // A knockdown blow, or any blow landing while already down, slides the hero further.
  // Once landed the hero lies where they fell: no slide until they are back up.
  const slide = state.knockedDown
    ? (state.knockLanded ? 0 : COMBAT_TUNING.heroKnockdown.slideMul)
    : hit.knockdown ? COMBAT_TUNING.heroKnockdown.slideMul : 1;
  const speed = CONFIG.combat.mainCharacterKnockback * slide;
  state.knockVx = hit.dirX * speed;
  state.knockVz = hit.dirZ * speed;
  const heavy = hit.damage >= CONFIG.combat.saberDamage * 0.85;
  if (!state.knockedDown) {
    animator.playFull(heavy ? 'hitHeavy' : 'hit', {
      fadeIn: 0.04,
      fadeOut: 0.12,
      endAt: heavy ? 0.55 : 0.45,
    });
  }
  if (state.hp <= 0) {
    state.alive = false;
    state.downed = true;
    state.knockedDown = false;
    state.knockLeft = 0;
    state.hp = 0;
    state.restActivity = null;
    state.campStandUpLeft = 0;
    animator.setActivity(null);
    dash.reset();
    jump.reset();
    loco.reset();
    command.interrupt(true);
    resetCombat();
    state.revengeState = createRevengeState();
    state.plantedAt = null;
    motion.setDashOverlay('idle');
    const deathClip = Math.random() < 0.5 ? 'death' : 'deathB';
    animator.playFull(deathClip, { hold: true, fadeIn: 0.08 });
    return { hit: true, killed: true, damage: hit.damage };
  }
  if (state.revengeState.phase === 'planting' || state.revengeState.phase === 'summoning') state.plantedAt = null;
  if (state.revengeState.phase === 'summoning') {
    // The taunt is still holding: let it go before locomotion takes the legs back.
    heroBlend.leave();
    animator.releaseFullBodyOneShot(COMBAT_TUNING.exitBlendSec);
  }
  state.revengeState = interruptPlant(state.revengeState);
  if (dash.active()) {
    dash.interrupt();
    motion.setDashOverlay('idle');
  }
  if (combat.active()) cancelCombat();
  if (jump.active()) jump.reset();
  if (command.active()) {
    command.interrupt(true);
    animator.releaseFullBodyOneShot(0.1);
  }
  // Last: the resets above rewrite the `visualRoot` pose.
  motion.impulseRecoil(hit.dirX, hit.dirZ, state.yaw);
  const fell = hit.knockdown === true && !state.knockedDown;
  if (fell) {
    const kd = COMBAT_TUNING.heroKnockdown;
    state.knockedDown = true;
    state.knockLanded = false;
    state.fallPeak = 0;
    state.knockAge = 0;
    state.knockLeft = kd.lieSec;
    state.verticalVelocity = Math.max(state.verticalVelocity, kd.launchVy);
    animator.playFull('lieDown', { hold: true, fadeIn: 0.08, timeScale: kd.fallTimeScale });
  }
  return { hit: true, killed: false, damage: hit.damage, knockedDown: fell };
}
