import { CONFIG } from '@peak/game-config';
import type { RestActivity } from './mainCharacterTypes';
import type { HeroState } from './heroState';
import type { HeroRig } from './heroRig';
import { createRevengeState } from './revengeState';

/** Rest pose change: stand up out of the old rest clip, then loop the new one (or none). */
export function setRestActivity(state: HeroState, rig: HeroRig, name: RestActivity | null): void {
  const { animator } = rig;
  if (!state.alive || state.downed) return;
  if (name === state.restActivity) return;
  const prev = state.restActivity;
  state.restActivity = name;
  if (prev === 'lieIdle' && name !== 'lieIdle') {
    animator.setActivity(null);
    animator.playFull('lieStandUp', { fadeIn: 0.06, fadeOut: 0.14 });
  } else if (prev === 'sitIdle' && name !== 'sitIdle') {
    animator.setActivity(null);
    animator.playFull('sitChairStandUp', { fadeIn: 0.06, fadeOut: 0.14 });
  } else if (prev === 'sitFloorIdle' && name !== 'sitFloorIdle') {
    animator.setActivity(null);
    animator.playFull('sitFloorStandUp', { fadeIn: 0.06, fadeOut: 0.14 });
  }
  if (!name) {
    if (prev == null) animator.setActivity(null);
    return;
  }
  // Enter rest: loop activity (Lie_Down / Sit_Chair_Down available via playFull).
  // Camp floor sit starts already seated — skip Sit_Floor_Down.
  animator.setActivity(name);
}

/** Start the camp floor stand-up: rest ends now, input stays locked for the clip length. */
export function beginCampStandUp(state: HeroState, rig: HeroRig): void {
  if (!state.alive || state.downed) return;
  if (state.campStandUpLeft > 0) return;
  if (state.restActivity !== 'sitFloorIdle') return;
  setRestActivity(state, rig, null);
  state.campStandUpLeft = Math.max(rig.clips.sitFloorStandUp.duration, 0.35);
}

export function tickCampStandUp(state: HeroState, dt: number): void {
  if (state.campStandUpLeft <= 0) return;
  state.campStandUpLeft = Math.max(0, state.campStandUpLeft - dt);
}

/** Reset every hero system to full HP at `spawnPos` (invulnerable for the respawn window). */
export function respawn(
  state: HeroState,
  rig: HeroRig,
  spawnPos: { x: number; y: number; z: number },
): void {
  const {
    body, mesh, prevPos, visualLag, maxHp, animator, stamina, dash, jump, loco,
    clayRig, command, resetCombat, motion,
  } = rig;
  stamina.reset();
  state.revengeState = createRevengeState();
  state.plantedAt = null;
  state.hp = maxHp;
  state.healShown = 0;
  state.alive = true;
  state.downed = false;
  state.restActivity = null;
  state.campStandUpLeft = 0;
  animator.setActivity(null);
  state.seat = null;
  state.seatBlend = 0;
  state.iFrames = CONFIG.hp.respawnInvulnSec;
  state.hitstun = 0;
  state.sinceHurt = 999;
  state.knockVx = 0;
  state.knockVz = 0;
  state.lastMoveX = 0;
  state.lastMoveZ = 0;
  state.verticalVelocity = 0;
  dash.reset();
  jump.reset();
  loco.reset();
  clayRig.reset();
  command.reset();
  resetCombat();
  motion.setDashOverlay('idle');
  state.prevYaw = 0;
  state.wasGrounded = true;
  motion.reset();
  animator.stopOneShots();
  body.setNextKinematicTranslation({
    x: spawnPos.x,
    y: spawnPos.y,
    z: spawnPos.z,
  });
  body.setTranslation({ x: spawnPos.x, y: spawnPos.y, z: spawnPos.z }, true);
  mesh.position.set(spawnPos.x, spawnPos.y, spawnPos.z);
  prevPos.set(spawnPos.x, spawnPos.y, spawnPos.z);
  visualLag.snap(0, 0, 0);
}
