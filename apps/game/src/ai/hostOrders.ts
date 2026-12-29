import { BRAIN_SQUAD, CONFIG } from '@peak/game-config';
import {
  createSquadAgent,
  stepBrain,
  switchState,
  type SquadAgent,
  type SquadFriend,
  type SquadThreat,
} from '@peak/sim';
import type { Damageable } from '../combat/melee';
import { cancelAllySwing, type Ally } from '../units/ally';
import { playAllyAck } from '../audio/allySfx';
import { allyFightRange, isRangedRole } from '../units/squadRole';
import type { PhysicsWorld } from '../physics/world';
import { Layers } from '../physics/layers';
import {
  computeHoldFrontArc,
  nearestHostileCluster,
  type MainCharacterPose,
  type SlotXZ,
} from './formation';
import type { Order } from './orders';
import {
  avoidRushDirection,
  steerVelocityAroundObstacles,
} from './obstacleSteer';

/** Steering handed back to squad.ts, which adds separation, trail fallback and stuck recovery. */
export type HostSteer = {
  vx: number;
  vz: number;
  /** Absolute yaw to ease toward; null = leave to caller. */
  yaw: number | null;
  /** Upper-body brace (Hold settled). */
  brace: boolean;
  /** May start/continue melee this frame. */
  allowMelee: boolean;
  /** Threat the member is fighting (melee/ranged focus), null = nearest. */
  focus: Damageable | null;
};

export type HostOrdersBrain = {
  /** Call when the player issues a non-none order: every member hears, acks, then acts by role. */
  broadcast: (
    order: Exclude<Order, 'none'>,
    allies: readonly Ally[],
    pose: MainCharacterPose,
  ) => void;
  /** Call when order clears to none (toggle / Esc / empty Charge). */
  clear: (allies: readonly Ally[]) => void;
  /** Grow the per-member brain list to match `allies`. */
  ensureCapacity: (allies: readonly Ally[]) => void;
  /** Drop the brain of a removed (corpse) member. */
  removeAt: (index: number) => void;
  /** Per-frame snapshot (threats, friends, Hold line, charge cluster). Returns true → auto clear Charge to none. */
  tickSquad: (
    dt: number,
    order: Order,
    pose: MainCharacterPose,
    heroDown: boolean,
    hostiles: readonly Damageable[],
    allies: readonly Ally[],
  ) => boolean;
  /** Steps one member's brain and returns its steering. */
  steerAlly: (
    index: number,
    ally: Ally,
    allies: readonly Ally[],
    order: Order,
    pose: MainCharacterPose,
    hostiles: readonly Damageable[],
    dt: number,
    hornMove: number,
  ) => HostSteer;
  faceYaw: () => number;
};

type MemberSlot = {
  agent: SquadAgent;
  lastState: string;
  orbitAngle: number;
  orbitR: number;
  orbitLeft: number;
};

function reactionDelay(distToHero: number, index: number): number {
  const jitter =
    (Math.random() * 2 - 1) * CONFIG.party.orderReactJitterSec +
    index * 0.02;
  return Math.max(
    0,
    CONFIG.party.orderReactBaseSec +
      distToHero * CONFIG.party.orderReactPerMeter +
      jitter,
  );
}

/** Personal orbit around the hero; reseeded now and then so the ring breathes. */
function reseedOrbit(slot: MemberSlot, index: number): void {
  const jitter = CONFIG.party.keepUpJitter;
  slot.orbitAngle = Math.random() * Math.PI * 2 + index * 1.37;
  slot.orbitR = Math.max(
    0.9,
    CONFIG.party.keepUpComfort + (Math.random() * 2 - 1) * jitter,
  );
  slot.orbitLeft =
    CONFIG.party.keepUpReseedSec * (0.55 + Math.random() * 0.9);
}

function makeSlot(ally: Ally, index: number): MemberSlot {
  const slot: MemberSlot = {
    agent: createSquadAgent(BRAIN_SQUAD, ally.role),
    lastState: 'escort',
    orbitAngle: 0,
    orbitR: 1,
    orbitLeft: 0,
  };
  reseedOrbit(slot, index);
  return slot;
}

const resetOrderAnims = (ally: Ally): void => {
  cancelAllySwing(ally);
  ally.animator.stopOneShots();
};

const playAck = (ally: Ally, index: number): void => {
  playAllyAck();
  const clip = index % 2 === 0 ? 'cheering' : 'waving';
  ally.animator.playFull(clip, {
    fadeIn: 0.05,
    fadeOut: 0.12,
    timeScale: 1.25,
    endAt: Math.min(CONFIG.party.orderAckSec + 0.05, 0.45),
  });
};

/** Animation hooks on entering a brain state (sound, clips). Movement stays in the brain. */
function onEnterState(ally: Ally, index: number, state: string, prev: string): void {
  if (state === 'ack') playAck(ally, index);
  else if (state === 'dodge') {
    cancelAllySwing(ally);
    ally.animator.releaseFullBodyOneShot();
    const dodgeScale = 1.15;
    ally.animator.playFull('dodgeForward', {
      fadeIn: 0.04,
      fadeOut: 0.1,
      timeScale: dodgeScale,
      endAt: CONFIG.party.chargeWindupSec * dodgeScale,
    });
  } else if (state === 'jog' && prev === 'dodge') {
    ally.animator.releaseFullBodyOneShot();
  }
}

/**
 * Cossack host brain: orders are a stance (anchor, leash, aggro) and each member's role brain
 * (packages/sim/src/brain/squad) decides how to keep it. This file feeds percepts and runs the intent.
 */
export function createHostOrdersBrain(
  physics: PhysicsWorld,
): HostOrdersBrain {
  const { rapier: RAPIER, world } = physics;
  const slots: MemberSlot[] = [];
  let holdFaceYaw = 0;
  let holdAnchorX = 0;
  let holdAnchorZ = 0;
  let holdAnchorInited = false;
  let noTargetTimer = 0;
  let heroDownNow = false;
  /** Per-frame shared snapshot every member reads. */
  const threats: SquadThreat[] = [];
  const threatPool: SquadThreat[] = [];
  const friends: SquadFriend[] = [];
  const friendPool: SquadFriend[] = [];
  let clusterPt: SlotXZ | null = null;

  const ensureCapacity = (allies: readonly Ally[]): void => {
    for (let i = slots.length; i < allies.length; i++) {
      slots.push(makeSlot(allies[i]!, i));
    }
  };

  const removeAt = (index: number): void => {
    slots.splice(index, 1);
  };

  const clear = (allies: readonly Ally[]): void => {
    noTargetTimer = 0;
    holdAnchorInited = false;
    for (let i = 0; i < allies.length; i++) {
      const s = slots[i];
      const ally = allies[i]!;
      if (s) {
        s.agent.ctx.mem.focusId = -1;
        switchState(s.agent.brain, s.agent.ctx, 'escort');
        s.lastState = 'escort';
      }
      ally.isGuarding = true;
      ally.clearChargeState();
      resetOrderAnims(ally);
    }
  };

  const broadcast = (
    order: Exclude<Order, 'none'>,
    allies: readonly Ally[],
    pose: MainCharacterPose,
  ): void => {
    ensureCapacity(allies);
    noTargetTimer = 0;
    holdAnchorX = pose.x;
    holdAnchorZ = pose.z;
    holdAnchorInited = true;

    for (let i = 0; i < allies.length; i++) {
      const ally = allies[i]!;
      const t = ally.body.translation();
      const dist = Math.hypot(pose.x - t.x, pose.z - t.z);
      const s = slots[i]!;
      const ctx = s.agent.ctx;
      ctx.mem.reactLeft = reactionDelay(dist, i);
      ctx.mem.focusId = -1;
      reseedOrbit(s, i);
      ally.clearChargeState();
      ally.isGuarding =
        order === 'charge' ? false : !(order === 'hold' && isRangedRole(ally.role));
      resetOrderAnims(ally);
      switchState(s.agent.brain, ctx, 'hear');
      s.lastState = 'hear';
    }
  };

  const whiskerSteer = (
    ally: Ally,
    vx: number,
    vz: number,
    distHint: number,
  ): { vx: number; vz: number } => {
    if (Math.hypot(vx, vz) < 0.05) return { vx, vz };
    return steerVelocityAroundObstacles(
      RAPIER,
      world,
      ally,
      Layers.ALLY,
      {
        halfHeight: CONFIG.party.capsuleHalfHeight,
        radius: CONFIG.party.capsuleRadius,
      },
      {
        angleDeg: CONFIG.party.chargeWhiskerAngleDeg,
        length: CONFIG.party.chargeWhiskerLength,
      },
      vx,
      vz,
      Math.max(distHint, 0.5),
    );
  };

  const updateHoldAnchor = (pose: MainCharacterPose, dt: number): void => {
    if (!holdAnchorInited) {
      holdAnchorX = pose.x;
      holdAnchorZ = pose.z;
      holdAnchorInited = true;
      return;
    }
    const lag = Math.max(0.05, CONFIG.party.holdAnchorLagSec);
    const k = 1 - Math.exp(-dt / lag);
    holdAnchorX += (pose.x - holdAnchorX) * k;
    holdAnchorZ += (pose.z - holdAnchorZ) * k;
  };

  /** Hold line: front arc for fighters, a rear arc behind for ranged. */
  /** Hold line facing: the front arc's face toward the threat cluster. Slots are built per member in commands/hold.ts. */
  const computeHoldLine = (
    pose: MainCharacterPose,
    hostiles: readonly Damageable[],
    allies: readonly Ally[],
  ): void => {
    const threat = nearestHostileCluster(pose, hostiles, CONFIG.party.holdClusterRadius);
    const anchorPose = { x: holdAnchorX, z: holdAnchorZ, yaw: pose.yaw };
    let fighterCount = 0;
    for (let i = 0; i < allies.length; i++) {
      if (!isRangedRole(allies[i]!.role)) fighterCount += 1;
    }
    holdFaceYaw = computeHoldFrontArc(
      anchorPose,
      threat,
      Math.max(fighterCount, 1),
      CONFIG.party.holdArcRadius,
      CONFIG.party.holdArcSpanRad,
    ).faceYaw;
  };

  /** Threat snapshot: alive hostiles within the widest stance aggro; id = index in `hostiles`. */
  const snapshotThreats = (pose: MainCharacterPose, hostiles: readonly Damageable[]): void => {
    threats.length = 0;
    const r = BRAIN_SQUAD.stance.charge.aggroM;
    for (let i = 0; i < hostiles.length; i++) {
      const h = hostiles[i]!;
      if (!h.alive || h.team !== 'hostile') continue;
      const p = h.position();
      if (Math.hypot(p.x - pose.x, p.z - pose.z) > r) continue;
      let th = threatPool[threats.length];
      if (!th) {
        th = { id: 0, x: 0, z: 0 };
        threatPool.push(th);
      }
      th.id = i;
      th.x = p.x;
      th.z = p.z;
      threats.push(th);
    }
  };

  const snapshotFriends = (allies: readonly Ally[]): void => {
    friends.length = 0;
    for (let i = 0; i < allies.length; i++) {
      const a = allies[i]!;
      if (!a.alive) continue;
      const t = a.body.translation();
      let f = friendPool[friends.length];
      if (!f) {
        f = { id: 0, x: 0, z: 0, hpFrac: 1, ranged: false, focusId: -1 };
        friendPool.push(f);
      }
      f.id = i;
      f.x = t.x;
      f.z = t.z;
      f.hpFrac = a.maxHp > 0 ? a.hp / a.maxHp : 0;
      f.ranged = isRangedRole(a.role);
      f.focusId = slots[i]?.agent.ctx.mem.focusId ?? -1;
      friends.push(f);
    }
  };

  return {
    broadcast,
    clear,
    ensureCapacity,
    removeAt,
    faceYaw: () => holdFaceYaw,
    tickSquad(dt, order, pose, heroDown, hostiles, allies) {
      heroDownNow = heroDown;
      snapshotThreats(pose, hostiles);
      snapshotFriends(allies);
      if (order === 'hold') {
        updateHoldAnchor(pose, dt);
        computeHoldLine(pose, hostiles, allies);
      }
      clusterPt =
        order === 'charge'
          ? nearestHostileCluster(pose, hostiles, CONFIG.party.holdClusterRadius)
          : null;

      if (order !== 'charge') {
        noTargetTimer = 0;
        return false;
      }
      if (threats.length === 0) {
        noTargetTimer += dt;
        if (noTargetTimer >= CONFIG.party.chargeFallbackSec) {
          noTargetTimer = 0;
          return true;
        }
      } else {
        noTargetTimer = 0;
      }
      return false;
    },
    steerAlly(index, ally, allies, order, pose, hostiles, dt, hornMove) {
      ensureCapacity(allies);
      const s = slots[index]!;
      const ctx = s.agent.ctx;
      const p = ctx.p;
      const t = ally.body.translation();

      s.orbitLeft -= dt;
      if (s.orbitLeft <= 0) reseedOrbit(s, index);

      p.self.id = index;
      p.self.x = t.x;
      p.self.z = t.z;
      p.self.yaw = ally.yaw;
      p.self.hpFrac = ally.maxHp > 0 ? ally.hp / ally.maxHp : 0;
      p.self.ranged = isRangedRole(ally.role);
      p.self.speedScale = ally.speedScale;
      p.self.fightRange = allyFightRange(ally);
      p.self.orbitAngle = s.orbitAngle;
      p.self.orbitR = s.orbitR;
      p.hero.x = pose.x;
      p.hero.z = pose.z;
      p.hero.yaw = pose.yaw;
      p.hero.down = heroDownNow;
      p.order = order;
      p.faceYaw = holdFaceYaw;
      p.hornMove = hornMove;
      p.threats = threats;
      p.friends = friends;
      // Anchor: Hold line slot (eased), charge cluster, or the hero.
      if (order === 'hold') {
        // The line is built per member by commands/hold.ts from this lagged hero point.
        p.anchor.x = holdAnchorX;
        p.anchor.z = holdAnchorZ;
      } else if (order === 'charge' && clusterPt) {
        p.anchor.x = clusterPt.x;
        p.anchor.z = clusterPt.z;
      } else {
        p.anchor.x = pose.x;
        p.anchor.z = pose.z;
      }

      const prev = s.lastState;
      stepBrain(s.agent.brain, ctx, dt);
      const state = s.agent.brain.state;
      if (state !== prev) {
        onEnterState(ally, index, state, prev);
        s.lastState = state;
      }

      const o = ctx.out;
      let vx = 0;
      let vz = 0;
      if (o.go && o.speed > 0) {
        const dx = o.go.x - t.x;
        const dz = o.go.z - t.z;
        const d = Math.hypot(dx, dz);
        if (d > 1e-4) {
          if (o.jog) {
            const dir = avoidRushDirection(RAPIER, world, ally, dx, dz, d);
            vx = dir.x * o.speed;
            vz = dir.z * o.speed;
          } else {
            const steered = whiskerSteer(ally, (dx / d) * o.speed, (dz / d) * o.speed, d);
            vx = steered.vx;
            vz = steered.vz;
          }
        }
      }
      let yaw = o.yaw;
      if (yaw === null && Math.hypot(vx, vz) > 0.35) yaw = Math.atan2(vx, vz);

      if (order !== 'charge') ally.animator.setBrace(o.brace);
      ally.isGuarding =
        order === 'charge' ? false : order === 'hold' ? !isRangedRole(ally.role) : true;

      const focus = o.focusId >= 0 ? (hostiles[o.focusId] ?? null) : null;
      const live = focus && focus.alive ? focus : null;
      ally.chargeTarget = live;
      return {
        vx,
        vz,
        yaw,
        brace: o.brace,
        allowMelee: o.allowMelee,
        focus: live,
      };
    },
  };
}
