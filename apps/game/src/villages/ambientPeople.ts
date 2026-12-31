import type * as THREE from 'three';
import { CONFIG, type HubActivityPoi } from '@peak/game-config';
import { cullFrustum, inFrustum, OFFSCREEN_STEP_SEC } from '../life/lod';
import { hubActivityBook } from '../ai/activityCycle';
import type { PhysicsWorld } from '../physics/world';
import type { CharacterClips } from '../units/characterAnimator';
import { createVillager, type VillagerKind } from '../units/villager';
import { sampleHeight } from '../world/landform';
import {
  attachVillagerBrain,
  createThreatSource,
  stepActivityNpc,
  type ActivityNpc,
  type Foe,
} from './npcActivity';

export type AmbientPeople = {
  npcs: ActivityNpc[];
  /** `camera` (optional) enables off-screen throttling; omit to run everyone every step. */
  update: (dt: number, camera?: THREE.Camera) => void;
  updateAnim: (dt: number, camera?: THREE.Camera) => void;
  sync: () => void;
  /** Loud blast: villagers within reach run from it for a few seconds. */
  noise: (x: number, z: number) => void;
};

const KINDS: readonly VillagerKind[] = ['rogue', 'rogueHooded'];

/** Owner ids 100+ so they never collide with hireable 0..n. */
const OWNER_BASE = 100;

/**
 * Ambient-only hub life NPCs on endless activity cycles (not hireable).
 * `foes` (optional) are the hostiles they run from. `pois` and `count` default to the hub's.
 */
export async function createAmbientPeople(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  clips: CharacterClips,
  hubCenter: { x: number; z: number },
  foes?: () => readonly Foe[],
  opts: { pois?: readonly HubActivityPoi[]; count?: number } = {},
): Promise<AmbientPeople> {
  const npcs: ActivityNpc[] = [];
  const book = hubActivityBook();
  const n = opts.count ?? CONFIG.hub.ambientCount;
  const { capsuleHalfHeight, capsuleRadius } = CONFIG.party;
  const feetToCenter = capsuleHalfHeight + capsuleRadius;
  const threats = createThreatSource(foes);

  // Spawn in open yard south of the well (path clearing), not on the prop ring.
  for (let i = 0; i < n; i++) {
    const ang = (i / Math.max(1, n)) * Math.PI * 1.2 - 0.4;
    const rad = 4.5 + (i % 2) * 1.2;
    const x = hubCenter.x + Math.cos(ang) * rad;
    const z = hubCenter.z - 3.5 - Math.sin(Math.abs(ang)) * 1.2;
    const y = sampleHeight(x, z) + feetToCenter;
    const kind = KINDS[i % KINDS.length]!;
    const base = await createVillager(
      physics,
      scene,
      { x, y, z },
      clips,
      {
        kind,
        homeX: hubCenter.x,
        homeZ: hubCenter.z,
        tintHue: 0.14 + i * 0.04,
        hireable: false,
      },
    );
    npcs.push(attachVillagerBrain(base, OWNER_BASE + i, hubCenter, book, opts.pois));
  }

  const update = (dt: number, camera?: THREE.Camera): void => {
    const list = threats.collect(dt);
    const frustum = cullFrustum(camera);
    for (const npc of npcs) {
      npc.simAcc += dt;
      if (frustum && npc.simAcc < OFFSCREEN_STEP_SEC) {
        const p = npc.body.translation();
        if (!inFrustum(frustum, p.x, p.y, p.z)) continue;
      }
      stepActivityNpc(physics, npc, npc.simAcc, list);
      npc.simAcc = 0;
    }
  };

  const updateAnim = (dt: number, camera?: THREE.Camera): void => {
    const frustum = cullFrustum(camera);
    for (const npc of npcs) {
      npc.animAcc += dt;
      if (frustum && npc.animAcc < OFFSCREEN_STEP_SEC) {
        const p = npc.body.translation();
        if (!inFrustum(frustum, p.x, p.y, p.z)) continue;
      }
      npc.animator.update(npc.animAcc, npc.horizontalSpeed);
      npc.animAcc = 0;
    }
  };

  const sync = (): void => {
    for (const npc of npcs) npc.syncMesh();
  };

  return { npcs, update, updateAnim, sync, noise: threats.noise };
}
