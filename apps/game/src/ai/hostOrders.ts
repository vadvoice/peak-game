import { CONFIG } from '@peak/game-config';
import type { Damageable } from '../combat/melee';
import { cancelAllySwing, type Ally } from '../units/ally';
import { playAllyAck } from '../audio/allySfx';
import { allyFightRange, isRangedRole } from '../units/squadRole';
import type { PhysicsWorld } from '../physics/world';
import { Layers } from '../physics/layers';
import {
  approachRingXZ,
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
import {
  chargeTargetValid,
  filterChargeHostiles,
  pickChargeTarget,
} from './chargeTarget';

/** Per-ally phase under the active host order. */
export type AllyHostPhase =
  | 'idle'
  | 'hear'
  | 'ack'
  | 'formUp'
  | 'hold'
  | 'chargeDodge'
  | 'chargeJog'
  | 'chargeEngage';

type LiquidOrbit = {
  angle: number;
  radius: number;
  reseedLeft: number;
};

export type AllyHostState = {
  phase: AllyHostPhase;
  phaseT: number;
  reactLeft: number;
  ackLeft: number;
  orbit: LiquidOrbit;
  /** Smoothed Hold slot world XZ. */
  holdX: number;
  holdZ: number;
  holdInited: boolean;
};

export type HostSteer = {
  vx: number;
  vz: number;
  /** Absolute yaw to ease toward; null = leave to caller. */
  yaw: number | null;
  /** Upper-body brace (Hold settled). */
  brace: boolean;
  /** May start/continue melee this frame. */
  allowMelee: boolean;
};

export type HostOrdersBrain = {
  /** Call when the player issues or changes a non-none order. */
  broadcast: (
    order: Exclude<Order, 'none'>,
    allies: readonly Ally[],
    pose: MainCharacterPose,
  ) => void;
  /** Call when order clears to none (toggle / Esc / empty Charge). */
  clear: (allies: readonly Ally[]) => void;
  ensureCapacity: (count: number) => void;
  /** Advance squad timers; returns true → auto clear Charge to none. */
  tickSquad: (
    dt: number,
    order: Order,
    pose: MainCharacterPose,
    hostiles: readonly Damageable[],
    localHostiles: Damageable[],
  ) => boolean;
  /** Desired XZ + anim flags for one ally (before push / stuck). */
  steerAlly: (
    index: number,
    ally: Ally,
    allies: readonly Ally[],
    order: Order,
    pose: MainCharacterPose,
    hostiles: readonly Damageable[],
    localHostiles: readonly Damageable[],
    dt: number,
    hornMove: number,
  ) => HostSteer;
  faceYaw: () => number;
};

const ZERO: HostSteer = {
  vx: 0,
  vz: 0,
  yaw: null,
  brace: false,
  allowMelee: false,
};

function seedOrbit(index: number): LiquidOrbit {
  const jitter = CONFIG.party.keepUpJitter;
  return {
    angle: Math.random() * Math.PI * 2 + index * 1.37,
    radius: Math.max(
      0.9,
      CONFIG.party.keepUpComfort + (Math.random() * 2 - 1) * jitter,
    ),
    reseedLeft:
      CONFIG.party.keepUpReseedSec * (0.55 + Math.random() * 0.9),
  };
}

function orbitPoint(
  pose: Pick<MainCharacterPose, 'x' | 'z'>,
  orbit: LiquidOrbit,
): SlotXZ {
  return {
    x: pose.x + Math.cos(orbit.angle) * orbit.radius,
    z: pose.z + Math.sin(orbit.angle) * orbit.radius,
  };
}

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

/**
 * Cossack host order brain: Form Up / Hold line / Charge with hear→ack→act.
 */
export function createHostOrdersBrain(
  physics: PhysicsWorld,
): HostOrdersBrain {
  const { rapier: RAPIER, world } = physics;
  const states: AllyHostState[] = [];
  let holdFaceYaw = 0;
  let holdAnchorX = 0;
  let holdAnchorZ = 0;
  let holdAnchorInited = false;
  let noTargetTimer = 0;

  const ensureCapacity = (count: number): void => {
    while (states.length < count) {
      const i = states.length;
      states.push({
        phase: 'idle',
        phaseT: 0,
        reactLeft: 0,
        ackLeft: 0,
        orbit: seedOrbit(i),
        holdX: 0,
        holdZ: 0,
        holdInited: false,
      });
    }
  };

  const resetOrderAnims = (ally: Ally): void => {
    cancelAllySwing(ally);
    ally.animator.stopOneShots();
  };

  const clear = (allies: readonly Ally[]): void => {
    noTargetTimer = 0;
    holdAnchorInited = false;
    for (let i = 0; i < allies.length; i++) {
      const st = states[i];
      if (st) {
        st.phase = 'idle';
        st.phaseT = 0;
        st.reactLeft = 0;
        st.ackLeft = 0;
        st.holdInited = false;
      }
      const ally = allies[i]!;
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
    ensureCapacity(allies.length);
    noTargetTimer = 0;
    holdAnchorX = pose.x;
    holdAnchorZ = pose.z;
    holdAnchorInited = true;

    for (let i = 0; i < allies.length; i++) {
      const ally = allies[i]!;
      const t = ally.body.translation();
      const dist = Math.hypot(pose.x - t.x, pose.z - t.z);
      const st = states[i]!;
      st.phase = 'hear';
      st.phaseT = 0;
      st.reactLeft = reactionDelay(dist, i);
      st.ackLeft = CONFIG.party.orderAckSec;
      st.holdInited = false;
      st.orbit = seedOrbit(i);
      ally.clearChargeState();
      ally.isGuarding =
        order === 'charge'
          ? false
          : !(order === 'hold' && isRangedRole(ally.role));
      resetOrderAnims(ally);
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

  const holdSlotsFor = (
    pose: MainCharacterPose,
    hostiles: readonly Damageable[],
    allies: readonly Ally[],
  ): { slots: SlotXZ[]; faceYaw: number } => {
    const threat = nearestHostileCluster(
      pose,
      hostiles,
      CONFIG.party.holdClusterRadius,
    );
    const anchorPose = {
      x: holdAnchorX,
      z: holdAnchorZ,
      yaw: pose.yaw,
    };
    let fighterCount = 0;
    let rangedCount = 0;
    for (let i = 0; i < allies.length; i++) {
      if (isRangedRole(allies[i]!.role)) rangedCount += 1;
      else fighterCount += 1;
    }
    const front = computeHoldFrontArc(
      anchorPose,
      threat,
      Math.max(fighterCount, 1),
      CONFIG.party.holdArcRadius,
      CONFIG.party.holdArcSpanRad,
    );
    const rear = computeHoldFrontArc(
      anchorPose,
      threat,
      Math.max(rangedCount, 1),
      CONFIG.party.holdArcRadius,
      CONFIG.party.holdArcSpanRad,
    );
    const back = CONFIG.party.holdRangedBackM;
    const bx = Math.sin(front.faceYaw) * back;
    const bz = Math.cos(front.faceYaw) * back;
    const slots: SlotXZ[] = [];
    let fi = 0;
    let ri = 0;
    for (let i = 0; i < allies.length; i++) {
      if (isRangedRole(allies[i]!.role)) {
        const s = rear.slots[ri] ?? rear.slots[0]!;
        ri += 1;
        slots.push({ x: s.x - bx, z: s.z - bz });
      } else {
        slots.push(front.slots[fi] ?? front.slots[0]!);
        fi += 1;
      }
    }
    return { slots, faceYaw: front.faceYaw };
  };

  const beginBehavior = (
    st: AllyHostState,
    ally: Ally,
    order: Exclude<Order, 'none'>,
  ): void => {
    st.phaseT = 0;
    if (order === 'follow') {
      st.phase = 'formUp';
      ally.isGuarding = true;
      return;
    }
    if (order === 'hold') {
      st.phase = 'hold';
      ally.isGuarding = !isRangedRole(ally.role);
      return;
    }
    // charge
    st.phase = 'chargeDodge';
    ally.isGuarding = false;
    cancelAllySwing(ally);
    ally.animator.releaseFullBodyOneShot();
    const dodgeScale = 1.15;
    const dodgeEndClip =
      CONFIG.party.chargeWindupSec * dodgeScale;
    ally.animator.playFull('dodgeForward', {
      fadeIn: 0.04,
      fadeOut: 0.1,
      timeScale: dodgeScale,
      endAt: dodgeEndClip,
    });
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

  return {
    broadcast,
    clear,
    ensureCapacity,
    faceYaw: () => holdFaceYaw,
    tickSquad(dt, order, pose, hostiles, localHostiles) {
      cacheHostilePositions(hostiles);
      filterChargeHostiles(pose, hostiles, localHostiles);
      if (order === 'hold') updateHoldAnchor(pose, dt);

      if (order !== 'charge') {
        noTargetTimer = 0;
        return false;
      }
      if (localHostiles.length === 0) {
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
    steerAlly(
      index,
      ally,
      allies,
      order,
      pose,
      hostiles,
      localHostiles,
      dt,
      hornMove,
    ) {
      ensureCapacity(index + 1);
      const st = states[index]!;
      const t = ally.body.translation();

      if (order === 'none') {
        if (st.phase !== 'idle') {
          st.phase = 'idle';
          resetOrderAnims(ally);
          ally.isGuarding = true;
          ally.clearChargeState();
        }
        const distHero = Math.hypot(pose.x - t.x, pose.z - t.z);
        if (distHero > CONFIG.party.looseLeash) {
          const ring = approachRingXZ(
            pose,
            t.x,
            t.z,
            CONFIG.party.keepUpComfort * 0.92,
          );
          const dx = ring.x - t.x;
          const dz = ring.z - t.z;
          const dist = Math.hypot(dx, dz);
          const speed = Math.min(
            CONFIG.party.looseMaxSpeed * ally.speedScale,
            dist * CONFIG.party.looseCatchUp,
          );
          let vx = (dx / dist) * speed;
          let vz = (dz / dist) * speed;
          const steered = whiskerSteer(ally, vx, vz, dist);
          return {
            vx: steered.vx,
            vz: steered.vz,
            yaw: Math.atan2(steered.vx, steered.vz),
            brace: false,
            allowMelee: false,
          };
        }
        return {
          ...ZERO,
          yaw: pose.yaw,
          allowMelee: false,
        };
      }

      // React pipeline: hear → ack → behavior
      if (st.phase === 'hear') {
        st.reactLeft -= dt;
        st.phaseT += dt;
        if (st.reactLeft > 0) {
          return {
            ...ZERO,
            yaw: pose.yaw,
            allowMelee: false,
          };
        }
        st.phase = 'ack';
        st.ackLeft = CONFIG.party.orderAckSec;
        playAck(ally, index);
      }

      if (st.phase === 'ack') {
        st.ackLeft -= dt;
        st.phaseT += dt;
        if (st.ackLeft > 0) {
          // Small step toward hero / threat while acknowledging.
          const dx = pose.x - t.x;
          const dz = pose.z - t.z;
          const dist = Math.hypot(dx, dz);
          if (dist > 1.2) {
            const ring = approachRingXZ(
              pose,
              t.x,
              t.z,
              CONFIG.party.keepUpComfort * 0.85,
            );
            const adx = ring.x - t.x;
            const adz = ring.z - t.z;
            const adist = Math.hypot(adx, adz);
            const speed = CONFIG.party.formMinKeepSpeed * ally.speedScale;
            if (adist < 1e-4) {
              return { ...ZERO, yaw: pose.yaw, allowMelee: false };
            }
            return {
              vx: (adx / adist) * speed,
              vz: (adz / adist) * speed,
              yaw: Math.atan2(adx, adz),
              brace: false,
              allowMelee: false,
            };
          }
          return { ...ZERO, yaw: pose.yaw, allowMelee: false };
        }
        beginBehavior(st, ally, order);
      }

      if (order === 'follow' || st.phase === 'formUp') {
        return steerFormUp(st, ally, index, pose, hostiles, dt, whiskerSteer);
      }

      if (order === 'hold' || st.phase === 'hold') {
        const arc = holdSlotsFor(pose, hostiles, allies);
        holdFaceYaw = arc.faceYaw;
        const slot = arc.slots[index] ?? { x: t.x, z: t.z };
        return steerHold(
          st,
          ally,
          slot,
          holdFaceYaw,
          hostiles,
          dt,
          whiskerSteer,
        );
      }

      // Charge phases
      return steerCharge(
        st,
        ally,
        allies,
        localHostiles,
        dt,
        hornMove,
        RAPIER,
        world,
      );
    },
  };
}

function steerFormUp(
  st: AllyHostState,
  ally: Ally,
  index: number,
  pose: MainCharacterPose,
  hostiles: readonly Damageable[],
  dt: number,
  whiskerSteer: (
    ally: Ally,
    vx: number,
    vz: number,
    distHint: number,
  ) => { vx: number; vz: number },
): HostSteer {
  const t = ally.body.translation();
  st.phase = 'formUp';
  ally.animator.setBrace(false);

  st.orbit.reseedLeft -= dt;
  if (st.orbit.reseedLeft <= 0) {
    st.orbit = seedOrbit(index);
  }

  const distHero = Math.hypot(pose.x - t.x, pose.z - t.z);
  const soft = orbitPoint(pose, st.orbit);
  let targetX = soft.x;
  let targetZ = soft.z;
  if (distHero > CONFIG.party.keepUpRadius) {
    const ring = approachRingXZ(
      pose,
      t.x,
      t.z,
      Math.min(CONFIG.party.keepUpComfort, st.orbit.radius),
    );
    targetX = ring.x;
    targetZ = ring.z;
  }

  const dx = targetX - t.x;
  const dz = targetZ - t.z;
  const dist = Math.hypot(dx, dz);
  const far = distHero > CONFIG.party.keepUpRadius;
  const maxSpeed =
    (far ? CONFIG.party.formCatchUp : CONFIG.party.formWalk) *
    ally.speedScale;

  let speed = 0;
  if (dist > CONFIG.party.followArriveRadius) {
    speed = Math.min(maxSpeed, dist * CONFIG.party.followCatchUp);
  } else if (dist > 1e-4) {
    speed =
      (dist / CONFIG.party.followArriveRadius) *
      CONFIG.party.formWalk *
      0.45 *
      ally.speedScale;
  }

  // Never freeze under Form Up while off the soft slot — floor keep speed.
  // When already on the orbit point, allow true idle (facing hero / foe).
  if (speed < CONFIG.party.formMinKeepSpeed && dist > 0.35) {
    const drift = CONFIG.party.formMinKeepSpeed * ally.speedScale;
    let vx = (dx / dist) * drift;
    let vz = (dz / dist) * drift;
    const steered = whiskerSteer(ally, vx, vz, 0.8);
      const nearFoe = nearestInRange(
      t.x,
      t.z,
      hostiles,
      acquireRange(ally),
    );
    return {
      vx: steered.vx,
      vz: steered.vz,
      yaw: nearFoe
        ? Math.atan2(nearFoe.x - t.x, nearFoe.z - t.z)
        : Math.atan2(steered.vx, steered.vz),
      brace: false,
      allowMelee: !!nearFoe,
    };
  }

  const nearFoe = nearestInRange(
    t.x,
    t.z,
    hostiles,
    acquireRange(ally),
  );

  if (dist < 1e-4 || speed < 1e-4) {
    return {
      vx: 0,
      vz: 0,
      yaw: nearFoe
        ? Math.atan2(nearFoe.x - t.x, nearFoe.z - t.z)
        : pose.yaw,
      brace: false,
      allowMelee: !!nearFoe,
    };
  }

  let vx = (dx / dist) * speed;
  let vz = (dz / dist) * speed;
  const steered = whiskerSteer(ally, vx, vz, dist);
  const moveLen = Math.hypot(steered.vx, steered.vz);
  let yaw: number;
  if (moveLen > 0.35) yaw = Math.atan2(steered.vx, steered.vz);
  else if (nearFoe) yaw = Math.atan2(nearFoe.x - t.x, nearFoe.z - t.z);
  else yaw = pose.yaw;

  return {
    vx: steered.vx,
    vz: steered.vz,
    yaw,
    brace: false,
    allowMelee: !!nearFoe,
  };
}

function steerHold(
  st: AllyHostState,
  ally: Ally,
  slot: SlotXZ,
  faceYaw: number,
  hostiles: readonly Damageable[],
  dt: number,
  whiskerSteer: (
    ally: Ally,
    vx: number,
    vz: number,
    distHint: number,
  ) => { vx: number; vz: number },
): HostSteer {
  const t = ally.body.translation();
  st.phase = 'hold';
  const canBrace = !isRangedRole(ally.role);
  ally.isGuarding = canBrace;

  if (!st.holdInited) {
    st.holdX = slot.x;
    st.holdZ = slot.z;
    st.holdInited = true;
  } else {
    const k = 1 - Math.exp(-dt / 0.18);
    st.holdX += (slot.x - st.holdX) * k;
    st.holdZ += (slot.z - st.holdZ) * k;
  }

  const dx = st.holdX - t.x;
  const dz = st.holdZ - t.z;
  const dist = Math.hypot(dx, dz);
  const foe = nearestInRange(
    t.x,
    t.z,
    hostiles,
    acquireRange(ally),
  );

  if (dist > CONFIG.party.followArriveRadius) {
    ally.animator.setBrace(false);
    const speed = Math.min(
      CONFIG.party.holdShuffle * ally.speedScale,
      dist * CONFIG.party.followCatchUp,
    );
    let vx = (dx / dist) * speed;
    let vz = (dz / dist) * speed;
    const steered = whiskerSteer(ally, vx, vz, dist);
    // Face the threat (or Hold line) so shuffle vs facing reads as strafe/back.
    return {
      vx: steered.vx,
      vz: steered.vz,
      yaw: foe
        ? Math.atan2(foe.x - t.x, foe.z - t.z)
        : faceYaw,
      brace: false,
      allowMelee: !!foe,
    };
  }

  // Settled on the line — fighters brace; ranged shoot from the rear.
  ally.animator.setBrace(canBrace);
  return {
    vx: 0,
    vz: 0,
    yaw: foe ? Math.atan2(foe.x - t.x, foe.z - t.z) : faceYaw,
    brace: canBrace,
    allowMelee: !!foe,
  };
}

function steerCharge(
  st: AllyHostState,
  ally: Ally,
  allies: readonly Ally[],
  localHostiles: readonly Damageable[],
  dt: number,
  hornMove: number,
  RAPIER: PhysicsWorld['rapier'],
  world: PhysicsWorld['world'],
): HostSteer {
  const t = ally.body.translation();

  if (st.phase === 'chargeDodge') {
    st.phaseT += dt;
    const dodgeSec = CONFIG.party.chargeWindupSec;
    // Face / burst toward nearest or locked target.
    let fx = Math.sin(ally.yaw);
    let fz = Math.cos(ally.yaw);
    if (localHostiles.length > 0) {
      const face = pickChargeTarget(
        t.x,
        t.z,
        localHostiles,
        allies,
        ally,
      );
      if (face) {
        const p = face.position();
        const dx = p.x - t.x;
        const dz = p.z - t.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 1e-4) {
          fx = dx / dist;
          fz = dz / dist;
        }
      }
    }
    const burst =
      CONFIG.party.chargeJog *
      CONFIG.party.chargeDodgeBurstMult *
      ally.speedScale *
      hornMove;
    if (st.phaseT >= dodgeSec) {
      st.phase = 'chargeJog';
      st.phaseT = 0;
      ally.animator.releaseFullBodyOneShot();
    }
    return {
      vx: fx * burst,
      vz: fz * burst,
      yaw: Math.atan2(fx, fz),
      brace: false,
      allowMelee: false,
    };
  }

  if (localHostiles.length === 0) {
    ally.chargeTarget = null;
    return { ...ZERO, yaw: ally.yaw, allowMelee: false };
  }

  ally.chargeRetargetCd -= dt;
  const needPick =
    ally.chargeRetargetCd <= 0 ||
    !chargeTargetValid(ally.chargeTarget, localHostiles);
  if (needPick) {
    ally.chargeTarget = pickChargeTarget(
      t.x,
      t.z,
      localHostiles,
      allies,
      ally,
    );
    ally.chargeRetargetCd = CONFIG.party.chargeRetargetSec;
  }

  const target = ally.chargeTarget;
  if (!target) {
    return { ...ZERO, yaw: ally.yaw, allowMelee: false };
  }

  const p = target.position();
  const dx = p.x - t.x;
  const dz = p.z - t.z;
  const dist = Math.hypot(dx, dz);
  const yaw = dist > 1e-4 ? Math.atan2(dx, dz) : ally.yaw;
  const fightRange = allyFightRange(ally);

  if (dist <= fightRange) {
    st.phase = 'chargeEngage';
    return {
      vx: 0,
      vz: 0,
      yaw,
      brace: false,
      allowMelee: true,
    };
  }

  st.phase = 'chargeJog';
  const dir = avoidRushDirection(RAPIER, world, ally, dx, dz, dist);
  const speed =
    CONFIG.party.chargeJog * ally.speedScale * hornMove;
  return {
    vx: dir.x * speed,
    vz: dir.z * speed,
    yaw: Math.atan2(dir.x, dir.z),
    brace: false,
    allowMelee: false,
  };
}

function acquireRange(ally: Ally): number {
  return allyFightRange(ally) + 0.4;
}

/**
 * Hostile XZ snapshot for this frame. tickSquad fills it once; every ally scan
 * then reads the arrays instead of calling position() (a Rapier allocation) per ally.
 * Positions do not move between tickSquad and the ally loop (no physics step),
 * and alive/team are still read live.
 */
const hostPos = {
  ref: null as readonly Damageable[] | null,
  x: new Float64Array(0),
  z: new Float64Array(0),
};

function cacheHostilePositions(hostiles: readonly Damageable[]): void {
  if (hostPos.x.length < hostiles.length) {
    hostPos.x = new Float64Array(hostiles.length);
    hostPos.z = new Float64Array(hostiles.length);
  }
  for (let i = 0; i < hostiles.length; i++) {
    const h = hostiles[i]!;
    if (!h.alive || h.team !== 'hostile') continue;
    const p = h.position();
    hostPos.x[i] = p.x;
    hostPos.z[i] = p.z;
  }
  hostPos.ref = hostiles;
}

function nearestInRange(
  x: number,
  z: number,
  hostiles: readonly Damageable[],
  range: number,
): { x: number; z: number } | null {
  const cached = hostPos.ref === hostiles;
  let best: { x: number; z: number } | null = null;
  let bestD = range;
  for (let i = 0; i < hostiles.length; i++) {
    const h = hostiles[i]!;
    if (!h.alive || h.team !== 'hostile') continue;
    let px: number;
    let pz: number;
    if (cached) {
      px = hostPos.x[i]!;
      pz = hostPos.z[i]!;
    } else {
      const p = h.position();
      px = p.x;
      pz = p.z;
    }
    const d = Math.hypot(px - x, pz - z);
    if (d <= bestD) {
      bestD = d;
      best = { x: px, z: pz };
    }
  }
  return best;
}
