import { CONFIG, type HostileDutyKind } from '@peak/game-config';
import type { CharacterAnimator } from '../units/characterAnimator';
import type { EnemyBrainState, PartyTarget } from './enemyBrain';
import {
  DUTY_ACTIVITY,
  fortDutyBook,
  resumeHostileDutyHome,
  stepHostileDuty,
  type HostileDutyState,
} from './hostileDuty';

export function partyInRadius(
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

export type DutyBodyDeps = {
  dt: number;
  x: number;
  z: number;
  ownerId: number;
  duty: HostileDutyState;
  canBlock: boolean;
  animator: CharacterAnimator;
  /** Drop any attack token this hostile holds (duty never fights). */
  releaseTokens: () => void;
  /** Walk the authored home post if leashed (brain `out.resumeHome`). */
  resumeHome: boolean;
  setLinvelSteered: (vx: number, vz: number, lookAhead?: number) => void;
  faceToward: (tx: number, tz: number, dt: number) => void;
  setBlocking: (on: boolean) => void;
};

/** Drive one duty leg (travel or act) for the body. Returns the horizontal speed. */
export function stepDutyBody(deps: DutyBodyDeps): number {
  deps.releaseTokens();
  if (deps.resumeHome && deps.duty.activityId === null && deps.duty.phase === 'travel') {
    resumeHostileDutyHome(deps.duty, deps.ownerId, fortDutyBook());
  }
  const step = stepHostileDuty(deps.duty, deps.ownerId, fortDutyBook(), deps.x, deps.z, deps.dt);
  deps.setLinvelSteered(step.vx, step.vz, 2);
  const len = Math.hypot(step.faceX, step.faceZ);
  if (len > 1e-3) {
    deps.faceToward(deps.x + (step.faceX / len) * 2, deps.z + (step.faceZ / len) * 2, deps.dt);
  } else if (step.acting) {
    deps.faceToward(
      deps.x + Math.sin(deps.duty.faceYaw) * 2,
      deps.z + Math.cos(deps.duty.faceYaw) * 2,
      deps.dt,
    );
  }
  syncDutyPresentation(deps, step.acting, step.actKind, step.actTimer);
  return step.speed;
}

function syncDutyPresentation(
  deps: DutyBodyDeps,
  acting: boolean,
  actKind: HostileDutyKind,
  actTimer: number,
): void {
  const longStand =
    acting &&
    (actKind === 'post' || actKind === 'lookout') &&
    actTimer > 8;
  deps.animator.setIdleB(longStand);
  if (acting && actKind === 'drill' && deps.canBlock) {
    deps.setBlocking(actTimer > 1.2);
  } else {
    deps.setBlocking(false);
  }
  // Set the act clip once per change; leg end (travel or stand) clears it. Brace duty never sees a null clip, so it keeps its brace.
  const want = acting ? DUTY_ACTIVITY[actKind] : null;
  if (want !== deps.duty.clip) {
    deps.duty.clip = want;
    deps.animator.setActivity(want);
  }
}

/** A loud blast at (x, z) pulls every peaceful hostile inside noiseLure.radiusM toward it. */
export function lureHostiles(
  enemies: ReadonlyArray<{
    alive: boolean;
    brain: EnemyBrainState;
    position(): { x: number; y: number; z: number };
  }>,
  x: number,
  z: number,
): void {
  const { radiusM, sec } = CONFIG.enemy.noiseLure;
  for (const e of enemies) {
    if (!e.alive || e.brain.phase !== 'duty') continue;
    const p = e.position();
    if (Math.hypot(p.x - x, p.z - z) > radiusM) continue;
    e.brain.lure = { x, z, timer: sec };
  }
}
