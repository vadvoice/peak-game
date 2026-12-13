import type * as THREE from 'three';
import { CONFIG, partyHireableMax } from '@peak/game-config';
import { nearestClusterCentroid } from '../ai/charge';
import {
  computeFollowSlots,
  computeHoldSlots,
  lateralScaleFromClearWidth,
  type HetmanPose,
  type SlotXZ,
} from '../ai/formation';
import type { Order } from '../ai/orders';
import { createTrail } from '../ai/trail';
import type { CombatEvents } from '../combat/events';
import {
  emitMeleeOutcome,
  nearestTarget,
  resolveSwingTargets,
  type Damageable,
} from '../combat/melee';
import { Layers, groups } from '../physics/layers';
import type { PhysicsWorld } from '../physics/world';
import { createAlly, type Ally } from './ally';
import type { CharacterClips } from './characterAnimator';

export type HireResult = 'hired' | 'full';

export type Squad = {
  allies: Ally[];
  update: (
    dt: number,
    order: Order,
    pose: HetmanPose,
    combatTargets: readonly Damageable[],
    events: CombatEvents,
  ) => void;
  updateAnim: (dt: number) => void;
  sync: () => void;
  snapshotHoldSlots: (pose: HetmanPose) => void;
  /** Snap allies onto Follow slots (respawn / restart). */
  reform: (pose: HetmanPose) => void;
  /** Grow party by one ally up to partyHireableMax(). */
  tryHire: (pose: HetmanPose) => Promise<HireResult>;
};

const GROUND_RAY_MAX = 8;
const YAW_EASE = 10;
const SLOT_LOS_EPS = 0.15;
const CHOKE_ENGAGE_SCALE = 0.5;
export async function createSquad(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  hetmanSpawn: { x: number; y: number; z: number },
  clips: CharacterClips,
): Promise<Squad> {
  const { rapier: RAPIER, world } = physics;
  const offsets = CONFIG.party.slotOffsets;
  const allies: Ally[] = [];
  const trail = createTrail(
    CONFIG.party.trailCapacity,
    CONFIG.party.trailSampleSpacing,
  );
  trail.reset(hetmanSpawn.x, hetmanSpawn.z);

  const initialPose: HetmanPose = {
    x: hetmanSpawn.x,
    y: hetmanSpawn.y,
    z: hetmanSpawn.z,
    yaw: 0,
  };
  const startCount = CONFIG.party.allyCount;
  const spawnSlots = computeFollowSlots(
    initialPose,
    offsets,
    startCount,
    CONFIG.party.allySlotLags,
  );

  for (let i = 0; i < startCount; i++) {
    const slot = spawnSlots[i]!;
    const y = groundCapsuleY(
      RAPIER,
      world,
      slot.x,
      hetmanSpawn.y + 2,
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
        },
      ),
    );
  }

  let holdSlots: SlotXZ[] | null = null;
  let lastOrder: Order = 'follow';

  const snapshotHoldSlots = (pose: HetmanPose): void => {
    holdSlots = computeHoldSlots(
      pose,
      offsets,
      allies.length,
      CONFIG.party.holdSlotScale,
    );
  };

  const reform = (pose: HetmanPose): void => {
    holdSlots = null;
    lastOrder = 'follow';
    trail.reset(pose.x, pose.z);
    const slots = computeFollowSlots(
      pose,
      offsets,
      allies.length,
      allies.map((a) => a.slotLag),
    );
    for (let i = 0; i < allies.length; i++) {
      const slot = slots[i]!;
      const y = groundCapsuleY(
        RAPIER,
        world,
        slot.x,
        pose.y + 2,
        slot.z,
      );
      allies[i]!.snapTo(slot.x, y, slot.z, pose.yaw);
    }
  };

  const tryHire = async (pose: HetmanPose): Promise<HireResult> => {
    if (allies.length >= partyHireableMax()) return 'full';
    const i = allies.length;
    const slots = computeFollowSlots(
      pose,
      offsets,
      i + 1,
      [
        ...allies.map((a) => a.slotLag),
        CONFIG.party.allySlotLags[i] ?? 0.4,
      ],
    );
    const slot = slots[i]!;
    const y = groundCapsuleY(RAPIER, world, slot.x, pose.y + 2, slot.z);
    const ally = await createAlly(
      physics,
      scene,
      { x: slot.x, y, z: slot.z },
      clips,
      {
        tintHue: 0.06 + i * 0.03,
        speedScale: CONFIG.party.allySpeedScales[i] ?? 1,
        slotLag: CONFIG.party.allySlotLags[i] ?? 0.4,
      },
    );
    ally.mesh.traverse((obj) => {
      obj.userData.skipCameraCollision = true;
    });
    allies.push(ally);
    holdSlots = null;
    return 'hired';
  };

  const update = (
    dt: number,
    order: Order,
    pose: HetmanPose,
    combatTargets: readonly Damageable[],
    events: CombatEvents,
  ): void => {
    const n = allies.length;
    trail.push(pose.x, pose.z);

    if (order === 'charge' && lastOrder !== 'charge') {
      const feet =
        CONFIG.party.capsuleHalfHeight + CONFIG.party.capsuleRadius;
      for (const ally of allies) {
        const p = ally.body.translation();
        events.push({
          kind: 'footDust',
          x: p.x,
          y: p.y - feet,
          z: p.z,
          count: 1,
        });
      }
    }
    lastOrder = order;

    const hostiles = combatTargets.filter((t) => t.team === 'hostile');

    const hostilePositions = hostiles
      .filter((h) => h.alive)
      .map((h) => {
        const p = h.position();
        return { x: p.x, y: p.y, z: p.z };
      });

    const lateralScale =
      order === 'follow'
        ? lateralScaleFromClearWidth(
            measureClearWidth(RAPIER, world, pose),
            CONFIG.party.chokeWidth,
            CONFIG.party.openWidth,
          )
        : 1;

    let slotTargets: SlotXZ[];
    if (order === 'hold') {
      if (!holdSlots) snapshotHoldSlots(pose);
      slotTargets = holdSlots!;
    } else {
      holdSlots = null;
      slotTargets = computeFollowSlots(
        pose,
        offsets,
        n,
        allies.map((a) => a.slotLag),
        order === 'follow' ? lateralScale : 1,
      );
    }

    const sepX = new Float64Array(n);
    const sepZ = new Float64Array(n);
    const sepR = CONFIG.party.separationRadius;
    const sepStr =
      order === 'follow' && lateralScale < 0.35
        ? CONFIG.party.separationStrength * 0.45
        : CONFIG.party.separationStrength;
    for (let i = 0; i < n; i++) {
      const ai = allies[i]!.body.translation();
      for (let j = i + 1; j < n; j++) {
        const aj = allies[j]!.body.translation();
        const dx = ai.x - aj.x;
        const dz = ai.z - aj.z;
        const dist = Math.hypot(dx, dz);
        if (dist >= sepR || dist < 1e-4) continue;
        const push = ((sepR - dist) / sepR) * sepStr;
        const nx = dx / dist;
        const nz = dz / dist;
        sepX[i]! += nx * push;
        sepZ[i]! += nz * push;
        sepX[j]! -= nx * push;
        sepZ[j]! -= nz * push;
      }
    }

    for (let i = 0; i < allies.length; i++) {
      const ally = allies[i]!;
      const slot = slotTargets[i]!;
      const t = ally.body.translation();

      // Decay pushback from enemy hits.
      const pushDecay = Math.exp(-6 * dt);
      ally.pushVx *= pushDecay;
      ally.pushVz *= pushDecay;
      if (Math.hypot(ally.pushVx, ally.pushVz) < 0.05) {
        ally.pushVx = 0;
        ally.pushVz = 0;
      }

      let targetX = slot.x;
      let targetZ = slot.z;

      if (order === 'charge') {
        const nearest = nearestTarget(t.x, t.z, hostiles, 40, 'hostile');
        if (nearest) {
          const p = nearest.position();
          targetX = p.x;
          targetZ = p.z;
        } else {
          const centroid = nearestClusterCentroid(
            { x: t.x, y: t.y, z: t.z },
            hostilePositions,
          );
          if (centroid) {
            targetX = centroid.x;
            targetZ = centroid.z;
          }
        }
      } else if (order === 'follow') {
        const slotDist = Math.hypot(slot.x - t.x, slot.z - t.z);
        const useTrail =
          lateralScale < 0.35 ||
          slotDist > CONFIG.party.trailFarDistance ||
          slotBlockedByProp(RAPIER, world, t.x, t.y, t.z, slot.x, slot.z, ally);

        if (useTrail && trail.ready()) {
          const depth =
            (i + 1) * CONFIG.party.trailAllySpacing + ally.slotLag;
          const pt = trail.pointBehind(depth);
          if (pt) {
            targetX = pt.x;
            targetZ = pt.z;
          }
        } else if (lateralScale > CHOKE_ENGAGE_SCALE) {
          // Step out toward a nearby foe within leash of the slot, then return.
          const foe = nearestTarget(
            slot.x,
            slot.z,
            hostiles,
            CONFIG.combat.allyEngageLeash,
            'hostile',
          );
          if (foe) {
            const p = foe.position();
            targetX = p.x;
            targetZ = p.z;
          }
        }
      }
      // Hold: never leave the slot — face and strike whatever comes into reach.

      const dx = targetX - t.x;
      const dz = targetZ - t.z;
      const dist = Math.hypot(dx, dz);

      let vx = 0;
      let vz = 0;

      if (order === 'charge') {
        const stepSpeed = CONFIG.party.chargeSpeed * ally.speedScale;
        if (dist > 1e-4) {
          vx = (dx / dist) * stepSpeed;
          vz = (dz / dist) * stepSpeed;
          ally.yaw = Math.atan2(dx, dz);
        }
        applyChargeImpulse(ally, combatTargets, dx, dz, events);
      } else if (order === 'hold') {
        // Stay on slot; soft arrive.
        if (dist > CONFIG.party.followArriveRadius) {
          const speed =
            Math.min(
              CONFIG.party.followMaxSpeed * 0.55 * ally.speedScale,
              dist * CONFIG.party.followCatchUp,
            );
          vx = (dx / dist) * speed;
          vz = (dz / dist) * speed;
        }
        const foe = nearestTarget(
          t.x,
          t.z,
          hostiles,
          CONFIG.combat.allyRange + 0.4,
          'hostile',
        );
        if (foe) {
          const p = foe.position();
          ally.yaw = easeYaw(
            ally.yaw,
            Math.atan2(p.x - t.x, p.z - t.z),
            dt,
          );
        } else {
          ally.yaw = easeYaw(ally.yaw, pose.yaw, dt);
        }
      } else {
        if (dist > CONFIG.party.followArriveRadius) {
          const catchSpeed = dist * CONFIG.party.followCatchUp;
          const maxSpeed = CONFIG.party.followMaxSpeed * ally.speedScale;
          const speed = Math.min(maxSpeed, catchSpeed);
          vx = (dx / dist) * speed;
          vz = (dz / dist) * speed;
        } else if (dist > 1e-4) {
          const speed =
            (dist / CONFIG.party.followArriveRadius) *
            CONFIG.party.followMaxSpeed *
            0.35 *
            ally.speedScale;
          vx = (dx / dist) * speed;
          vz = (dz / dist) * speed;
        }

        vx += sepX[i]!;
        vz += sepZ[i]!;

        const moveLen = Math.hypot(vx, vz);
        if (moveLen > 0.35) {
          ally.yaw = easeYaw(ally.yaw, Math.atan2(vx, vz), dt);
        } else {
          const foe = nearestTarget(
            t.x,
            t.z,
            hostiles,
            CONFIG.combat.allyRange + 0.6,
            'hostile',
          );
          if (foe) {
            const p = foe.position();
            ally.yaw = easeYaw(
              ally.yaw,
              Math.atan2(p.x - t.x, p.z - t.z),
              dt,
            );
          } else {
            ally.yaw = easeYaw(ally.yaw, pose.yaw, dt);
          }
        }
      }

      vx += ally.pushVx;
      vz += ally.pushVz;

      ally.horizontalSpeed = Math.hypot(vx, vz);

      const nx = t.x + vx * dt;
      const nz = t.z + vz * dt;
      const ny = groundCapsuleY(
        RAPIER,
        world,
        nx,
        ally.groundedY + 2.5,
        nz,
        ally,
      );

      ally.setTranslation(nx, ny, nz);
      tickAllyAttack(ally, combatTargets, dt, events);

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
  };

  const updateAnim = (dt: number): void => {
    for (const ally of allies) {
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
    snapshotHoldSlots,
    reform,
    tryHire,
  };
}

function easeYaw(current: number, target: number, dt: number): number {
  return current + shortestYawDelta(current, target) * Math.min(1, YAW_EASE * dt);
}

function shortestYawDelta(from: number, to: number): number {
  let delta = to - from;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  return delta;
}

function groundCapsuleY(
  RAPIER: PhysicsWorld['rapier'],
  world: PhysicsWorld['world'],
  x: number,
  rayOriginY: number,
  z: number,
  ally?: Ally,
): number {
  const half = CONFIG.party.capsuleHalfHeight;
  const radius = CONFIG.party.capsuleRadius;
  const capsuleCenterAboveFoot = half + radius;

  const ray = new RAPIER.Ray(
    { x, y: rayOriginY, z },
    { x: 0, y: -1, z: 0 },
  );
  const filterGroups = groups(Layers.ALLY, Layers.GROUND);
  const hit = world.castRay(
    ray,
    GROUND_RAY_MAX,
    true,
    undefined,
    filterGroups,
    ally?.collider,
    ally?.body,
  );

  if (hit) {
    const groundY = rayOriginY - hit.timeOfImpact;
    const y = groundY + capsuleCenterAboveFoot;
    if (ally) ally.groundedY = y;
    return y;
  }

  return ally?.groundedY ?? rayOriginY;
}

/** Left+right clearance vs PROP from Hetman (m). Misses count as full ray length. */
function measureClearWidth(
  RAPIER: PhysicsWorld['rapier'],
  world: PhysicsWorld['world'],
  pose: HetmanPose,
): number {
  const maxLen = CONFIG.party.chokeRayLength;
  const cos = Math.cos(pose.yaw);
  const sin = Math.sin(pose.yaw);
  // Local +X / −X in world XZ (same basis as slotWorldXZ).
  const rightX = cos;
  const rightZ = -sin;
  const y = pose.y + 0.9;
  // Palisade/gate = GROUND; verge props / trunks / house footprints = PROP.
  const filterGroups = groups(Layers.ALLY, Layers.GROUND | Layers.PROP);

  const castSide = (sx: number, sz: number): number => {
    const ray = new RAPIER.Ray({ x: pose.x, y, z: pose.z }, { x: sx, y: 0, z: sz });
    const hit = world.castRay(ray, maxLen, true, undefined, filterGroups);
    return hit ? hit.timeOfImpact : maxLen;
  };

  return castSide(rightX, rightZ) + castSide(-rightX, -rightZ);
}

/** True when a wall (GROUND/PROP) sits between ally and Follow slot on XZ. */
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
    { x: fromX, y: fromY + 0.35, z: fromZ },
    { x: dx / dist, y: 0, z: dz / dist },
  );
  const filterGroups = groups(Layers.ALLY, Layers.GROUND | Layers.PROP);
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

function applyChargeImpulse(
  ally: Ally,
  combatTargets: readonly Damageable[],
  dx: number,
  dz: number,
  events: CombatEvents,
): void {
  const at = ally.body.translation();
  const range = CONFIG.party.chargeContactRange;
  const impulse = CONFIG.party.chargeImpulse;
  const len = Math.hypot(dx, dz);
  const fx = len > 1e-4 ? dx / len : Math.sin(ally.yaw);
  const fz = len > 1e-4 ? dz / len : Math.cos(ally.yaw);

  for (const target of combatTargets) {
    if (!target.alive) continue;
    // Charge contact uses a short per-target cooldown via attackCd when heavy.
    if (ally.attackCd > 0.35) continue;
    const dp = target.position();
    const ddx = dp.x - at.x;
    const ddz = dp.z - at.z;
    const dist = Math.hypot(ddx, ddz);
    if (dist > range || dist < 1e-3) continue;
    const result = target.takeHit({
      damage: CONFIG.combat.chargeDamage,
      dirX: fx,
      dirZ: fz,
      impulse,
      stagger: true,
    });
    if (!result.hit) continue;
    ally.attackCd = 0.45;
    emitMeleeOutcome(events, 'ally', target, dp, fx, fz, result, true);
  }
}

function tickAllyAttack(
  ally: Ally,
  combatTargets: readonly Damageable[],
  dt: number,
  events: CombatEvents,
): void {
  if (ally.attackCd > 0) ally.attackCd = Math.max(0, ally.attackCd - dt);

  if (ally.attackTimer >= 0) {
    ally.attackTimer -= dt;
    if (!ally.attackHitDone && ally.attackTimer <= 0) {
      ally.attackHitDone = true;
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
      const { units, prop } = resolveSwingTargets(cone, combatTargets);
      if (units.length === 0 && !prop) {
        events.push({ kind: 'miss', source: 'ally' });
      } else {
        const strike = (target: Damageable): void => {
          const p = target.position();
          const result = target.takeHit({
            damage: CONFIG.combat.allyDamage,
            dirX: fx,
            dirZ: fz,
            impulse: CONFIG.combat.allyImpulse,
            stagger: false,
          });
          emitMeleeOutcome(events, 'ally', target, p, fx, fz, result, false);
        };
        for (const target of units) strike(target);
        if (prop) strike(prop);
      }
    }
    return;
  }

  if (ally.attackCd > 0) return;

  const t = ally.body.translation();
  const hostilesOnly = combatTargets.filter((t) => t.team === 'hostile');
  const foe = nearestTarget(
    t.x,
    t.z,
    hostilesOnly,
    CONFIG.combat.allyRange,
    'hostile',
  );
  if (!foe) return;

  const p = foe.position();
  ally.yaw = Math.atan2(p.x - t.x, p.z - t.z);
  ally.attackTimer = CONFIG.combat.allyHitDelayMs / 1000;
  ally.attackHitDone = false;
  const jitter = 0.85 + Math.random() * 0.3;
  ally.attackCd = CONFIG.combat.allyCooldown * jitter;
  ally.animator.playUpper('slashDiagonal', {
    startAt: 0.12,
    timeScale: 1.2,
    fadeIn: 0.05,
    fadeOut: 0.12,
    endAt: 0.7,
  });
  events.push({ kind: 'swing', source: 'ally' });
}
