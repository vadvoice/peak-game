import type * as THREE from 'three';
import { CONFIG, Layers } from '@peak/game-config';
import { stepVillagerWander } from '../ai/villagerWander';
import { steerVelocityAroundObstacles } from '../ai/obstacleSteer';
import type { PhysicsWorld } from '../physics/world';
import type { CharacterClips } from '../units/characterAnimator';
import { moveAlly } from '../units/allyMove';
import {
  createVillager,
  type Villager,
  type VillagerKind,
} from '../units/villager';
import { sampleHeight } from '../world/landform';

export type VillagePeople = {
  villagers: Villager[];
  update: (dt: number) => void;
  updateAnim: (dt: number) => void;
  sync: () => void;
  nearestHireable: (x: number, z: number) => Villager | null;
  /** Remove from pool (caller promotes / owns the body). */
  take: (v: Villager) => boolean;
};

const KINDS: readonly VillagerKind[] = ['rogue', 'rogueHooded'];
const YAW_EASE = 8;

/**
 * Spawn hireable wander NPCs around the village well.
 */
export async function createVillagePeople(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  clips: CharacterClips,
  hubCenter: { x: number; z: number },
): Promise<VillagePeople> {
  const villagers: Villager[] = [];
  const n = CONFIG.hub.villagerCount;
  const { capsuleHalfHeight, capsuleRadius } = CONFIG.party;
  const feetToCenter = capsuleHalfHeight + capsuleRadius;

  for (let i = 0; i < n; i++) {
    const ang = (i / Math.max(1, n)) * Math.PI * 2 + 0.4;
    const rad = 2.2 + (i % 3) * 1.1;
    const x = hubCenter.x + Math.cos(ang) * rad;
    const z = hubCenter.z + Math.sin(ang) * rad;
    const y = sampleHeight(x, z) + feetToCenter;
    const kind = KINDS[i % KINDS.length]!;
    villagers.push(
      await createVillager(physics, scene, { x, y, z }, clips, {
        kind,
        homeX: hubCenter.x,
        homeZ: hubCenter.z,
        tintHue: 0.08 + i * 0.035,
      }),
    );
  }

  const update = (dt: number): void => {
    const whiskers = {
      angleDeg: CONFIG.party.chargeWhiskerAngleDeg,
      length: Math.min(2.5, CONFIG.party.chargeWhiskerLength),
    };
    const capsule = {
      halfHeight: CONFIG.party.capsuleHalfHeight,
      radius: CONFIG.party.capsuleRadius,
    };

    for (const v of villagers) {
      const t = v.body.translation();
      const step = stepVillagerWander(v.wander, t.x, t.z, dt);
      let vx = step.vx;
      let vz = step.vz;
      if (vx * vx + vz * vz > 1e-6) {
        const steered = steerVelocityAroundObstacles(
          physics.rapier,
          physics.world,
          v,
          Layers.ALLY,
          capsule,
          whiskers,
          vx,
          vz,
        );
        vx = steered.vx;
        vz = steered.vz;
      }
      moveAlly(v, vx, vz, dt);

      const flen = Math.hypot(step.faceX, step.faceZ);
      if (flen > 1e-3) {
        const targetYaw = Math.atan2(step.faceX, step.faceZ);
        let delta = targetYaw - v.yaw;
        while (delta > Math.PI) delta -= Math.PI * 2;
        while (delta < -Math.PI) delta += Math.PI * 2;
        v.yaw += delta * Math.min(1, YAW_EASE * dt);
      }
    }
  };

  const updateAnim = (dt: number): void => {
    for (const v of villagers) {
      v.animator.update(dt, v.horizontalSpeed);
    }
  };

  const sync = (): void => {
    for (const v of villagers) v.syncMesh();
  };

  const nearestHireable = (x: number, z: number): Villager | null => {
    const r = CONFIG.hub.interactRadius;
    let best: Villager | null = null;
    let bestD: number = r;
    for (const v of villagers) {
      const p = v.body.translation();
      const d = Math.hypot(p.x - x, p.z - z);
      if (d <= bestD) {
        bestD = d;
        best = v;
      }
    }
    return best;
  };

  const take = (v: Villager): boolean => {
    const i = villagers.indexOf(v);
    if (i < 0) return false;
    villagers.splice(i, 1);
    return true;
  };

  return { villagers, update, updateAnim, sync, nearestHireable, take };
}
