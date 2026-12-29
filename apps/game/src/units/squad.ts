import type * as THREE from 'three';
import { CONFIG, partyHireableMax } from '@peak/game-config';
import {
  createHostOrdersBrain,
  type HostOrdersBrain,
} from '../ai/hostOrders';
import type { MainCharacterPose, SlotXZ } from '../ai/formation';
import type { Order } from '../ai/orders';
import { createTrail } from '../ai/trail';
import type { CombatEvents } from '../combat/events';
import { type Damageable } from '../combat/melee';
import type { ProjectilePool } from '../combat/projectilePool';
import type { RangedJuice } from '../feel/rangedJuice';
import { Layers, groups } from '../physics/layers';
import type { PhysicsWorld } from '../physics/world';
import { createAlly, type Ally } from './ally';
import { applyChargeContactDamage } from '../combat/chargeContact';
import {
  locoRelativeFromYaw,
  maybeHopAfterBlockedMove,
  moveAlly,
  resetAllyMoveVel,
} from './allyMove';
import {
  allyMeleeActive,
  allyMeleeBlocksMove,
  allyMeleeDisplacement,
  resetAllyMelee,
  tickAllyCombat,
} from './allyMelee';
import { lodStrideForDistance, type CharacterClips } from './characterAnimator';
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
  rangedJuice: RangedJuice,
  startCount: number = CONFIG.party.allyCount,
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
  /** Hero XZ from the last update; drives per-ally animation LOD. */
  let lodPoseX = 0;
  let lodPoseZ = 0;
  /** Alive-or-dead hostile subset of combatTargets, rebuilt in place each frame. */
  const hostiles: Damageable[] = [];
  let sepX = new Float64Array(allies.length);
  let sepZ = new Float64Array(allies.length);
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
      resetAllyMoveVel(allies[i]!);
      resetAllyMelee(allies[i]!);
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
        ally.locoLocalX = 0;
        ally.locoLocalZ = 0;
      }
      return null;
    }
    const n = allies.length;
    trail.push(pose.x, pose.z);
    lodPoseX = pose.x;
    lodPoseZ = pose.z;
    const hornBuff = (opts?.hornBuffRemaining ?? 0) > 0;
    const hornMelee = hornBuff ? CONFIG.orders.hornMeleeMult : 1;
    const hornMove = hornBuff ? CONFIG.orders.hornChargeSpeedMult : 1;

    if (order === 'none' && lastOrder !== 'none') {
      hostBrain.clear(allies);
    }
    lastOrder = order;

    hostiles.length = 0;
    for (let i = 0; i < combatTargets.length; i++) {
      const t = combatTargets[i]!;
      if (t.team === 'hostile') hostiles.push(t);
    }

    let autoOrder: Order | null = null;
    if (hostBrain.tickSquad(dt, order, pose, hostiles, localHostiles)) {
      hostBrain.clear(allies);
      autoOrder = 'none';
      order = 'none';
      lastOrder = 'none';
    }

    if (sepX.length < n) {
      sepX = new Float64Array(n);
      sepZ = new Float64Array(n);
    } else {
      sepX.fill(0, 0, n);
      sepZ.fill(0, 0, n);
    }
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

      if (allyMeleeBlocksMove(ally)) {
        const fx = Math.sin(ally.yaw);
        const fz = Math.cos(ally.yaw);
        const step = allyMeleeDisplacement(ally, dt, fx, fz);
        vx = dt > 1e-6 ? step.x / dt : 0;
        vz = dt > 1e-6 ? step.z / dt : 0;
      }

      const beforeHop = ally.body.translation();
      const applied = moveAlly(ally, vx, vz, dt, {
        ramp: !allyMeleeBlocksMove(ally),
      });
      const afterHop = ally.body.translation();
      const movedX = afterHop.x - beforeHop.x;
      const movedZ = afterHop.z - beforeHop.z;
      const travelX = dt > 1e-6 ? movedX / dt : 0;
      const travelZ = dt > 1e-6 ? movedZ / dt : 0;
      const rel = locoRelativeFromYaw(ally.yaw, travelX, travelZ);
      ally.locoLocalX = rel.localX;
      ally.locoLocalZ = rel.localZ;
      maybeHopAfterBlockedMove(
        ally,
        RAPIER,
        world,
        applied.vx,
        applied.vz,
        movedX,
        movedZ,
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
        const desiredSpeed = Math.hypot(applied.vx, applied.vz);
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

      tickAllyCombat(
        ally,
        combatTargets,
        hostiles,
        dt,
        events,
        order,
        hornMelee,
        steer.allowMelee,
        physics,
        projectiles,
        rangedJuice,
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
          seat: ally.slotIndex + 1,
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
      const lp = ally.body.translation();
      ally.animator.setLodStride(
        lodStrideForDistance(Math.hypot(lp.x - lodPoseX, lp.z - lodPoseZ)),
      );
      ally.animator.setBowGait(ally.role === 'archer');
      const settled =
        ally.horizontalSpeed < CONFIG.party.locoWalkSpeed &&
        !allyMeleeActive(ally);
      ally.animator.setBowHold(
        ally.alive &&
          ally.role === 'archer' &&
          !openingSit &&
          settled,
      );
      ally.animator.update(dt, ally.horizontalSpeed, {
        localX: ally.locoLocalX,
        localZ: ally.locoLocalZ,
      });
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
