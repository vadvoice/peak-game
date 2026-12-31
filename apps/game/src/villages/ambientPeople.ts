import type * as THREE from 'three';
import { CONFIG, type HubActivityPoi } from '@peak/game-config';
import type { LaneBox, LaneGraph, PanicAct } from '@peak/sim';
import { cullFrustum, inFrustum, OFFSCREEN_STEP_SEC } from '../life/lod';
import { hubActivityBook } from '../ai/activityCycle';
import type { PhysicsWorld } from '../physics/world';
import type { CharacterClips } from '../units/characterAnimator';
import { createVillager, type VillagerKind } from '../units/villager';
import { carryFor } from './carryRules';
import { loadCarryTemplates, setCarried } from './carry';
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
  /** DEV probe: each villager's brain state, act, scares, panic act, hand item and position. */
  probe: () => VillagerProbe[];
};

/** One villager as the DEV probe reports it (check-castle-village.mjs reads these). */
export type VillagerProbe = {
  owner: number;
  state: string;
  act: string;
  scares: number;
  panicAct: PanicAct;
  carried: string | null;
  stuckSec: number;
  /** The brain's walk intent (m/s) and its goal, the timer and whether it holds a seat. */
  intent: [number, number];
  goal: [number, number];
  /** The next lane waypoint, or null when walking straight. */
  aim: [number, number] | null;
  timer: number;
  seat: string | null;
  x: number;
  z: number;
};

/** One villager's start: its spot, and the job loop it runs (a list of post kinds). */
export type VillagerSpot = { x: number; z: number; schedule: readonly string[] };

export type AmbientOpts = {
  pois?: readonly HubActivityPoi[];
  count?: number;
  /** Villagers with their own spots and schedules; replaces the default spawn ring and `count`. */
  villagers?: readonly VillagerSpot[];
  /** Lane graph and panic box for the villagers (castle village). Absent: straight walks (the hub). */
  lanes?: LaneGraph;
  bounds?: LaneBox;
  /** Called once per scare, with the act the villager picked and its position. */
  onScare?: (act: PanicAct, owner: number, at: { x: number; z: number }) => void;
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
  opts: AmbientOpts = {},
): Promise<AmbientPeople> {
  const npcs: ActivityNpc[] = [];
  const book = hubActivityBook();
  const { capsuleHalfHeight, capsuleRadius } = CONFIG.party;
  const feetToCenter = capsuleHalfHeight + capsuleRadius;
  const threats = createThreatSource(foes);
  const route = { lanes: opts.lanes, bounds: opts.bounds };
  // Goods in hand only for the castle village's job villagers; the hub's activities carry nothing.
  const carry = opts.villagers ? await loadCarryTemplates() : null;

  const spots: { x: number; z: number; schedule?: readonly string[] }[] = [];
  if (opts.villagers) {
    spots.push(...opts.villagers);
  } else {
    // Spawn in open yard south of the well (path clearing), not on the prop ring.
    const n = opts.count ?? CONFIG.hub.ambientCount;
    for (let i = 0; i < n; i++) {
      const ang = (i / Math.max(1, n)) * Math.PI * 1.2 - 0.4;
      const rad = 4.5 + (i % 2) * 1.2;
      spots.push({
        x: hubCenter.x + Math.cos(ang) * rad,
        z: hubCenter.z - 3.5 - Math.sin(Math.abs(ang)) * 1.2,
      });
    }
  }

  for (let i = 0; i < spots.length; i++) {
    const spot = spots[i]!;
    const { x, z } = spot;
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
    const owner = OWNER_BASE + i;
    npcs.push(
      attachVillagerBrain(
        base,
        owner,
        opts.villagers ? { x, z } : hubCenter,
        book,
        opts.pois,
        { ...route, schedule: spot.schedule },
      ),
    );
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
      if (npc.ctx.scares !== npc.scareSeen) {
        npc.scareSeen = npc.ctx.scares;
        const p = npc.body.translation();
        opts.onScare?.(npc.ctx.panicAct, npc.activityOwner, { x: p.x, z: p.z });
      }
      if (carry) {
        const want = carryFor(npc.brain.state, npc.ctx.cycle.actKind);
        if (want !== undefined) setCarried(npc, want, carry);
      }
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

  const probe = (): VillagerProbe[] =>
    npcs.map((n) => {
      const p = n.body.translation();
      return {
        owner: n.activityOwner,
        state: n.brain.state,
        act: n.ctx.cycle.actKind,
        scares: n.ctx.scares,
        panicAct: n.ctx.panicAct,
        carried: n.carried,
        stuckSec: n.ctx.cycle.watch.stuckSec,
        intent: [n.ctx.vx, n.ctx.vz],
        goal: [n.ctx.cycle.goalX, n.ctx.cycle.goalZ],
        aim: n.ctx.cycle.path[0] ? [n.ctx.cycle.path[0].x, n.ctx.cycle.path[0].z] : null,
        timer: n.ctx.cycle.timer,
        seat: n.ctx.cycle.activityId,
        x: p.x,
        z: p.z,
      };
    });

  return { npcs, update, updateAnim, sync, noise: threats.noise, probe };
}
