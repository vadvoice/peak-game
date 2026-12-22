import { CONFIG, type HostileDutyKind } from '@peak/game-config';
import type { CharacterAnimator } from '../units/characterAnimator';
import type { ResolvedHostileProfile } from '../units/hostileArchetype';
import { beginHostileAlert, stepHostileAlert } from './hostileAlert';
import type { AttackTokens, EnemyBrainState, PartyTarget } from './enemyBrain';
import {
  fortDutyBook,
  resumeHostileDutyHome,
  stepHostileDuty,
  type HostileDutyState,
} from './hostileDuty';

export type EnemyPeaceDeps = {
  dt: number;
  x: number;
  z: number;
  brain: EnemyBrainState;
  duty: HostileDutyState;
  ownerId: number;
  profile: ResolvedHostileProfile;
  animator: CharacterAnimator;
  party: readonly PartyTarget[];
  tokens: AttackTokens;
  setLinvelSteered: (vx: number, vz: number, lookAhead?: number) => void;
  setLinvelXZ: (vx: number, vz: number) => void;
  faceToward: (tx: number, tz: number, dt: number) => void;
  setBlocking: (on: boolean) => void;
  horizontalSpeedOut: { value: number };
  /** Fired once when duty notices aggro (peace → alert). */
  emitHostileAlert?: () => void;
};

function partyInRadius(
  x: number,
  z: number,
  party: readonly PartyTarget[],
  radius: number,
): PartyTarget | null {
  let best: PartyTarget | null = null;
  let bestD = radius;
  for (const p of party) {
    if (!p.alive) continue;
    const pos = p.position();
    const d = Math.hypot(pos.x - x, pos.z - z);
    if (d <= bestD) {
      bestD = d;
      best = p;
    }
  }
  return best;
}

function syncDutyPresentation(
  deps: EnemyPeaceDeps,
  acting: boolean,
  actKind: HostileDutyKind,
  actTimer: number,
): void {
  const longStand =
    acting &&
    (actKind === 'post' || actKind === 'lookout') &&
    actTimer > 8;
  deps.animator.setIdleB(longStand);
  if (acting && actKind === 'drill' && deps.profile.canBlock) {
    deps.setBlocking(actTimer > 1.2);
  } else if (deps.brain.phase === 'duty') {
    deps.setBlocking(false);
  }
}

/** Leash exceeded — walk toward home post duty, not spawn freeze. */
export function tickEnemyLeashReturn(deps: EnemyPeaceDeps): void {
  const { brain, duty, ownerId, dt } = deps;
  deps.tokens.release(deps.ownerId);
  brain.focus = null;
  brain.phase = 'duty';
  if (duty.activityId === null && duty.phase === 'travel') {
    resumeHostileDutyHome(duty, ownerId, fortDutyBook());
  }
  const step = stepHostileDuty(
    duty,
    ownerId,
    fortDutyBook(),
    deps.x,
    deps.z,
    dt,
  );
  deps.setLinvelSteered(step.vx, step.vz, 2);
  if (Math.hypot(step.faceX, step.faceZ) > 1e-3) {
    const len = Math.hypot(step.faceX, step.faceZ);
    deps.faceToward(
      deps.x + (step.faceX / len) * 2,
      deps.z + (step.faceZ / len) * 2,
      dt,
    );
  }
  deps.horizontalSpeedOut.value = step.speed;
  syncDutyPresentation(deps, step.acting, step.actKind, step.actTimer);
}

/**
 * Peace loop when inside leash and no active combat phase.
 * Returns true if the frame is fully handled (no chase this tick).
 */
export function tickEnemyPeace(deps: EnemyPeaceDeps): boolean {
  const cfg = CONFIG.enemy;
  const aggro = partyInRadius(deps.x, deps.z, deps.party, cfg.aggroRadius);

  if (!aggro) {
    deps.brain.phase = 'duty';
    deps.brain.focus = null;
    deps.tokens.release(deps.ownerId);
    const step = stepHostileDuty(
      deps.duty,
      deps.ownerId,
      fortDutyBook(),
      deps.x,
      deps.z,
      deps.dt,
    );
    deps.setLinvelSteered(step.vx, step.vz, 2);
    if (Math.hypot(step.faceX, step.faceZ) > 1e-3) {
      const len = Math.hypot(step.faceX, step.faceZ) || 1;
      deps.faceToward(
        deps.x + (step.faceX / len) * 2,
        deps.z + (step.faceZ / len) * 2,
        deps.dt,
      );
    } else if (step.acting) {
      deps.faceToward(
        deps.x + Math.sin(deps.duty.faceYaw) * 2,
        deps.z + Math.cos(deps.duty.faceYaw) * 2,
        deps.dt,
      );
    }
    deps.horizontalSpeedOut.value = step.speed;
    syncDutyPresentation(deps, step.acting, step.actKind, step.actTimer);
    return true;
  }

  if (deps.brain.phase === 'duty') {
    deps.brain.phase = 'alert';
    deps.brain.timer = beginHostileAlert();
    releaseDutyTravel(deps);
    deps.emitHostileAlert?.();
  }

  if (deps.brain.phase === 'alert') {
    const { step, timerSec } = stepHostileAlert(
      deps.x,
      deps.z,
      aggro,
      deps.brain.timer,
      deps.dt,
      deps.profile.canBlock,
    );
    deps.brain.timer = timerSec;
    deps.setLinvelXZ(0, 0);
    deps.horizontalSpeedOut.value = 0;
    if (Math.hypot(step.faceX, step.faceZ) > 1e-3) {
      const len = Math.hypot(step.faceX, step.faceZ);
      deps.faceToward(
        deps.x + (step.faceX / len) * 2,
        deps.z + (step.faceZ / len) * 2,
        deps.dt,
      );
    }
    deps.setBlocking(step.brace);
    deps.animator.setIdleB(false);
    if (!step.readyForChase) return true;
  }

  return false;
}

function releaseDutyTravel(deps: EnemyPeaceDeps): void {
  const book = fortDutyBook();
  if (deps.duty.activityId) {
    book.release(deps.duty.activityId, deps.ownerId);
    deps.duty.activityId = null;
  }
  deps.duty.phase = 'travel';
}

/** Neighbour wake — alert before chase. */
export function wakeHostileToAlert(brain: EnemyBrainState): void {
  if (
    brain.phase === 'duty' ||
    brain.phase === 'alert'
  ) {
    brain.phase = 'alert';
    brain.timer = beginHostileAlert();
  }
}