import type * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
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
  update: (dt: number) => void;
  updateAnim: (dt: number) => void;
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
    villagers.push(base);
  }

  const update = (dt: number): void => {
    for (const v of villagers) stepActivityNpc(physics, v, book, dt);
  };

  const updateAnim = (dt: number): void => {
    for (const v of villagers) {
      v.animator.update(dt, v.horizontalSpeed);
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
