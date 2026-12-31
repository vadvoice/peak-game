import { CONFIG } from '@peak/game-config';
import type { HeroState } from './heroState';
import type { HeroRig } from './heroRig';
import type { CannonPose } from './heroCarry';
import { CANNON_BLEND_SEC, CANNON_LEAD_IN_SEC, cannonGait } from './heavyPose';

/** Cannon carry pose: the PickUp clip for pile and load, then the grip, aim or carry stance. */
export function applyCarryPose(
  state: HeroState,
  rig: HeroRig,
  pose: CannonPose,
  progress: number,
  dir = 0,
): void {
  const { clips, animator, heavy } = rig;
  if (pose !== state.carryPose) {
    const wasOneShot = state.carryPose === 'pickup' || state.carryPose === 'load';
    if (pose === 'pickup' || pose === 'load') {
      // Stretch the PickUp clip over the phase: pickupSec for the pile, loadSec for seating.
      const sec = pose === 'pickup' ? CONFIG.cannon.pickupSec : CONFIG.cannon.loadSec;
      animator.playFull('pickup', {
        fadeIn: 0.05,
        fadeOut: CANNON_BLEND_SEC,
        timeScale: clips.pickup.duration / sec,
      });
    } else if (wasOneShot) {
      animator.releaseFullBodyOneShot(CANNON_BLEND_SEC);
      if (state.carryPose === 'load') state.weaponHoldSec = CANNON_BLEND_SEC;
    }
    // Aim lead-in: after load the grip holds briefly before the aim (no-pose) state.
    state.leadInSec = state.carryPose === 'load' && pose === 'none' ? CANNON_LEAD_IN_SEC : 0;
    state.carryPose = pose;
  }
  const shown: CannonPose = state.leadInSec > 0 && pose === 'none' ? 'grip' : pose;
  animator.setGait(cannonGait(shown));
  if (shown === 'carry') animator.setBrace(true, 'holdingC');
  else if (shown === 'push' || shown === 'pull' || shown === 'grip') animator.setBrace(true, 'holding');
  else animator.setBrace(false);
  heavy.set(shown, progress, dir);
}
