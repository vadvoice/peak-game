import type * as THREE from 'three';
import { CONFIG, partyHireableMax, type RangedCycleStep } from '@peak/game-config';
import {
  createHostOrdersBrain,
  type HostOrdersBrain,
} from '../ai/hostOrders';
import type { MainCharacterPose, SlotXZ } from '../ai/formation';
import type { Order } from '../ai/orders';
import { createTrail } from '../ai/trail';
import type { CombatEvents } from '../combat/events';
import {
  emitMeleeOutcome,
  nearestTarget,
  nextMeleePoolIndex,
  resolveSwingTargets,
  type Damageable,
} from '../combat/melee';
import type { ProjectilePool } from '../combat/projectilePool';
import { muzzlePoint } from '../combat/rangedHit';
import { Layers, groups } from '../physics/layers';
import type { PhysicsWorld } from '../physics/world';
import { createAlly, type Ally } from './ally';
import { applyChargeContactDamage } from '../combat/chargeContact';
import { maybeHopAfterBlockedMove, moveAlly } from './allyMove';
import { cancelAllySwing } from './ally';
import {
  playAllyMeleeStep,
  playAllyRangedRelease,
  playAllyRangedWindup,
} from './allyCombatFeel';
import type { CharacterClips } from './characterAnimator';
import {
  allyFightRange,
  allyMeleeSteps,
  allyRangedSteps,
  roleCombat,
} from './squadRole';
import { promoteVillagerToAlly, type Villager } from './villager';

export type HireResult = 'hired' | 'full';

/** Desired speed vs actual displacement — stuck recovery (not NavMesh). */
const ALLY_STUCK_DESIRED = 0.45;
const ALLY_STUCK_SPEED = 0.12;
const ALLY_STUCK_SEC = 0.85;

/** Even orbit for spawn / reform only. */
function keepUpOrbit(
  pose: Pick<MainCharacterPose, 'x' | 'z'>,
  index: number,
  count: number,
  radius: number,
): SlotXZ {
  const n = Math.max(1, count);
  const angle = (index / n) * Math.PI * 2 + 0.35;
  return {
    x: pose.x + Math.cos(angle) * radius,
    z: pose.z + Math.sin(angle) * radius,
  };
}

export type SquadUpdateOpts = {
  /** Remaining Horn buff time (s); >0 applies Charge melee / small jog nudge. */
  hornBuffRemaining: number;
};

export type Squad = {
  allies: Ally[];
  /**
   * Advances squad AI. Returns `'none'` when Charge auto-falls back
   * (silent); otherwise `null` (caller keeps current order).
   */
  update: (
    dt: number,
    order: Order,
    pose: MainCharacterPose,
    combatTargets: readonly Damageable[],
    events: CombatEvents,
    opts?: SquadUpdateOpts,
  ) => Order | null;
  updateAnim: (dt: number) => void;
  sync: () => void;
  /**
   * @deprecated Hold slots drift each tick — kept as no-op for callers.
   */
  snapshotHoldSlots: (
    pose: MainCharacterPose,
    combatTargets: readonly Damageable[],
  ) => void;
  /** Notify brain of a newly issued order (hear→ack stagger). */
  onOrderBroadcast: (
    order: Exclude<Order, 'none'>,
    pose: MainCharacterPose,
  ) => void;
  /** Snap allies onto a soft orbit around the hero (respawn / restart). */
  reform: (pose: MainCharacterPose) => void;
  /** Opening camp ring — seated facing the fire; not keepUpOrbit. */
  sitOpening: (
    slots: readonly { x: number; y: number; z: number; yaw: number }[],
  ) => void;
  /** Play Sit_Floor_StandUp; squad stays planted until the clip ends. */
  beginCampStandUp: (durationSec: number) => void;
  /** True while the opening sit / stand-up lock is held. */
  openingSitLocked: () => boolean;
  /** Tick stand-up plant (seconds). */
  tickCampStandUp: (dt: number) => void;
  /** Promote a village NPC into the squad (keeps Rogue mesh). */
  tryHire: (villager: Villager) => Promise<HireResult>;
};

const GROUND_RAY_MAX = 8;
const YAW_EASE = 10;
const SLOT_LOS_EPS = 0.15;

export async function createSquad(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  mainCharacterSpawn: { x: number; y: number; z: number },
  clips: CharacterClips,
  projectiles: ProjectilePool,
): Promise<Squad> {
  const { rapier: RAPIER, world } = physics;
  const allies: Ally[] = [];
  const trail = createTrail(
    CONFIG.party.trailCapacity,
    CONFIG.party.trailSampleSpacing,
  );
  trail.reset(mainCharacterSpawn.x, mainCharacterSpawn.z);

  const initialPose: MainCharacterPose = {
    x: mainCharacterSpawn.x,
    y: mainCharacterSpawn.y,
    z: mainCharacterSpawn.z,
    yaw: 0,
  };
  const startCount = CONFIG.party.allyCount;
  const comfort = CONFIG.party.keepUpComfort;

  for (let i = 0; i < startCount; i++) {
    const slot = keepUpOrbit(initialPose, i, startCount, comfort);
    const y = groundCapsuleY(
      RAPIER,
      world,
      slot.x,
      mainCharacterSpawn.y + 2,
      slot.z,
    );
    allies.push(
      await createAlly(
        physics,
        scene,
        { x: slot.x, y, z: slot.z },
        clips,
        {
          tintHue: 0.06 + i * 0.03,
          speedScale: CONFIG.party.allySpeedScales[i] ?? 1,
          slotLag: CONFIG.party.allySlotLags[i] ?? 0,
          slotIndex: i,
          role: CONFIG.party.startRoles[i] ?? 'fighter',
        },
      ),
    );
  }

  const hostBrain: HostOrdersBrain = createHostOrdersBrain(physics);
  hostBrain.ensureCapacity(allies.length);

  const localHostiles: Damageable[] = [];
  /** Per-ally stuck timer + last XZ. */
  const allyStuckSec: number[] = [];
  const allyStuckPrevX: number[] = [];
  const allyStuckPrevZ: number[] = [];
  for (let i = 0; i < allies.length; i++) {
    const t = allies[i]!.body.translation();
    allyStuckSec.push(0);
    allyStuckPrevX.push(t.x);
    allyStuckPrevZ.push(t.z);
  }

  let lastOrder: Order = 'none';
  let openingSit = false;
  let campStandUpLeft = 0;

  const reform = (pose: MainCharacterPose): void => {
    openingSit = false;
    campStandUpLeft = 0;
    lastOrder = 'none';
    hostBrain.clear(allies);
    trail.reset(pose.x, pose.z);
    const n = allies.length;
    for (let i = 0; i < n; i++) {
      const slot = keepUpOrbit(pose, i, n, CONFIG.party.keepUpComfort);
      const y = groundCapsuleY(
        RAPIER,
        world,
        slot.x,
        pose.y + 2,
        slot.z,
      );
      allies[i]!.snapTo(slot.x, y, slot.z, pose.yaw);
      allies[i]!.setFloorSit(false);
      allyStuckSec[i] = 0;
      allyStuckPrevX[i] = slot.x;
      allyStuckPrevZ[i] = slot.z;
    }
  };

  const sitOpening = (
    slots: readonly { x: number; y: number; z: number; yaw: number }[],
  ): void => {
    openingSit = true;
    campStandUpLeft = 0;
    lastOrder = 'none';
    hostBrain.clear(allies);
    const n = Math.min(allies.length, slots.length);
    for (let i = 0; i < n; i++) {
      const slot = slots[i]!;
      allies[i]!.snapTo(slot.x, slot.y, slot.z, slot.yaw);
      allies[i]!.setFloorSit(true);
      allyStuckSec[i] = 0;
      allyStuckPrevX[i] = slot.x;
      allyStuckPrevZ[i] = slot.z;
    }
  };

  const beginCampStandUp = (durationSec: number): void => {
    if (!openingSit || campStandUpLeft > 0) return;
    campStandUpLeft = Math.max(durationSec, 0.35);
    for (const ally of allies) {
      if (ally.alive) ally.standFromFloorSit();
    }
  };

  const tickCampStandUp = (dt: number): void => {
    if (!openingSit) return;
    if (campStandUpLeft <= 0) return;
    campStandUpLeft = Math.max(0, campStandUpLeft - dt);
    if (campStandUpLeft <= 0) openingSit = false;
  };

  const tryHire = async (villager: Villager): Promise<HireResult> => {
    if (allies.length >= partyHireableMax()) return 'full';
    const i = allies.length;
    const ally = await promoteVillagerToAlly(villager, {
      speedScale: CONFIG.party.allySpeedScales[i] ?? 1,
      slotLag: CONFIG.party.allySlotLags[i] ?? 0.4,
      slotIndex: i,
    });
    ally.mesh.traverse((obj) => {
      obj.userData.skipCameraCollision = true;
    });
    allies.push(ally);
    const t = ally.body.translation();
    allyStuckSec.push(0);
    allyStuckPrevX.push(t.x);
    allyStuckPrevZ.push(t.z);
    hostBrain.ensureCapacity(allies.length);
    return 'hired';
  };

  const onOrderBroadcast = (
    order: Exclude<Order, 'none'>,
    pose: MainCharacterPose,
  ): void => {
    hostBrain.broadcast(order, allies, pose);
    lastOrder = order;
  };

  const update = (
    dt: number,
    order: Order,
    pose: MainCharacterPose,
    combatTargets: readonly Damageable[],
    events: CombatEvents,
    opts?: SquadUpdateOpts,
  ): Order | null => {
    if (openingSit) {
      for (const ally of allies) {
        ally.horizontalSpeed = 0;
      }
      return null;
    }
    const n = allies.length;
    trail.push(pose.x, pose.z);
    const hornBuff = (opts?.hornBuffRemaining ?? 0) > 0;
    const hornMelee = hornBuff ? CONFIG.orders.hornMeleeMult : 1;
    const hornMove = hornBuff ? CONFIG.orders.hornChargeSpeedMult : 1;

    if (order === 'none' && lastOrder !== 'none') {
      hostBrain.clear(allies);
    }
    lastOrder = order;

    const hostiles = combatTargets.filter((t) => t.team === 'hostile');

    let autoOrder: Order | null = null;
    if (hostBrain.tickSquad(dt, order, pose, hostiles, localHostiles)) {
      hostBrain.clear(allies);
      autoOrder = 'none';
      order = 'none';
      lastOrder = 'none';
    }

    const sepX = new Float64Array(n);
    const sepZ = new Float64Array(n);
    const sepR = CONFIG.party.separationRadius;
    let sepStr = CONFIG.party.separationStrength;
    if (order === 'charge') {
      sepStr *= CONFIG.party.chargeSeparationScale;
    }
    const heroSepR =
      CONFIG.player.capsuleRadius + CONFIG.party.capsuleRadius + 0.42;
    const heroSepStr = sepStr * 0.92;
    for (let i = 0; i < n; i++) {
      if (!allies[i]!.alive) continue;
      const ai = allies[i]!.body.translation();
      const hdx = ai.x - pose.x;
      const hdz = ai.z - pose.z;
      const hdist = Math.hypot(hdx, hdz);
      if (hdist < heroSepR) {
        if (hdist < 1e-4) {
          const ang = (i + 1) * 2.399963;
          sepX[i]! += Math.cos(ang) * heroSepStr;
          sepZ[i]! += Math.sin(ang) * heroSepStr;
        } else {
          const push = ((heroSepR - hdist) / heroSepR) * heroSepStr;
          sepX[i]! += (hdx / hdist) * push;
          sepZ[i]! += (hdz / hdist) * push;
        }
      }
      for (let j = i + 1; j < n; j++) {
        if (!allies[j]!.alive) continue;
        const aj = allies[j]!.body.translation();
        const dx = ai.x - aj.x;
        const dz = ai.z - aj.z;
        const dist = Math.hypot(dx, dz);
        if (dist >= sepR) continue;
        if (dist < 1e-4) {
          const ang = (i + j + 1) * 2.399963;
          const nx = Math.cos(ang);
          const nz = Math.sin(ang);
          sepX[i]! += nx * sepStr;
          sepZ[i]! += nz * sepStr;
          sepX[j]! -= nx * sepStr;
          sepZ[j]! -= nz * sepStr;
          continue;
        }
        const push = ((sepR - dist) / sepR) * sepStr;
        const nx = dx / dist;
        const nz = dz / dist;
        sepX[i]! += nx * push;
        sepZ[i]! += nz * push;
        sepX[j]! -= nx * push;
        sepZ[j]! -= nz * push;
      }
    }

    const corpseRemove: number[] = [];

    for (let i = 0; i < allies.length; i++) {
      const ally = allies[i]!;
      if (!ally.alive) {
        ally.corpseTimer = Math.max(0, ally.corpseTimer - dt);
        ally.horizontalSpeed = 0;
        if (ally.corpseTimer <= 0) corpseRemove.push(i);
        continue;
      }

      ally.iFrames = Math.max(0, ally.iFrames - dt);

      const t = ally.body.translation();

      const pushDecay = Math.exp(-6 * dt);
      ally.pushVx *= pushDecay;
      ally.pushVz *= pushDecay;
      if (Math.hypot(ally.pushVx, ally.pushVz) < 0.05) {
        ally.pushVx = 0;
        ally.pushVz = 0;
      }

      const steer = hostBrain.steerAlly(
        i,
        ally,
        allies,
        order,
        pose,
        hostiles,
        localHostiles,
        dt,
        hornMove,
      );

      let vx = steer.vx + sepX[i]! + ally.pushVx;
      let vz = steer.vz + sepZ[i]! + ally.pushVz;

      // Trail fallback when Form Up path to soft target is blocked.
      if (order === 'follow' && trail.ready()) {
        const blocked = slotBlockedByProp(
          RAPIER,
          world,
          t.x,
          t.y,
          t.z,
          t.x + vx,
          t.z + vz,
          ally,
        );
        if (blocked && Math.hypot(vx, vz) > 0.4) {
          const depth =
            (i + 1) * CONFIG.party.trailAllySpacing + ally.slotLag;
          const pt = trail.pointBehind(depth);
          if (pt) {
            const dx = pt.x - t.x;
            const dz = pt.z - t.z;
            const dist = Math.hypot(dx, dz);
            if (dist > 0.2) {
              const speed = Math.min(
                CONFIG.party.formCatchUp * ally.speedScale,
                dist * CONFIG.party.followCatchUp,
              );
              vx = (dx / dist) * speed + sepX[i]! + ally.pushVx;
              vz = (dz / dist) * speed + sepZ[i]! + ally.pushVz;
            }
          }
        }
      }

      if (steer.yaw !== null) {
        ally.yaw = easeYaw(ally.yaw, steer.yaw, dt);
      }

      const desiredSpeed = Math.hypot(vx, vz);
      const beforeHop = ally.body.translation();
      moveAlly(ally, vx, vz, dt);
      const afterHop = ally.body.translation();
      maybeHopAfterBlockedMove(
        ally,
        RAPIER,
        world,
        vx,
        vz,
        afterHop.x - beforeHop.x,
        afterHop.z - beforeHop.z,
        dt,
      );

      // Stuck recovery: desired move but almost no displacement → trail snap.
      if (order === 'follow' || order === 'hold' || order === 'none') {
        const after = ally.body.translation();
        const moved =
          Math.hypot(
            after.x - (allyStuckPrevX[i] ?? after.x),
            after.z - (allyStuckPrevZ[i] ?? after.z),
          ) / Math.max(dt, 1e-4);
        allyStuckPrevX[i] = after.x;
        allyStuckPrevZ[i] = after.z;
        if (desiredSpeed > ALLY_STUCK_DESIRED && moved < ALLY_STUCK_SPEED) {
          allyStuckSec[i] = (allyStuckSec[i] ?? 0) + dt;
        } else {
          allyStuckSec[i] = 0;
        }
        if ((allyStuckSec[i] ?? 0) >= ALLY_STUCK_SEC) {
          allyStuckSec[i] = 0;
          const depth =
            (i + 1) * CONFIG.party.trailAllySpacing + ally.slotLag + 2.5;
          const pt = trail.ready() ? trail.pointBehind(depth) : null;
          const side = i % 2 === 0 ? 1 : -1;
          const rx = Math.cos(pose.yaw);
          const rz = -Math.sin(pose.yaw);
          if (pt) {
            const y = groundCapsuleY(
              RAPIER,
              world,
              pt.x + rx * side * 1.2,
              after.y + 2,
              pt.z + rz * side * 1.2,
            );
            ally.snapTo(
              pt.x + rx * side * 1.2,
              y,
              pt.z + rz * side * 1.2,
              pose.yaw,
            );
            allyStuckPrevX[i] = pt.x + rx * side * 1.2;
            allyStuckPrevZ[i] = pt.z + rz * side * 1.2;
          } else {
            const y = groundCapsuleY(
              RAPIER,
              world,
              pose.x + rx * side * 1.5,
              pose.y + 2,
              pose.z + rz * side * 1.5,
            );
            ally.snapTo(
              pose.x + rx * side * 1.5,
              y,
              pose.z + rz * side * 1.5,
              pose.yaw,
            );
            allyStuckPrevX[i] = pose.x + rx * side * 1.5;
            allyStuckPrevZ[i] = pose.z + rz * side * 1.5;
          }
        }
      }

      tickAllyAttack(
        ally,
        combatTargets,
        dt,
        events,
        order,
        hornMelee,
        steer.allowMelee,
        physics,
        projectiles,
      );

      const yawRate =
        shortestYawDelta(ally.lastYaw, ally.yaw) / Math.max(dt, 1e-5);
      ally.motion.update(dt, {
        speed: ally.horizontalSpeed,
        yawRate,
        grounded: true,
        sprinting: ally.horizontalSpeed >= CONFIG.player.walkSpeed * 0.9,
        stance: order,
      });
      ally.lastYaw = ally.yaw;
      const dust = ally.motion.consumeDust();
      if (dust !== 0) {
        const p = ally.body.translation();
        const feet =
          CONFIG.party.capsuleHalfHeight + CONFIG.party.capsuleRadius;
        events.push({
          kind: 'footDust',
          x: p.x,
          y: p.y - feet,
          z: p.z,
          count: dust,
        });
      }
    }

    for (let r = corpseRemove.length - 1; r >= 0; r--) {
      const idx = corpseRemove[r]!;
      const dead = allies[idx]!;
      dead.mesh.parent?.remove(dead.mesh);
      allies.splice(idx, 1);
      allyStuckSec.splice(idx, 1);
      allyStuckPrevX.splice(idx, 1);
      allyStuckPrevZ.splice(idx, 1);
    }
    if (corpseRemove.length > 0) {
      hostBrain.ensureCapacity(allies.length);
    }

    applyChargeContactDamage(allies, order, combatTargets, events, dt);

    return autoOrder;
  };

  const updateAnim = (dt: number): void => {
    for (const ally of allies) {
      ally.animator.setBowGait(ally.role === 'archer');
      ally.animator.update(dt, ally.horizontalSpeed);
    }
  };

  const sync = (): void => {
    for (const ally of allies) ally.syncMesh();
  };

  return {
    allies,
    update,
    updateAnim,
    sync,
    snapshotHoldSlots: () => {
      /* Hold arc drifts each tick via hostOrders. */
    },
    onOrderBroadcast,
    reform,
    sitOpening,
    beginCampStandUp,
    openingSitLocked: () => openingSit,
    tickCampStandUp,
    tryHire,
  };
}

function easeYaw(current: number, target: number, dt: number): number {
  return current + shortestYawDelta(current, target) * Math.min(1, YAW_EASE * dt);
}

function shortestYawDelta(from: number, to: number): number {
  let d = to - from;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function groundCapsuleY(
  RAPIER: PhysicsWorld['rapier'],
  world: PhysicsWorld['world'],
  x: number,
  fromY: number,
  z: number,
): number {
  const feet = CONFIG.party.capsuleHalfHeight + CONFIG.party.capsuleRadius;
  const origin = { x, y: fromY, z };
  const ray = new RAPIER.Ray(origin, { x: 0, y: -1, z: 0 });
  const hit = world.castRay(
    ray,
    GROUND_RAY_MAX,
    true,
    undefined,
    groups(Layers.ALLY, Layers.GROUND),
  );
  if (hit) {
    return fromY - hit.timeOfImpact + feet;
  }
  return fromY;
}

function slotBlockedByProp(
  RAPIER: PhysicsWorld['rapier'],
  world: PhysicsWorld['world'],
  fromX: number,
  fromY: number,
  fromZ: number,
  toX: number,
  toZ: number,
  ally: Ally,
): boolean {
  const dx = toX - fromX;
  const dz = toZ - fromZ;
  const dist = Math.hypot(dx, dz);
  if (dist < 0.2) return false;
  const ray = new RAPIER.Ray(
    { x: fromX, y: fromY, z: fromZ },
    { x: dx / dist, y: 0, z: dz / dist },
  );
  const filterGroups = groups(
    Layers.ALLY,
    Layers.GROUND | Layers.PROP | Layers.DUMMY,
  );
  const hit = world.castRay(
    ray,
    dist,
    true,
    undefined,
    filterGroups,
    ally.collider,
    ally.body,
  );
  if (!hit) return false;
  return hit.timeOfImpact < dist - SLOT_LOS_EPS;
}

function punchStep() {
  return (
    CONFIG.combat.meleeCycle.oneHandSteps.find((s) => s.id === 'punch') ??
    CONFIG.combat.meleeCycle.oneHandSteps[0]!
  );
}

function resetAllyIdleCycle(ally: Ally, dt: number): void {
  ally.meleeIdleLeft += dt;
  if (ally.meleeIdleLeft >= CONFIG.combat.meleeCycle.resetSec) {
    ally.meleeStep = 0;
    ally.meleePoolIndex = -1;
    ally.meleeIdleLeft = 0;
  }
}

function resolveAllyMeleeHit(
  ally: Ally,
  combatTargets: readonly Damageable[],
  events: CombatEvents,
  hornMelee: number,
  damageScale: number,
): void {
  const t = ally.body.translation();
  const fx = Math.sin(ally.yaw);
  const fz = Math.cos(ally.yaw);
  const cone = {
    x: t.x,
    y: t.y,
    z: t.z,
    facingX: fx,
    facingZ: fz,
    range: CONFIG.combat.allyRange,
    coneDot: CONFIG.combat.allyConeDot,
    maxDy: CONFIG.combat.meleeMaxDy,
  };
  const { units, props } = resolveSwingTargets(cone, combatTargets);
  if (units.length === 0 && props.length === 0) {
    events.push({ kind: 'miss', source: 'ally' });
    return;
  }
  const kit = roleCombat(ally.role);
  const dmg = kit.damage * damageScale;
  const strike = (target: Damageable): void => {
    const p = target.position();
    const result = target.takeHit({
      damage: dmg,
      dirX: fx,
      dirZ: fz,
      impulse: kit.impulse * hornMelee,
      stagger: false,
    });
    emitMeleeOutcome(events, 'ally', target, p, fx, fz, result, false);
  };
  for (const target of units) strike(target);
  for (const prop of props) strike(prop);
}

function fireAllyRanged(
  ally: Ally,
  step: RangedCycleStep,
  events: CombatEvents,
  physics: PhysicsWorld,
  projectiles: ProjectilePool,
  hornMelee: number,
): void {
  const target = ally.rangedTarget;
  if (!target || !target.alive || target.team !== 'hostile') {
    events.push({ kind: 'miss', source: 'ally' });
    return;
  }
  const t = ally.body.translation();
  const p = target.position();
  const dx = p.x - t.x;
  const dz = p.z - t.z;
  const dist = Math.hypot(dx, dz) || 1;
  const fx = dx / dist;
  const fz = dz / dist;
  ally.yaw = Math.atan2(fx, fz);
  const muzzle = muzzlePoint(t.x, t.y, t.z, fx, fz);
  const kit = roleCombat(ally.role);
  events.push({ kind: 'swing', source: 'ally' });
  projectiles.fire({
    kind: ally.role === 'archer' ? 'arrow' : 'bolt',
    x: muzzle.x,
    y: muzzle.y,
    z: muzzle.z,
    dirX: fx,
    dirZ: fz,
    speed: Math.max(kit.projectileSpeed, 0.01),
    maxRange: Math.max(dist, 0.4),
    damage: kit.damage * step.damageScale,
    impulse: kit.impulse * hornMelee,
    target,
    events,
    physics,
    ignore: { collider: ally.collider, body: ally.body },
  });
}

function tickAllyAttack(
  ally: Ally,
  combatTargets: readonly Damageable[],
  dt: number,
  events: CombatEvents,
  order: Order,
  hornMelee: number,
  allowMelee: boolean,
  physics: PhysicsWorld,
  projectiles: ProjectilePool,
): void {
  if (order === 'none' || !allowMelee) {
    if (!allowMelee) cancelAllySwing(ally);
    if (ally.attackTimer < 0) {
      resetAllyIdleCycle(ally, dt);
      if (ally.attackCd > 0) ally.attackCd = Math.max(0, ally.attackCd - dt);
      return;
    }
    cancelAllySwing(ally);
    return;
  }

  if (ally.attackCd > 0) ally.attackCd = Math.max(0, ally.attackCd - dt);

  if (ally.attackTimer < 0) {
    resetAllyIdleCycle(ally, dt);
  }

  const rangedSteps = ally.hired ? null : allyRangedSteps(ally.role);
  const hornScale = order === 'charge' ? hornMelee : 1;

  if (ally.attackTimer >= 0) {
    ally.attackTimer -= dt;
    if (rangedSteps && ally.rangedTarget) {
      const step =
        rangedSteps[Math.min(ally.meleePoolIndex, rangedSteps.length - 1)]!;
      if (!ally.rangedReleasing && ally.attackTimer <= 0) {
        ally.rangedReleasing = true;
        ally.attackHitDone = false;
        playAllyRangedRelease(ally.animator, step, {
          timeScale: step.releaseTimeScale * hornScale,
        });
        ally.attackTimer =
          step.releaseStrikeAt / Math.max(step.releaseTimeScale * hornScale, 0.01);
        return;
      }
      if (ally.rangedReleasing && !ally.attackHitDone && ally.attackTimer <= 0) {
        ally.attackHitDone = true;
        fireAllyRanged(ally, step, events, physics, projectiles, hornMelee);
        ally.meleeStep += 1;
        ally.meleeIdleLeft = 0;
        const recover =
          (step.releaseRecoverAt - step.releaseStrikeAt) /
          Math.max(step.releaseTimeScale * hornScale, 0.01);
        ally.attackTimer = recover;
        return;
      }
      if (ally.rangedReleasing && ally.attackHitDone && ally.attackTimer <= 0) {
        ally.attackTimer = -1;
        ally.rangedReleasing = false;
        ally.rangedTarget = null;
      }
      return;
    }

    if (!ally.attackHitDone && ally.attackTimer <= 0) {
      ally.attackHitDone = true;
      const steps =
        rangedSteps && ally.meleePoolIndex < 0
          ? [punchStep()]
          : allyMeleeSteps(ally);
      const step =
        steps[Math.min(Math.max(ally.meleePoolIndex, 0), steps.length - 1)]!;
      resolveAllyMeleeHit(ally, combatTargets, events, hornMelee, step.damageScale);
      ally.meleeStep += 1;
      ally.meleeIdleLeft = 0;
    }
    return;
  }

  if (!allowMelee) return;
  if (ally.attackCd > 0) return;

  const t = ally.body.translation();
  const hostilesOnly = combatTargets.filter((c) => c.team === 'hostile');
  const fightRange = allyFightRange(ally);
  const closeFoe = nearestTarget(
    t.x,
    t.z,
    hostilesOnly,
    CONFIG.combat.allyRange,
    'hostile',
  );
  const farFoe = nearestTarget(
    t.x,
    t.z,
    hostilesOnly,
    fightRange,
    'hostile',
  );
  if (!farFoe) return;

  if (order === 'hold') ally.animator.setBrace(false);

  const jitter = 0.85 + Math.random() * 0.3;
  const kit = roleCombat(ally.role);

  if (rangedSteps && !closeFoe) {
    ally.meleePoolIndex = nextMeleePoolIndex(
      ally.meleePoolIndex,
      rangedSteps.length,
    );
    const step = rangedSteps[ally.meleePoolIndex]!;
    const p = farFoe.position();
    ally.yaw = Math.atan2(p.x - t.x, p.z - t.z);
    ally.rangedTarget = farFoe;
    ally.rangedReleasing = false;
    ally.attackTimer = step.windupMs / 1000;
    ally.attackHitDone = true;
    const swingSec =
      step.windupMs / 1000 +
      step.releaseRecoverAt / Math.max(step.releaseTimeScale, 0.01);
    ally.attackCd = Math.max(kit.cooldown * jitter, swingSec) / hornScale;
    playAllyRangedWindup(ally.animator, step, {
      timeScale: step.clipTimeScale * hornScale,
    });
    return;
  }

  const meleeFoe = closeFoe ?? farFoe;
  const steps = rangedSteps ? [punchStep()] : allyMeleeSteps(ally);
  if (rangedSteps) {
    ally.meleePoolIndex = -1;
  } else {
    ally.meleePoolIndex = nextMeleePoolIndex(ally.meleePoolIndex, steps.length);
  }
  const step = steps[Math.min(Math.max(ally.meleePoolIndex, 0), steps.length - 1)]!;
  const p = meleeFoe.position();
  ally.yaw = Math.atan2(p.x - t.x, p.z - t.z);

  ally.rangedTarget = null;
  ally.rangedReleasing = false;
  ally.attackTimer = step.windupMs / 1000;
  ally.attackHitDone = false;
  const swingSec =
    (step.windupMs + step.activeMs + step.recoverMs) / 1000;
  ally.attackCd = Math.max(kit.cooldown * jitter, swingSec) / hornScale;

  if (!rangedSteps && order === 'hold' && ally.meleeStep === 0) {
    ally.animator.playUpper('blockAttack', {
      fadeIn: 0.04,
      fadeOut: 0.1,
      timeScale: 1.1,
      endAt: 0.45,
    });
  } else {
    playAllyMeleeStep(ally.animator, step, {
      timeScale: step.clipTimeScale * hornScale,
    });
  }
}
