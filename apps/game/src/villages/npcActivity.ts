import { CONFIG, Layers, type HubActivityKind } from '@peak/game-config';
import {
  stepActivityCycle,
  type ActivityCycleState,
  type ActivitySlotBook,
} from '../ai/activityCycle';
import { steerVelocityAroundObstacles } from '../ai/obstacleSteer';
import type { PhysicsWorld } from '../physics/world';
import type { ActivityAnimName } from '../units/characterAnimator';
import { maybeHopAfterBlockedMove, moveAlly } from '../units/allyMove';
import type { Villager } from '../units/villager';

export type ActivityNpc = Villager & {
  activity: ActivityCycleState;
  activityAnim: ActivityAnimName | null;
  /** Unique owner id for exclusive seat book. */
  activityOwner: number;
  /** Sim / anim time not yet applied while off-screen (see life/lod.ts). */
  simAcc: number;
  animAcc: number;
};

const YAW_EASE = 8;

export function animForActivity(kind: HubActivityKind): ActivityAnimName | null {
  switch (kind) {
    case 'relax':
      return 'sitIdle';
    case 'blacksmith':
      return 'hammering';
    case 'horseCare':
      return 'interact';
    default:
      return null;
  }
}

/** Drive one activity NPC for a physics step (steer + move + face + anim swap). */
export function stepActivityNpc(
  physics: PhysicsWorld,
  npc: ActivityNpc,
  book: ActivitySlotBook,
  dt: number,
): void {
  const whiskers = {
    angleDeg: CONFIG.party.chargeWhiskerAngleDeg,
    length: Math.min(2.2, CONFIG.party.chargeWhiskerLength),
  };
  const capsule = {
    halfHeight: CONFIG.party.capsuleHalfHeight,
    radius: CONFIG.party.capsuleRadius,
  };

  const t = npc.body.translation();
  const step = stepActivityCycle(
    npc.activity,
    npc.activityOwner,
    book,
    t.x,
    t.z,
    dt,
  );
  let vx = step.vx;
  let vz = step.vz;
  if (vx * vx + vz * vz > 1e-6) {
    const steered = steerVelocityAroundObstacles(
      physics.rapier,
      physics.world,
      npc,
      Layers.ALLY,
      capsule,
      whiskers,
      vx,
      vz,
    );
    vx = steered.vx;
    vz = steered.vz;
  }
  const before = npc.body.translation();
  moveAlly(npc, vx, vz, dt);
  const after = npc.body.translation();
  maybeHopAfterBlockedMove(
    npc,
    physics.rapier,
    physics.world,
    vx,
    vz,
    after.x - before.x,
    after.z - before.z,
    dt,
  );

  const flen = Math.hypot(step.faceX, step.faceZ);
  if (flen > 1e-3) {
    const targetYaw = Math.atan2(step.faceX, step.faceZ);
    let delta = targetYaw - npc.yaw;
    while (delta > Math.PI) delta -= Math.PI * 2;
    while (delta < -Math.PI) delta += Math.PI * 2;
    npc.yaw += delta * Math.min(1, YAW_EASE * dt);
  }

  const want =
    npc.activity.phase === 'act' ? animForActivity(npc.activity.actKind) : null;
  if (want !== npc.activityAnim) {
    npc.activityAnim = want;
    npc.animator.setActivity(want);
  }
}
