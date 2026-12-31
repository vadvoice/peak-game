// Lab village beyond the castle moat: a bridge deck over the moat, the villagers on their lanes, and the wheat fields.
import { BRAIN_NPC, CONFIG, Layers, type HubActivityPoi } from '@peak/game-config';
import type { CastleSitePlan } from '@peak/scenarios';
import type { PanicAct } from '@peak/sim';
import * as THREE from 'three';
import { loadGltf, placeProp } from '../assets/loadGltf';
import { groups } from '../physics/layers';
import type { PhysicsWorld } from '../physics/world';
import type { CharacterClips } from '../units/characterAnimator';
import { createAmbientPeople, type VillagerProbe } from '../villages/ambientPeople';
import type { ActivityNpc } from '../villages/npcActivity';
import { villageLanes, type FenceSeg } from './villageLanes';
import { batchByGeometry } from '../world/batchByGeometry';
import { createCropField, type CropField } from '../world/cropField';
import type { CoverageMap } from '../world/coverageMap';
import type { HeightSampler } from '../world/types';

const WHEAT_URL = '/models/nature/crops_wheatStageB.glb';
const CROP_SPACING_M = 1.5;
const RAIL_HALF_W_M = 0.1;
const RAIL_HEIGHT_M = 0.9;
const RAIL_TOP_Y_M = 0.2;
const DECK_HALF_T_M = 0.1;

/** Grid points at CROP_SPACING_M over one field rectangle (both edges included). */
export function fieldGridPoints(f: { x0: number; z0: number; x1: number; z1: number }): { x: number; z: number }[] {
  const out: { x: number; z: number }[] = [];
  const nx = Math.floor((f.x1 - f.x0) / CROP_SPACING_M) + 1;
  const nz = Math.floor((f.z1 - f.z0) / CROP_SPACING_M) + 1;
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < nz; j++) out.push({ x: f.x0 + i * CROP_SPACING_M, z: f.z0 + j * CROP_SPACING_M });
  }
  return out;
}

export type LabVillageDeps = {
  physics: PhysicsWorld;
  scene: THREE.Scene;
  clips: CharacterClips;
  sampler: HeightSampler;
  map: CoverageMap;
};

export type LabBridge = { x: number; z0: number; z1: number; halfW: number };
type Village = CastleSitePlan['village'];

export type LabVillageOpts = {
  /** A villager panicked: the shout and the yelp are the caller's (HUD text, audio). */
  onScare?: (act: PanicAct, owner: number, at: { x: number; z: number }) => void;
  /** Lab fences (besides the palisade ring) the villagers keep off. */
  fences?: readonly FenceSeg[];
};

/** Body height (m) above the ground at which the lanes ask the physics world what is solid. */
const BODY_PROBE_Y_M = 0.8;
/** Room (m) the lanes keep from a physical solid: about a villager's body radius. */
const BODY_CLEAR_M = 0.9;

/** Longest the lanes wait (sim s) for the lab's breakable walls to get their colliders, then build anyway. */
// shortcut: wall colliders appear a few seconds after boot (not yet traced), so a fixed cap; upgrade to an event when placeObject signals ready.
const LANE_WAIT_MAX_SEC = 8;

/** The physics world at body height: is there a solid (sensors excluded) at (x, z)? */
function physicalSolid(deps: LabVillageDeps): (x: number, z: number) => boolean {
  const { physics, sampler } = deps;
  return (x, z) => {
    let hit = false;
    physics.world.intersectionsWithPoint(
      { x, y: sampler.sampleHeight(x, z) + BODY_PROBE_Y_M, z },
      () => {
        hit = true;
        return false;
      },
      physics.rapier.QueryFilterFlags.EXCLUDE_SENSORS,
    );
    return hit;
  };
}

/**
 * The physics world as a blocked test: a point is blocked when a solid sits at body height at it or within
 * BODY_CLEAR_M of it. The lanes then follow the real colliders, not the authored data alone.
 */
function physicalBlocked(deps: LabVillageDeps): (x: number, z: number) => boolean {
  const hitAt = physicalSolid(deps);
  const m = BODY_CLEAR_M;
  const ring: [number, number][] = [[0, 0], [m, 0], [-m, 0], [0, m], [0, -m]];
  return (x, z) => ring.some(([dx, dz]) => hitAt(x + dx, z + dz));
}

/** Spawns the village's villagers on their job loops, over the village lanes. Throws on an unknown job. */
function villagerSpots(village: Village): { x: number; z: number; schedule: readonly string[] }[] {
  return village.villagers.map((vil, i) => {
    const home = village.posts.find((p) => p.id === vil.homeId);
    const schedule = (BRAIN_NPC.villager.professions as Record<string, readonly string[] | undefined>)[vil.job];
    if (!home || !schedule) throw new Error(`castle village: villager ${vil.job} needs home ${vil.homeId} and a profession`);
    // Two villagers share a home: start them a stride apart.
    return { x: home.x + (i % 2) * 1.0, z: home.z, schedule };
  });
}

export async function placeLabVillage(
  deps: LabVillageDeps,
  site: CastleSitePlan,
  opts: LabVillageOpts = {},
): Promise<{
  update: (dt: number, camera?: THREE.Camera) => void;
  updateAnim: (dt: number, camera?: THREE.Camera) => void;
  sync: () => void;
  /** A loud blast within reach sends the villagers running. */
  noise: (x: number, z: number) => void;
  /** DEV probe of the villagers (see VillagerProbe). */
  villagers: () => VillagerProbe[];
  crops: CropField;
  /** Hire pool: the castle villagers the hero can hire (see createAmbientPeople). */
  nearestHireable: (x: number, z: number) => ActivityNpc | null;
  take: (v: ActivityNpc) => boolean;
  restore: (v: ActivityNpc) => void;
}> {
  const village = site.village;
  placeBridge(deps, site.bridge);
  const fenceRuns = [...site.palisade.runs, ...(opts.fences ?? [])];
  // The lanes read the physics world, and the lab's breakable walls only get their colliders a few seconds in.
  // So the villagers wait until the fences and houses are solid, or LANE_WAIT_MAX_SEC has passed.
  const solidAt = physicalSolid(deps);
  const solidsReady = () => fenceRuns.every((f) => solidAt(f.x, f.z)) && village.houses.every((h) => solidAt(h.x, h.z));
  const people = await createAmbientPeople(deps.physics, deps.scene, deps.clips, village.centre, undefined, {
    pois: village.posts as readonly HubActivityPoi[],
    villagers: villagerSpots(village),
    lanesPending: true,
    bounds: village.rect,
    onScare: opts.onScare,
    hireable: true,
  });
  const crops = await placeFields(deps, village);
  let lanesBuilt = false;
  let waitedSec = 0;
  const update = (dt: number, camera?: THREE.Camera): void => {
    if (!lanesBuilt) {
      waitedSec += dt;
      if (solidsReady() || waitedSec >= LANE_WAIT_MAX_SEC) {
        people.setLanes(
          villageLanes(village, site.trees, site.centre, fenceRuns, physicalBlocked(deps)),
        );
        lanesBuilt = true;
      }
    }
    people.update(dt, camera);
  };
  return {
    update,
    updateAnim: people.updateAnim,
    sync: people.sync,
    noise: people.noise,
    villagers: people.probe,
    crops,
    nearestHireable: people.nearestHireable,
    take: people.take,
    restore: people.restore,
  };
}

/** Stone deck over the moat with two low rails. Fixed colliders, the same filter as the castle stones. */
function placeBridge(deps: LabVillageDeps, bridge: LabBridge): void {
  const { x, z0, z1, halfW } = bridge;
  const cz = (z0 + z1) / 2;
  const hz = (z1 - z0) / 2;
  const deckY = DECK_HALF_T_M;
  const railY = RAIL_TOP_Y_M + RAIL_HEIGHT_M / 2;
  addBox(deps, 'lab-village-bridge-deck', x, deckY, cz, halfW, DECK_HALF_T_M, hz);
  for (const side of [-1, 1]) {
    addBox(deps, `lab-village-bridge-rail-${side < 0 ? 'w' : 'e'}`, x + side * halfW, railY, cz, RAIL_HALF_W_M, RAIL_HEIGHT_M / 2, hz);
  }
}

function addBox(deps: LabVillageDeps, name: string, cx: number, cy: number, cz: number, hx: number, hy: number, hz: number): void {
  const { rapier: RAPIER, world } = deps.physics;
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(hx, hy, hz)
      .setTranslation(cx, cy, cz)
      .setFriction(1)
      .setCollisionGroups(groups(Layers.GROUND, Layers.PLAYER | Layers.DUMMY | Layers.PROP | Layers.ALLY | Layers.DEBRIS)),
    body,
  );
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(hx * 2, hy * 2, hz * 2),
    new THREE.MeshStandardMaterial({ color: 0x7a6e5e, roughness: 0.95, metalness: 0.02 }),
  );
  mesh.position.set(cx, cy, cz);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.name = name;
  deps.scene.add(mesh);
}

/** Wheat on a 1.5 m grid over each field, batched per geometry, then attached to a crop field. */
async function placeFields(deps: LabVillageDeps, village: Village): Promise<CropField> {
  const crops = createCropField();
  const root = new THREE.Group();
  root.name = 'labVillageFields';
  const gltf = await loadGltf(WHEAT_URL);
  gltf.scene.traverse((o) => {
    if (o instanceof THREE.Mesh) o.userData.crop = true;
  });
  for (const f of village.fields) {
    for (const p of fieldGridPoints(f)) {
      const inst = gltf.scene.clone(true);
      placeProp(inst, { targetHeight: CONFIG.missionFeatures.heightsM.crop, feetY: deps.sampler.sampleHeight(p.x, p.z) });
      const holder = new THREE.Group();
      holder.position.set(p.x, 0, p.z);
      holder.add(inst);
      root.add(holder);
    }
  }
  batchByGeometry(root);
  for (const o of root.children) if (o instanceof THREE.InstancedMesh && o.userData.crop) crops.attach(o);
  deps.scene.add(root);
  return crops;
}
