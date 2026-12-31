// Lab village beyond the castle moat: a bridge deck over the moat, the peasants, and the wheat fields.
import { CONFIG, Layers } from '@peak/game-config';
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

export async function placeLabVillage(
  deps: LabVillageDeps,
  village: LabVillage,
  bridge: LabBridge,
): Promise<{
  update: (dt: number, camera?: THREE.Camera) => void;
  updateAnim: (dt: number, camera?: THREE.Camera) => void;
  sync: () => void;
  crops: CropField;
}> {
  placeBridge(deps, bridge);
  const people = await createAmbientPeople(deps.physics, deps.scene, deps.clips, village.centre, undefined, {
    pois: village.posts,
    count: CONFIG.castleSite.villageHouses,
  });
  const crops = await placeFields(deps, village);
  return { update: people.update, updateAnim: people.updateAnim, sync: people.sync, crops };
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
