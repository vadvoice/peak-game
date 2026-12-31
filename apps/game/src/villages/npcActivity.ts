import {
  BRAIN_NPC,
  CONFIG,
  Layers,
  type HubActivityKind,
  type HubActivityPoi,
} from '@peak/game-config';
import {
  createCycleState,
  VILLAGER_BRAIN,
  type Brain,
  type NpcThreat,
  type VillagerCtx,
} from '@peak/sim';
import { createNpc, type Npc } from '../npc/component';
import type { NpcModel } from '../npc/model';
import type { HitResult, MeleeHit } from '../combat/melee';
import type { PhysicsWorld } from '../physics/world';
import type { ActivitySlotBook } from '../ai/activityCycle';
import { steerVelocityAroundObstacles } from '../ai/obstacleSteer';
import type { ActivityAnimName } from '../units/characterAnimator';
import { maybeHopAfterBlockedMove, moveAlly } from '../units/allyMove';
import type { Villager } from '../units/villager';

/** Anything a villager runs from: a live hostile body. */
export type Foe = {
  readonly alive: boolean;
  position(): { x: number; y: number; z: number };
  takeHit(hit: MeleeHit): HitResult;
};

export type ActivityNpc = Villager & {
  /** The NPC component: the civilian brain and its context. The body (Villager) is driven by driveNpcBody. */
  component: Npc<VillagerCtx>;
  brain: Brain<VillagerCtx>;
  ctx: VillagerCtx;
  /** Read-only view for worldAudio.tickHubPoiAudio (phase, actKind). */
  activity: { readonly phase: 'act' | 'travel'; readonly actKind: HubActivityKind };
  activityAnim: ActivityAnimName | null;
  /** Unique owner id for exclusive seat book. */
  activityOwner: number;
  /** Sim / anim time not yet applied while off-screen (see life/lod.ts). */
  simAcc: number;
  animAcc: number;
};

export function animForActivity(kind: string): ActivityAnimName | null {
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

/** Give a villager body its civilian brain (hub cycle + danger reactions). */
export function attachVillagerBrain(
  base: Villager,
  owner: number,
  home: { x: number; z: number },
  seats: ActivitySlotBook,
  pois: readonly HubActivityPoi[] = CONFIG.hub.activities,
): ActivityNpc {
  const ctx: VillagerCtx = {
    t: BRAIN_NPC.villager,
    walkSpeed: CONFIG.hub.walkSpeed,
    rand: Math.random,
    owner,
    seats,
    pois,
    cycle: createCycleState(owner, home.x, home.z, BRAIN_NPC.villager),
    x: 0,
    z: 0,
    threats: [],
    clearSec: 0,
    vx: 0,
    vz: 0,
    faceX: 0,
    faceZ: 0,
  };
  // The visual is the villager's CharacterAnimator (a state machine, not a mixer). The model component wraps it:
  // play(activity) sets the activity. The body (base.mesh) is placed by its physics body, so the component does not pose it.
  const model: NpcModel = {
    inst: base.visual,
    play(name) {
      base.animator.setActivity(name as ActivityAnimName | null);
      return null;
    },
  };
  const component = createNpc<VillagerCtx>({
    def: VILLAGER_BRAIN,
    ctx,
    model,
    holder: base.mesh,
    place: false,
    yaw: base.yaw,
    faceEase: BRAIN_NPC.faceEase,
  });
  const brain = component.brain;
  return Object.assign(base, {
    component,
    brain,
    ctx,
    activity: {
      get phase(): 'act' | 'travel' {
        return brain.state === 'act' ? 'act' : 'travel';
      },
      get actKind(): HubActivityKind {
        return ctx.cycle.actKind as HubActivityKind;
      },
    },
    activityAnim: null,
    activityOwner: owner,
    simAcc: 0,
    animAcc: 0,
  });
}

/** Hostile bodies plus timed noise blasts, as threats for every villager this frame. */
export function createThreatSource(foes?: () => readonly Foe[]) {
  const noises: { x: number; z: number; sec: number }[] = [];
  const threats: NpcThreat[] = [];
  return {
    noise(x: number, z: number): void {
      noises.push({ x, z, sec: BRAIN_NPC.villager.noiseSec });
    },
    collect(dt: number): readonly NpcThreat[] {
      threats.length = 0;
      for (const f of foes?.() ?? []) {
        if (!f.alive) continue;
        const p = f.position();
        threats.push({ x: p.x, z: p.z, radiusM: BRAIN_NPC.villager.hostileReachM });
      }
      for (let i = noises.length - 1; i >= 0; i--) {
        const n = noises[i]!;
        n.sec -= dt;
        if (n.sec <= 0) {
          noises.splice(i, 1);
          continue;
        }
        threats.push({ x: n.x, z: n.z, radiusM: BRAIN_NPC.villager.noiseReachM });
      }
      return threats;
    },
  };
}

/**
 * Move one body by its brain intent: steer around obstacles, KCC move, hop when blocked,
 * ease the yaw toward the face direction.
 */
export function driveNpcBody(
  physics: PhysicsWorld,
  npc: Villager,
  vx: number,
  vz: number,
  faceX: number,
  faceZ: number,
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
  let sx = vx;
  let sz = vz;
  if (sx * sx + sz * sz > 1e-6) {
    const steered = steerVelocityAroundObstacles(
      physics.rapier,
      physics.world,
      npc,
      Layers.ALLY,
      capsule,
      whiskers,
      sx,
      sz,
    );
    sx = steered.vx;
    sz = steered.vz;
  }
  const before = npc.body.translation();
  moveAlly(npc, sx, sz, dt);
  const after = npc.body.translation();
  maybeHopAfterBlockedMove(
    npc,
    physics.rapier,
    physics.world,
    sx,
    sz,
    after.x - before.x,
    after.z - before.z,
    dt,
  );

  if (Math.hypot(faceX, faceZ) > 1e-3) {
    const targetYaw = Math.atan2(faceX, faceZ);
    let delta = targetYaw - npc.yaw;
    while (delta > Math.PI) delta -= Math.PI * 2;
    while (delta < -Math.PI) delta += Math.PI * 2;
    npc.yaw += delta * Math.min(1, BRAIN_NPC.faceEase * dt);
  }
}

/** Drive one civilian for a physics step: percepts in, brain step, body and anim out. */
export function stepActivityNpc(
  physics: PhysicsWorld,
  npc: ActivityNpc,
  dt: number,
  threats: readonly NpcThreat[],
): void {
  npc.component.think(dt, (c) => {
    const t = npc.body.translation();
    c.x = t.x;
    c.z = t.z;
    c.threats = threats;
  });
  driveNpcBody(physics, npc, npc.ctx.vx, npc.ctx.vz, npc.ctx.faceX, npc.ctx.faceZ, dt);

  const s = npc.brain.state;
  const want: ActivityAnimName | null =
    s === 'act'
      ? animForActivity(npc.ctx.cycle.actKind)
      : s === 'cower'
        ? 'crouching'
        : null;
  if (want !== npc.activityAnim) {
    npc.activityAnim = want;
    npc.component.model?.play(want);
  }
}
