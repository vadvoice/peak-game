import * as THREE from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { LabDecor, LabDecorKind, LabScenery, LabTown } from '@peak/scenarios';
import { CONFIG, Layers } from '@peak/game-config';
import { loadGltf } from '../assets/loadGltf';
import { tintPropClone } from '../assets/propTint';
import { placeDecor } from '../lab/placeDecor';
import { placeLabTown } from '../lab/placeLabTown';
import { placeScenery } from '../lab/scenery';
import { cloneCannonRoot, loadCannonAssets, loadCannonTextures, type CannonAssets } from '../lab/destruction/cannonModel';
import { placeOnGround, solidify } from '../world/seatSolid';
import type { PlaceObjectDeps } from '../objects/placeObject';
import type { KitAt, KitDeps } from './types';

/** Library deps from a kit's: the kit's debris serves any break. */
function kitObjectDeps(deps: KitDeps, parent: THREE.Object3D): PlaceObjectDeps {
  return { physics: deps.physics, parent, debris: { wood: deps.debris, stone: deps.debris }, sampler: deps.sampler };
}

/** Same model URLs the castle uses, so every environment shows the same pieces. */
const WALL_URL = '/models/destruction/wall/Wall_UnevenBrick_Straight.gltf';
const TOWER_URL = '/models/props/castle_tower/castle_tower_stack.glb';
const GATE_URL = '/models/environment/fence_wood_straight_gate.gltf';
const TARGET_URL = '/models/props/target.gltf';
const FLAG_URL = { flagRed: '/models/environment/flag_red.gltf', flagBlue: '/models/environment/flag_blue.gltf' } as const;

/** Template scenes by URL, loaded once per module. */
const templates = new Map<string, Promise<THREE.Object3D>>();
function template(url: string): Promise<THREE.Object3D> {
  let p = templates.get(url);
  if (!p) {
    p = loadGltf(url).then((g: GLTF) => g.scene);
    templates.set(url, p);
  }
  return p;
}

/** Cannon assets (model, chunks, texture set) loaded once. */
let cannonPending: Promise<CannonAssets> | null = null;
function cannonAssets(): Promise<CannonAssets> {
  if (!cannonPending) {
    cannonPending = (async () => {
      await loadCannonTextures();
      return loadCannonAssets();
    })();
  }
  return cannonPending;
}

/** Per-piece tint index, so repeated pieces vary the way the castle's do. */
let tintSlot = 0;

/** Wall segment: the piece's native length at `heightM`, stretched to `lengthM`, conform-solid on the ground. */
export async function placeWallSegment(deps: KitDeps, at: KitAt, lengthM: number, heightM: number): Promise<void> {
  const src = await template(WALL_URL);
  const probe = src.clone(true);
  placeOnGround(probe, new THREE.Group(), { x: 0, z: 0, rotY: 0, targetHeight: heightM });
  const box = new THREE.Box3().setFromObject(probe);
  const nativeLen = box.max.x - box.min.x;
  const mesh = src.clone(true);
  tintPropClone(mesh, tintSlot++);
  placeOnGround(mesh, deps.parent, { x: at.x, z: at.z, rotY: at.rotY, targetHeight: heightM });
  mesh.scale.x *= lengthM / nativeLen;
  solidify(deps.physics, mesh, deps.sampler, Layers.GROUND, { mode: 'conform' });
}

/** Tower stack scaled to `heightM`, a static prop with building-shaped collider. */
export async function placeTowerStack(deps: KitDeps, at: KitAt, heightM: number): Promise<void> {
  const mesh = (await template(TOWER_URL)).clone(true);
  tintPropClone(mesh, tintSlot++);
  placeOnGround(mesh, deps.parent, { x: at.x, z: at.z, rotY: at.rotY, targetHeight: heightM });
  solidify(deps.physics, mesh, deps.sampler, Layers.PROP, { colliderBounds: 'building' });
}

/** Team flag fitted to the banner height, its base at `topY` (the tower top). */
export async function placeFlag(deps: KitDeps, kind: 'flagRed' | 'flagBlue', at: KitAt, topY: number): Promise<void> {
  const mesh = (await template(FLAG_URL[kind])).clone(true);
  tintPropClone(mesh, tintSlot++);
  placeOnGround(mesh, deps.parent, { x: at.x, z: at.z, rotY: at.rotY, targetHeight: CONFIG.world.bannerHeight });
  mesh.position.y = topY;
}

/** Open wood gate at fence height: the door parts are hidden so it stands open. */
export async function placeGate(deps: KitDeps, at: KitAt, heightM: number): Promise<void> {
  const gate = (await template(GATE_URL)).clone(true);
  gate.traverse((obj) => {
    if (/door/i.test(obj.name)) obj.visible = false;
  });
  placeOnGround(gate, deps.parent, { x: at.x, z: at.z, rotY: at.rotY, targetHeight: heightM });
}

/** Archery target on a solid stand, at `heightM`. */
export async function placeTarget(deps: KitDeps, at: KitAt, heightM: number): Promise<void> {
  const target = (await template(TARGET_URL)).clone(true);
  placeOnGround(target, deps.parent, { x: at.x, z: at.z, rotY: at.rotY, targetHeight: heightM });
  solidify(deps.physics, target, deps.sampler, Layers.PROP);
}

/** Greybox cannon, parked and not fired, at `heightM`. Assets load once. */
export async function placeCannon(deps: KitDeps, at: KitAt, heightM: number): Promise<void> {
  const cannon = cloneCannonRoot(await cannonAssets());
  placeOnGround(cannon, deps.parent, { x: at.x, z: at.z, rotY: at.rotY, targetHeight: heightM });
}

/** Shipped decor (solid props and walk-through animals) into the kit's parent. */
export async function placeDecorKit(
  deps: KitDeps,
  list: { kind: LabDecorKind; x: number; z: number; rotY?: number }[],
): Promise<void> {
  const decor: LabDecor[] = list.map((d) => ({ kind: d.kind, x: d.x, z: d.z, rotY: d.rotY }));
  // Castle decor stays walk-through and solid as before: the kit passes breakable false.
  await placeDecor(kitObjectDeps(deps, deps.parent), decor, { breakable: false });
}

/** Campfires and rocks (no colliders) into the kit's parent. */
export async function placeSceneryKit(
  deps: KitDeps,
  list: { kind: 'campfire' | 'rock'; x: number; z: number; rotY?: number }[],
): Promise<void> {
  const scenery: LabScenery[] = list.map((s) => ({ kind: s.kind, x: s.x, z: s.z, rotY: s.rotY }));
  await placeScenery(kitObjectDeps(deps, deps.parent), scenery);
}

/** Lab library town (buildings and cover props) on the shared physics and height source. */
export async function placeLibraryKit(deps: KitDeps, town: LabTown): Promise<void> {
  await placeLabTown(kitObjectDeps(deps, deps.scene), town, { breakable: false });
}
