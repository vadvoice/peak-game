import type * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import { nearestClusterCentroid } from '../ai/charge';
import {
  computeFollowSlots,
  type HetmanPose,
} from '../ai/formation';
import type { Order } from '../ai/orders';
import type { PhysicsWorld } from '../physics/world';
import type { Dummy } from '../world/dummies';
import { createAlly, type Ally } from './ally';

export type Squad = {
  allies: Ally[];
  update: (
    dt: number,
    order: Order,
    pose: HetmanPose,
    dummies: Dummy[],
  ) => void;
  sync: () => void;
  /** Snapshot current follow slots into world space (for Hold). */
  snapshotHoldSlots: (pose: HetmanPose) => void;
};

export function createSquad(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  hetmanSpawn: { x: number; y: number; z: number },
): Squad {
  const count = CONFIG.party.allyCount;
  const offsets = CONFIG.party.slotOffsets;
  const allies: Ally[] = [];

  const initialPose: HetmanPose = {
    x: hetmanSpawn.x,
    y: hetmanSpawn.y,
    z: hetmanSpawn.z,
    yaw: 0,
  };
  const spawnSlots = computeFollowSlots(initialPose, offsets, count);

  for (let i = 0; i < count; i++) {
    const slot = spawnSlots[i]!;
    allies.push(createAlly(physics, scene, slot, 0.06 + i * 0.03));
  }

  let holdSlots: Array<{ x: number; y: number; z: number }> | null =
    null;

  const snapshotHoldSlots = (pose: HetmanPose): void => {
    holdSlots = computeFollowSlots(pose, offsets, count);
  };

  const update = (
    dt: number,
    order: Order,
    pose: HetmanPose,
    dummies: Dummy[],
  ): void => {
    const lerp = Math.min(1, CONFIG.party.slotLerp * dt);
    const dummyPositions = dummies.map((d) => {
      const t = d.body.translation();
      return { x: t.x, y: t.y, z: t.z };
    });

    let targets: Array<{ x: number; y: number; z: number }>;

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
        return centroid ?? { x: t.x, y: pose.y, z: t.z };
      });
    } else {
      holdSlots = null;
      targets = computeFollowSlots(pose, offsets, count);
    }

    for (let i = 0; i < allies.length; i++) {
      const ally = allies[i]!;
      const target = targets[i]!;
      const t = ally.body.translation();

      let nx: number;
      let ny: number;
      let nz: number;

      if (order === 'charge') {
        const dx = target.x - t.x;
        const dz = target.z - t.z;
        const dist = Math.hypot(dx, dz);
        const step = CONFIG.party.chargeSpeed * dt;
        if (dist > 1e-4) {
          const move = Math.min(step, dist);
          nx = t.x + (dx / dist) * move;
          nz = t.z + (dz / dist) * move;
          ally.yaw = Math.atan2(dx, dz);
        } else {
          nx = t.x;
          nz = t.z;
        }
        ny = pose.y;
        applyChargeImpulse(ally, dummies, dx, dz);
      } else {
        nx = t.x + (target.x - t.x) * lerp;
        ny = t.y + (target.y - t.y) * lerp;
        nz = t.z + (target.z - t.z) * lerp;
        const dx = target.x - t.x;
        const dz = target.z - t.z;
        if (dx * dx + dz * dz > 1e-6) {
          ally.yaw = Math.atan2(dx, dz);
        } else {
          ally.yaw = pose.yaw;
        }
      }

      ally.setTranslation(nx, ny, nz);
    }
  };

  const sync = (): void => {
    for (const ally of allies) ally.syncMesh();
  };

  return { allies, update, sync, snapshotHoldSlots };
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
    const dp = dummy.body.translation();
    const ddx = dp.x - at.x;
    const ddz = dp.z - at.z;
    const dist = Math.hypot(ddx, ddz);
    if (dist > range || dist < 1e-3) continue;
    dummy.body.applyImpulse(
      { x: fx * impulse, y: impulse * 0.2, z: fz * impulse },
      true,
    );
  }
}
