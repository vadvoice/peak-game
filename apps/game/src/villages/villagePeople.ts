import type * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import { cullFrustum, inFrustum, OFFSCREEN_STEP_SEC } from '../life/lod';
import {
  createActivityCycleState,
  hubActivityBook,
  releaseActivitySeat,
} from '../ai/activityCycle';
import type { PhysicsWorld } from '../physics/world';
import type { CharacterClips } from '../units/characterAnimator';
import {
  createVillager,
  type Villager,
  type VillagerKind,
} from '../units/villager';
import { sampleHeight } from '../world/landform';
import {
  stepActivityNpc,
  type ActivityNpc,
} from './npcActivity';

export type VillagePeople = {
  villagers: ActivityNpc[];
  /** `camera` (optional) enables off-screen throttling; omit to run everyone every step. */
  update: (dt: number, camera?: THREE.Camera) => void;
  updateAnim: (dt: number, camera?: THREE.Camera) => void;
  sync: () => void;
  nearestHireable: (x: number, z: number) => ActivityNpc | null;
  /** Remove from pool (caller promotes / owns the body). */
  take: (v: Villager) => boolean;
  /** Re-queue after a failed hire (party full) and resume activities. */
  restore: (v: Villager) => void;
};

const KINDS: readonly VillagerKind[] = ['rogue', 'rogueHooded'];

/**
 * Hireable hub NPCs on the same activity cycles as ambient life.
 * Nearest hire cue is the world-space E prompt (see interactWorldPrompt).
 */
export async function createVillagePeople(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  clips: CharacterClips,
  hubCenter: { x: number; z: number },
): Promise<VillagePeople> {
  const villagers: ActivityNpc[] = [];
  const book = hubActivityBook();
  const n = CONFIG.hub.villagerCount;
  const { capsuleHalfHeight, capsuleRadius } = CONFIG.party;
  const feetToCenter = capsuleHalfHeight + capsuleRadius;

  // Spawn along the south path clearing — avoids houses / market / farm colliders.
  for (let i = 0; i < n; i++) {
    const x = hubCenter.x + (i - (n - 1) / 2) * 1.35;
    const z = hubCenter.z - 5.2 - (i % 2) * 0.9;
    const y = sampleHeight(x, z) + feetToCenter;
    const kind = KINDS[i % KINDS.length]!;
    const base = (await createVillager(
      physics,
      scene,
      { x, y, z },
      clips,
      {
        kind,
        homeX: hubCenter.x,
        homeZ: hubCenter.z,
        tintHue: 0.08 + i * 0.035,
        hireable: true,
      },
    )) as ActivityNpc;
    base.activityOwner = i;
    base.activity = createActivityCycleState(i, hubCenter.x, hubCenter.z);
    base.activityAnim = null;
    base.simAcc = 0;
    base.animAcc = 0;
    villagers.push(base);
  }

  const update = (dt: number, camera?: THREE.Camera): void => {
    const frustum = cullFrustum(camera);
    for (const v of villagers) {
      v.simAcc += dt;
      if (frustum && v.simAcc < OFFSCREEN_STEP_SEC) {
        const p = v.body.translation();
        if (!inFrustum(frustum, p.x, p.y, p.z)) continue;
      }
      stepActivityNpc(physics, v, book, v.simAcc);
      v.simAcc = 0;
    }
  };

  const updateAnim = (dt: number, camera?: THREE.Camera): void => {
    const frustum = cullFrustum(camera);
    for (const v of villagers) {
      v.animAcc += dt;
      if (frustum && v.animAcc < OFFSCREEN_STEP_SEC) {
        const p = v.body.translation();
        if (!inFrustum(frustum, p.x, p.y, p.z)) continue;
      }
      v.animator.update(v.animAcc, v.horizontalSpeed);
      v.animAcc = 0;
    }
  };

  const sync = (): void => {
    for (const v of villagers) v.syncMesh();
  };

  const nearestHireable = (x: number, z: number): ActivityNpc | null => {
    const r = CONFIG.hub.interactRadius;
    let best: ActivityNpc | null = null;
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
    const i = villagers.indexOf(v as ActivityNpc);
    if (i < 0) return false;
    const npc = villagers[i]!;
    releaseActivitySeat(npc.activity, npc.activityOwner, book);
    npc.animator.setActivity(null);
    villagers.splice(i, 1);
    return true;
  };

  const restore = (v: Villager): void => {
    const npc = v as ActivityNpc;
    if (villagers.includes(npc)) return;
    if (npc.activityOwner === undefined) {
      npc.activityOwner = villagers.length;
    }
    npc.activity = createActivityCycleState(
      npc.activityOwner,
      hubCenter.x,
      hubCenter.z,
    );
    npc.activityAnim = null;
    villagers.push(npc);
  };

  return {
    villagers,
    update,
    updateAnim,
    sync,
    nearestHireable,
    take,
    restore,
  };
}
