import { CONFIG, COMBAT_TUNING } from '@peak/game-config';
import type { CombatEvents } from '../combat/events';
import type { Damageable } from '../combat/melee';
import type { InputActions } from '../input/actions';
import { playFlipCue, playMoveCue, playMoveWindupCue } from '../audio/moveSfx';
import { isSwordMove } from './CombatAnimator';
import { isRevenge, revengeMove } from './revengeState';
import type { HeroState } from './heroState';
import type { HeroRig } from './heroRig';

/** Outer locals of the hero update that the strike step reads. */
export type StrikeFlags = {
  revengeOn: boolean;
  dashing: boolean;
  airDashing: boolean;
};

/** What the strike step hands the movement and landing steps. */
export type StrikeResult = {
  hopak: ReturnType<HeroRig['combat']['move']>;
  hopakU: number;
  combatTick: ReturnType<HeroRig['combat']['tick']>;
  hopakLaunch: boolean;
};

/** Combo jump press, grounded and safe-spot bookkeeping, strike start and sweep. */
export function stepStrikes(
  state: HeroState,
  rig: HeroRig,
  dt: number,
  input: InputActions,
  events: CombatEvents,
  hostiles: readonly Damageable[],
  f: StrikeFlags,
): StrikeResult {
  const { revengeOn, dashing, airDashing } = f;
  const {
    body, controller, combat, combatPhysics, combatSystem, combatCtx, heroBlend, loco,
    visualLag, facing, feetY, pushGroundBurst, capsuleRadius, command, jump,
  } = rig;

  if (
    combat.state() === 'GROUND_COMBO' &&
    !revengeOn &&
    controller.computedGrounded() &&
    input.consumeJump()
  ) {
    combat.press('jump');
  }
  combatCtx.grounded = controller.computedGrounded();
  const fallen = body.translation();
  if (combatCtx.grounded) {
    state.safeSpot = { x: fallen.x, y: fallen.y, z: fallen.z };
  } else if (fallen.y < CONFIG.player.voidY && state.safeSpot) {
    // shortcut: returns to the last grounded spot, which can be the edge itself; a sprint still aimed at the void falls again.
    body.setTranslation({ x: state.safeSpot.x, y: state.safeSpot.y + 0.5, z: state.safeSpot.z }, true);
    state.verticalVelocity = 0;
    state.knockVx = 0;
    state.knockVz = 0;
  }
  combatCtx.canStart =
    state.revengeState.phase !== 'returning' &&
    !dashing &&
    !airDashing &&
    !command.active() &&
    !jump.blocksDash() &&
    state.hitstun <= 0;
  const combatTick = combat.tick(dt, combatCtx, state.vaultClip);
  if (combatTick.ended) {
    // Touchdown fires once the feet are back on the ground (see below).
    if (state.vaultMove) state.vaultLanding = true;
    state.vaultMove = false;
    combatPhysics.end();
    heroBlend.leave();
  }
  const hopak = combat.move();
  const hopakU = combat.progress();
  if (hopak && combatTick.began) {
    combatSystem.beginSwing();
    playMoveCue(combatTick.began);
    playMoveWindupCue(combatTick.began);
    playFlipCue(combatTick.began);
    state.swingHit = false;
    state.swingMissed = false;
    const vaulting = hopak.state === 'VAULT';
    const fx = Math.sin(state.yaw);
    const fz = Math.cos(state.yaw);
    combatPhysics.begin(
      hopak,
      vaulting ? state.vaultX * fz - state.vaultZ * fx : 0,
      vaulting ? state.vaultX * fx + state.vaultZ * fz : 1,
      combatCtx.grounded,
    );
    state.vaultMove = vaulting;
    state.vaultRunM = 0;
    state.ghostRunM = 0;
    state.vaultLanding = false;
    if (vaulting) {
      const t = body.translation();
      events.push({
        kind: 'dashStart',
        x: t.x,
        y: feetY(t.y),
        z: t.z,
        dirX: state.vaultX,
        dirZ: state.vaultZ,
      });
      if (combatCtx.grounded) {
        pushGroundBurst(events, 'launch', undefined, undefined, COMBAT_TUNING.juice.vault.takeoffPower);
      }
    }
    if (hopak.impulse) {
      // Facing direction, as the curve lunge used during the strike.
      combatPhysics.launchImpulse(hopak, fx, fz);
      heroBlend.noteAttack();
      // The mesh lags the kick: its spring starts opposite the impulse and settles back.
      const gain = COMBAT_TUNING.visualRoot.impulseLagGain;
      visualLag.velocity.x -= combatPhysics.impulse.x * gain;
      visualLag.velocity.z -= combatPhysics.impulse.y * gain;
    }
    // Kill carried run speed so the lunge distance is the authored one.
    loco.tickPlanar({
      dt,
      desiredX: 0,
      desiredZ: 0,
      maxSpeed: 0,
      sprint: false,
      grounded: combatCtx.grounded,
      locked: true,
    });
    state.lastMoveX = 0;
    state.lastMoveZ = 0;
    if (hopak.state === 'AIR_COMBO') {
      state.jumpCutArmed = false;
      state.verticalVelocity = combatPhysics.hoverEntryVy(state.verticalVelocity);
    }
  }
  const hopakLaunch = !!hopak?.launchesAirborne && combatTick.strikeBegan;
  if (hopak?.slam && combatTick.strikeBegan && !combatCtx.grounded) {
    state.verticalVelocity = -COMBAT_TUNING.slamVelocity;
  }
  if (hopak && combatTick.strikeBegan && !isRevenge(state.revengeState)) {
    // Strike start: whoosh for every string; heavy blows stomp when grounded.
    // The double-Shift vault has its own move cue; a generic swing whoosh on top would stack swings.
    if (hopak.state !== 'VAULT') events.push({ kind: 'swing', source: 'mainCharacter', role: 'hero' });
    if (controller.computedGrounded()) {
      // Heavy chops and the double-Shift vault kick full dust; other strings use the tuned power.
      const full = hopak.state === 'VAULT' || hopak.hit?.weight === 'heavy';
      pushGroundBurst(events, 'impact', undefined, undefined, full ? 1 : COMBAT_TUNING.juice.strikeDustPower);
    }
    // Sword strikes part soft foliage (main.ts), as the saber always did.
    if (isSwordMove(combat.moveId())) {
      events.push({ kind: 'slashActive', source: 'mainCharacter' });
    }
    if (hopak.hit?.weight === 'heavy' && controller.computedGrounded()) {
      const t = body.translation();
      const f = facing();
      events.push({
        kind: 'groundBurst',
        force: 'stomp',
        x: t.x + f.x * capsuleRadius,
        y: feetY(t.y),
        z: t.z + f.z * capsuleRadius,
        dirX: f.x,
        dirZ: f.z,
      });
    }
  }
  if (hopak) {
    const at = body.translation();
    const sword = isSwordMove(combat.moveId());
    const landed = combatSystem.sweep(
      isRevenge(state.revengeState)
        ? revengeMove(hopak)
        : hopak,
      combat.prevProgress(),
      hopakU,
      at.x,
      at.y,
      at.z,
      state.yaw,
      hostiles,
      events,
      // Loot weapon damage applies to the sword strings only; kicks are barefoot.
      sword ? state.weaponDamageScale : 1,
    );
    if (landed > 0) state.swingHit = true;
    else if (sword && !state.swingHit && !state.swingMissed && hopak.hit && hopakU >= hopak.hit.activeWindow[1]) {
      state.swingMissed = true;
      events.push({ kind: 'miss', source: 'mainCharacter' });
    }
    if (landed > 0 && hopak.hit?.stall) {
      combatPhysics.stall();
      state.verticalVelocity = combatPhysics.hoverEntryVy(state.verticalVelocity);
    }
  }

  return { hopak, hopakU, combatTick, hopakLaunch };
}
