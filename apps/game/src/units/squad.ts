import type * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import { nearestClusterCentroid } from '../ai/charge';
import {
  computeFollowSlots,
  computeHoldSlots,
  type HetmanPose,
  type SlotXZ,
} from '../ai/formation';
import type { Order } from '../ai/orders';
import { Layers, groups } from '../physics/layers';
import type { PhysicsWorld } from '../physics/world';
import { applyDamage, type Dummy } from '../world/dummies';
import { createAlly, type Ally } from './ally';
import type { LocomotionClips } from './characterAnimator';

export type Squad = {
  allies: Ally[];
  update: (
    dt: number,
    order: Order,
    pose: HetmanPose,
    dummies: Dummy[],
  ) => void;
  /** Advance locomotion mixers (render-frame dt). */
  updateAnim: (dt: number) => void;
  sync: () => void;
  /** Snapshot denser Hold slots in world XZ (for Hold). */
  snapshotHoldSlots: (pose: HetmanPose) => void;
};

const GROUND_RAY_MAX = 8;
const YAW_EASE = 10;

export async function createSquad(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  hetmanSpawn: { x: number; y: number; z: number },
  clips: LocomotionClips,
): Promise<Squad> {
  const { rapier: RAPIER, world } = physics;
  const count = CONFIG.party.allyCount;
  const offsets = CONFIG.party.slotOffsets;
  const allies: Ally[] = [];

  const initialPose: HetmanPose = {
    x: hetmanSpawn.x,
    y: hetmanSpawn.y,
    z: hetmanSpawn.z,
    yaw: 0,
  };
  const spawnSlots = computeFollowSlots(
    initialPose,
    offsets,
    count,
    CONFIG.party.allySlotLags,
  );

  for (let i = 0; i < count; i++) {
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

  const snapshotHoldSlots = (pose: HetmanPose): void => {
    holdSlots = computeHoldSlots(
      pose,
      offsets,
      count,
      CONFIG.party.holdSlotScale,
    );
  };

  const update = (
    dt: number,
    order: Order,
    pose: HetmanPose,
    dummies: Dummy[],
  ): void => {
    const dummyPositions = dummies
      .filter((d) => d.alive)
      .map((d) => {
        const t = d.body.translation();
        return { x: t.x, y: t.y, z: t.z };
      });

    let targets: SlotXZ[];

    if (order === 'hold') {
      if (!holdSlots) snapshotHoldSlots(pose);
      targets = holdSlots!;
    } else if (order === 'charge') {
      targets = allies.map((ally) => {
        const t = ally.body.translation();
        const centroid = nearestClusterCentroid(
          { x: t.x, y: t.y, z: t.z },
          dummyPositions,
        );
        return centroid
          ? { x: centroid.x, z: centroid.z }
          : { x: t.x, z: t.z };
      });
    } else {
      holdSlots = null;
      targets = computeFollowSlots(
        pose,
        offsets,
        count,
        allies.map((a) => a.slotLag),
      );
    }

    // Soft pairwise separation (accumulated before integrate).
    const sepX = new Float64Array(count);
    const sepZ = new Float64Array(count);
    const sepR = CONFIG.party.separationRadius;
    const sepStr = CONFIG.party.separationStrength;
    for (let i = 0; i < count; i++) {
      const ai = allies[i]!.body.translation();
      for (let j = i + 1; j < count; j++) {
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
      const target = targets[i]!;
      const t = ally.body.translation();
      const dx = target.x - t.x;
      const dz = target.z - t.z;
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
        applyChargeImpulse(ally, dummies, dx, dz);
      } else {
        // Elastic seek: far → sprint catch-up; near → ease in.
        if (dist > CONFIG.party.followArriveRadius) {
          const catchSpeed = dist * CONFIG.party.followCatchUp;
          const maxSpeed =
            CONFIG.party.followMaxSpeed * ally.speedScale;
          const speed = Math.min(maxSpeed, catchSpeed);
          vx = (dx / dist) * speed;
          vz = (dz / dist) * speed;
        } else if (dist > 1e-4) {
          // Soft arrive inside radius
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
          const face = Math.atan2(vx, vz);
          ally.yaw = easeYaw(ally.yaw, face, dt);
        } else {
          ally.yaw = easeYaw(ally.yaw, pose.yaw, dt);
        }
      }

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

  return { allies, update, updateAnim, sync, snapshotHoldSlots };
}

function easeYaw(current: number, target: number, dt: number): number {
  let delta = target - current;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  return current + delta * Math.min(1, YAW_EASE * dt);
}

/** Capsule center Y so feet sit on ground hit; never copies Hetman airborne Y. */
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
  // Membership ALLY querying GROUND (packed interaction groups).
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

function applyChargeImpulse(
  ally: Ally,
  dummies: Dummy[],
  dx: number,
  dz: number,
): void {
  const at = ally.body.translation();
  const range = CONFIG.party.chargeContactRange;
  const impulse = CONFIG.party.chargeImpulse;
  const len = Math.hypot(dx, dz);
  const fx = len > 1e-4 ? dx / len : Math.sin(ally.yaw);
  const fz = len > 1e-4 ? dz / len : Math.cos(ally.yaw);

  for (const dummy of dummies) {
    if (!dummy.alive || dummy.chargeHitCd > 0) continue;
    const dp = dummy.body.translation();
    const ddx = dp.x - at.x;
    const ddz = dp.z - at.z;
    const dist = Math.hypot(ddx, ddz);
    if (dist > range || dist < 1e-3) continue;
    const result = applyDamage(dummy, CONFIG.combat.chargeDamage, {
      x: fx * impulse,
      y: impulse * 0.2,
      z: fz * impulse,
    });
    if (result.hit) dummy.chargeHitCd = 0.45;
  }
}
