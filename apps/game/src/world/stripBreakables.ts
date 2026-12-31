// Breakable strip objects: houses (collapse, the lab's house), chairs and stools (shatter, the lab's props),
// shatter props, and live oaks (fell). Shatter, fell and seat pieces are placed through the object library.
import * as THREE from 'three';
import { SCALE_TABLE } from '@peak/game-config';
import { createDummiesAt, updateDummies, type Dummy } from './dummies';
import type { LabShatterPropKind } from '@peak/scenarios';
import type { Damageable } from '../combat/melee';
import type { PhysicsWorld } from '../physics/world';
import type { SeatKind, SeatSource } from '../lab/seats';
import { createCollapseWall, loadSupportGraph, type CollapseWall } from './collapseWall';
import type { DebrisPool } from './debrisPool';
import { placeObject, type PlacedObject, type PlaceObjectDeps } from '../objects/placeObject';
import { LAB_SHATTER_OBJECT } from '../objects/labKinds';
import type { HeightSampler } from './types';

const houses: CollapseWall[] = [];
/** Shatter props (and seats): library objects with a target. */
const shatters: PlacedObject[] = [];
const seats: SeatSource[] = [];
// DEV read-out for scripts/check-strip-houses.mjs.
// shortcut: guarded so Node-side module loads (check scripts) do not touch `window`, no upgrade needed.
if (import.meta.env.DEV && typeof window !== "undefined") (window as unknown as { __breakableHouses?: unknown }).__breakableHouses = houses;

/** Lab structures that collapse on the strip, by support graph (`public/data/destruction`). */
export type BreakableStructureKind = 'house' | 'home_A' | 'lumbermill' | 'watchtower' | 'castle' | 'wall' | 'fence';

/** Palisade runs are built at native size and scaled by the lab fence scale (its shipped row). */
const FENCE_SCALE = SCALE_TABLE.assets['shipped-fence-wood-straight']!.runtimeScale!;
/** The run sits at native x -1; this origin centres it on the placement point (as the lab does). */
const FENCE_RUN_CENTRE_X = 1;

const dummyList: Dummy[] = [];
const trees: PlacedObject[] = [];

function stripDeps(physics: PhysicsWorld, parent: THREE.Object3D, debris: DebrisPool, sampler?: HeightSampler): PlaceObjectDeps {
  return { physics, parent, debris: { wood: debris, stone: debris }, juice: {}, sampler };
}

/** Places one breakable lab structure at a strip point, its base on the heightfield. */
export async function addBreakableStructure(
  kind: BreakableStructureKind,
  physics: PhysicsWorld,
  parent: THREE.Object3D,
  debris: DebrisPool,
  takeSlot: () => boolean,
  sampler: HeightSampler,
  at: { x: number; z: number; rotY: number },
): Promise<void> {
  // A fence run is one scaled group, so its pieces, colliders and fall keep one scale.
  const fence = kind === 'fence';
  let host: THREE.Object3D = parent;
  if (fence) {
    host = new THREE.Group();
    host.position.set(at.x, 0, at.z);
    host.scale.setScalar(FENCE_SCALE);
    parent.add(host);
  }
  const wall = await createCollapseWall({
    physics,
    parent: host,
    graph: await loadSupportGraph(kind),
    debris,
    origin: fence
      ? { x: FENCE_RUN_CENTRE_X, y: 0, z: 0 }
      : { x: at.x, y: sampler.sampleHeight(at.x, at.z), z: at.z },
    rotY: at.rotY,
    takeSlot,
  });
  houses.push(wall);
}

/** Places one breakable house at a strip point, its base on the heightfield. */
export function addBreakableHouse(
  physics: PhysicsWorld,
  parent: THREE.Object3D,
  debris: DebrisPool,
  takeSlot: () => boolean,
  sampler: HeightSampler,
  at: { x: number; z: number; rotY: number },
): Promise<void> {
  return addBreakableStructure('house', physics, parent, debris, takeSlot, sampler, at);
}

/** Places one chair or stool (the library's shatter prop), and registers it as a seat. */
export async function addSeatProp(
  physics: PhysicsWorld,
  parent: THREE.Object3D,
  debris: DebrisPool,
  kind: SeatKind,
  at: { x: number; z: number; rotY: number },
): Promise<void> {
  const prop = await placeObject(stripDeps(physics, parent, debris), kind, at);
  shatters.push(prop);
  seats.push({ kind, root: prop.root, get alive() { return prop.target?.alive ?? false; } });
}

/** Combat targets of every live strip breakable (houses' pieces, chairs and stools). */
export function pushStripBreakableTargets(out: Damageable[]): void {
  for (const house of houses) house.pushCombatTargets(out);
  for (const d of dummyList) out.push(d);
  for (const t of trees) if (t.target) out.push(t.target);
  for (const prop of shatters) if (prop.target?.alive) out.push(prop.target);
}

/** Per-frame update of the strip breakables. */
export function updateStripBreakables(dt: number): void {
  for (const house of houses) house.update(dt);
  for (const prop of shatters) prop.update(dt);
  updateDummies(dummyList, dt);
  for (const t of trees) t.update(dt);
}

/** Seats the hero can sit on in the strip (live chairs and stools). */
export function stripSeats(): readonly SeatSource[] {
  return seats;
}

/** Registers a library shatter prop placed elsewhere (verge clutter) as a strip target, updated per frame. */
export function registerStripShatter(prop: PlacedObject): void {
  shatters.push(prop);
}

/** Places one shatter prop (crate, barrel, stool, bucket, ...) and registers it as a combat target. */
export async function addShatterProp(
  physics: PhysicsWorld,
  parent: THREE.Object3D,
  debris: DebrisPool,
  kind: LabShatterPropKind,
  at: { x: number; z: number; rotY: number },
): Promise<void> {
  shatters.push(await placeObject(stripDeps(physics, parent, debris), LAB_SHATTER_OBJECT[kind], at));
}

/** Training dummies on the strip (combat targets, updated per frame like the breakables). */
export function addStripDummies(physics: PhysicsWorld, scene: THREE.Scene, at: { x: number; z: number }[]): void {
  dummyList.push(...createDummiesAt(physics, scene, at.map((p) => ({ x: p.x, y: 1, z: p.z }))));
}

/** A live oak that fells on hit (library `oak`), a combat target and updated per frame. */
export async function addStripOak(
  physics: PhysicsWorld,
  parent: THREE.Object3D,
  debris: DebrisPool,
  sampler: HeightSampler,
  at: { x: number; z: number; yaw: number },
): Promise<void> {
  trees.push(await placeObject(stripDeps(physics, parent, debris, sampler), 'oak', { x: at.x, z: at.z, rotY: at.yaw }));
}
