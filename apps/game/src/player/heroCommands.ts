import type { HeroGestureKind } from '@peak/game-config';
import type { HeroState } from './heroState';
import type { HeroRig } from './heroRig';

/** Command-wheel gesture start: plant, bark, then the command clip. False if the hero cannot start one now. */
export function beginCommandGesture(
  state: HeroState,
  rig: HeroRig,
  kind: HeroGestureKind,
  onPeak: () => void,
): boolean {
  const { controller, dash, jump, command, combat, motion, animator, reducedMotion } = rig;
  if (!state.alive || state.downed) return false;
  if (state.restActivity === 'sitFloorIdle' || state.campStandUpLeft > 0) return false;
  if (dash.active() || jump.active() || command.active() || combat.active()) {
    return false;
  }
  if (!controller.computedGrounded()) return false;
  const began = command.tryBegin(kind, onPeak, reducedMotion);
  if (!began) return false;
  motion.impulseBark();
  animator.playFull(began.clip, {
    startAt: 0,
    timeScale: began.timeScale,
    fadeIn: 0.05,
    fadeOut: began.kind === 'horn' ? 0.14 : 0.12,
    endAt: began.endAt,
    hold: began.kind === 'horn',
  });
  return true;
}

/** Drop a live gesture. `firePeak` keeps a pending order/horn from vanishing. */
export function cancelCommandGesture(rig: HeroRig, firePeak = false): void {
  const { command, animator } = rig;
  if (!command.active()) return;
  command.interrupt(firePeak);
  animator.releaseFullBodyOneShot(0.1);
}

/** Floor loot `E`: full-body PickUp. */
export function playPickup(state: HeroState, rig: HeroRig): void {
  const { command, combat, animator } = rig;
  if (!state.alive || state.downed || command.active() || combat.active()) return;
  animator.playFull('pickup', { fadeIn: 0.05, fadeOut: 0.12 });
}

/** Chest / use `E`: full-body Interact. */
export function playInteract(state: HeroState, rig: HeroRig): void {
  const { command, combat, animator } = rig;
  if (!state.alive || state.downed || command.active() || combat.active()) return;
  animator.playFull('interact', { fadeIn: 0.05, fadeOut: 0.12 });
}
