// Lab village beyond the castle moat: a bridge deck over the moat, the peasants, and the wheat fields.
import { CONFIG, Layers, type HubActivityPoi } from '@peak/game-config';
import type { LabVillage } from '@peak/scenarios';
import * as THREE from 'three';
import { loadGltf, placeProp } from '../assets/loadGltf';
import { groups } from '../physics/layers';
import type { PhysicsWorld } from '../physics/world';
import type { CharacterClips } from '../units/characterAnimator';
import { createAmbientPeople } from '../villages/ambientPeople';
import { batchByGeometry } from '../world/batchByGeometry';
import { createCropField, type CropField } from '../world/cropField';
import type { CoverageMap } from '../world/coverageMap';
import type { HeightSampler } from '../world/types';
import { BRIDGE_BEARING, siteScale } from './siteShape';

/** Lab castle centre (the bridge and moat are measured from it). */
const CASTLE = { x: 3, z: -150 };
const WHEAT_URL = '/models/nature/crops_wheatStageB.glb';
const CROP_SPACING_M = 1.5;
const RAIL_HALF_W_M = 0.1;
const RAIL_HEIGHT_M = 0.9;
const RAIL_TOP_Y_M = 0.2;
const DECK_HALF_T_M = 0.1;

/** Peasant posts inside the village rectangle (x -22..24, z -66..-52). */
const VILLAGE_POIS: readonly HubActivityPoi[] = [
  { id: 'village_bench', kind: 'relax', x: -18, z: -60, faceYaw: 0, durationSec: [6, 12], exclusive: true },
  { id: 'village_anvil', kind: 'blacksmith', x: 8, z: -56, faceYaw: Math.PI, durationSec: [5, 10], exclusive: true },
  { id: 'village_hitch', kind: 'horseCare', x: 20, z: -63, faceYaw: 0.5, durationSec: [5, 9], exclusive: true },
  { id: 'village_path', kind: 'walk', x: 0, z: -62, faceYaw: 0, durationSec: [1.4, 2.8] },
];

/** Bridge deck: x centre, and z span on the +z side of the castle, scaled to the site outline at the bridge bearing. */
export function labBridgeSpan(): { x: number; z0: number; z1: number; halfW: number } {
  const s = CONFIG.castleSite;
  const k = siteScale(BRIDGE_BEARING);
  return { x: CASTLE.x, z0: CASTLE.z + s.bridgeStartM * k, z1: CASTLE.z + s.bridgeEndM * k, halfW: s.bridgeHalfWidthM };
}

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

export async function placeLabVillage(
  deps: LabVillageDeps,
  village: LabVillage,
): Promise<{
  update: (dt: number, camera?: THREE.Camera) => void;
  updateAnim: (dt: number, camera?: THREE.Camera) => void;
  sync: () => void;
  crops: CropField;
}> {
  placeBridge(deps);
  const people = await createAmbientPeople(deps.physics, deps.scene, deps.clips, village.centre, undefined, {
    pois: VILLAGE_POIS,
    count: CONFIG.castleSite.villageHouses,
  });
  const crops = await placeFields(deps, village);
  return { update: people.update, updateAnim: people.updateAnim, sync: people.sync, crops };
}

/** Stone deck over the moat with two low rails. Fixed colliders, the same filter as the castle stones. */
function placeBridge(deps: LabVillageDeps): void {
  const { x, z0, z1, halfW } = labBridgeSpan();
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
async function placeFields(deps: LabVillageDeps, village: LabVillage): Promise<CropField> {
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
