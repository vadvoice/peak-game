// Breakable strip objects. Every one is placed through the object library (`placeObject`) and then
// registered here once: its combat target, its per-frame update, and (for chairs and stools) its seat.
import * as THREE from 'three';
import { SCALE_TABLE, type ObjectId } from '@peak/game-config';
import type { Damageable } from '../combat/melee';
import type { PhysicsWorld } from '../physics/world';
import type { SeatKind, SeatSource } from '../seats/seats';
import type { CollapseWall } from './collapseWall';
import type { DebrisPool } from './debrisPool';
import { placeObject, type PlacedObject, type PlaceObjectDeps } from '../objects/placeObject';
import { LAB_SHATTER_OBJECT } from '../objects/labKinds';
import type { LabShatterPropKind } from '@peak/scenarios';
import type { HeightSampler } from './types';

/** Every live strip breakable, in placement order. */
const entries: { placed: PlacedObject; seat?: SeatKind }[] = [];
/** Collapse houses, for the DEV read-out (scripts/check-strip-houses.mjs). */
const houses: CollapseWall[] = [];
const seats: SeatSource[] = [];
// shortcut: guarded so Node-side module loads (check scripts) do not touch `window`, no upgrade needed.
if (import.meta.env.DEV && typeof window !== 'undefined') (window as unknown as { __breakableHouses?: unknown }).__breakableHouses = houses;

/** Lab structures that collapse on the strip, by library id. */
export type BreakableStructureKind = 'house' | 'home_A' | 'lumbermill' | 'watchtower' | 'citadel' | 'wall' | 'fence';

/** Palisade runs are built at native size and scaled by the lab fence scale (its shipped row). */
const FENCE_SCALE = SCALE_TABLE.assets['shipped-fence-wood-straight']!.runtimeScale!;
/** The run sits at native x -1; this origin centres it on the placement point (as the lab does). */
const FENCE_RUN_CENTRE_X = 1;

/** One registration path: the placed object joins the target, update and seat lists. */
function register(placed: PlacedObject, seat?: SeatKind): PlacedObject {
  entries.push({ placed, seat });
  if (placed.wall && placed.id === 'house') houses.push(placed.wall);
  if (seat) seats.push({ kind: seat, root: placed.root, get alive() { return placed.target?.alive ?? false; } });
  return placed;
}

function stripDeps(
  physics: PhysicsWorld,
  parent: THREE.Object3D,
  debris: DebrisPool,
  sampler?: HeightSampler,
  takeSlot?: () => boolean,
  scene?: THREE.Scene,
): PlaceObjectDeps {
  return {
    physics,
    parent,
    debris: { wood: debris, stone: debris },
    juice: {},
    sampler,
    budget: takeSlot ? { takeSlot } : undefined,
    scene,
  };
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
  const deps = stripDeps(physics, parent, debris, sampler, takeSlot);
  if (kind === 'fence') {
    // A fence run is one scaled group, so its pieces, colliders and fall keep one scale.
    const host = new THREE.Group();
    host.position.set(at.x, 0, at.z);
    host.scale.setScalar(FENCE_SCALE);
    parent.add(host);
    register(await placeObject({ ...deps, parent: host }, 'fence', { x: FENCE_RUN_CENTRE_X, z: 0, rotY: at.rotY }));
    return;
  }
  register(await placeObject(deps, kind as ObjectId, at));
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
  register(await placeObject(stripDeps(physics, parent, debris), kind, at), kind);
}

/** Combat targets of every live strip breakable (house pieces, props, trees, dummies). */
export function pushStripBreakableTargets(out: Damageable[]): void {
  for (const { placed } of entries) {
    if (placed.wall) placed.wall.pushCombatTargets(out);
    else if (placed.target && placed.target.alive) out.push(placed.target);
  }
}

/** Per-frame update of the strip breakables. */
export function updateStripBreakables(dt: number): void {
  for (const { placed } of entries) placed.update(dt);
}

/** Seats the hero can sit on in the strip (live chairs and stools). */
export function stripSeats(): readonly SeatSource[] {
  return seats;
}

/** Registers a library shatter prop placed elsewhere (verge clutter) as a strip target, updated per frame. */
export function registerStripShatter(prop: PlacedObject): void {
  register(prop);
}

/** Places one shatter prop (crate, barrel, stool, bucket, ...) and registers it as a combat target. */
export async function addShatterProp(
  physics: PhysicsWorld,
  parent: THREE.Object3D,
  debris: DebrisPool,
  kind: LabShatterPropKind,
  at: { x: number; z: number; rotY: number },
): Promise<void> {
  register(await placeObject(stripDeps(physics, parent, debris), LAB_SHATTER_OBJECT[kind], at));
}

/** Training dummies on the strip (library `dummy`, combat targets updated per frame). */
export async function addStripDummies(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  debris: DebrisPool,
  at: { x: number; z: number }[],
): Promise<void> {
  const deps = stripDeps(physics, scene, debris, undefined, undefined, scene);
  for (const p of at) register(await placeObject(deps, 'dummy', { x: p.x, z: p.z }));
}

/** A live oak that fells on hit (library `oak`), a combat target and updated per frame. */
export async function addStripOak(
  physics: PhysicsWorld,
  parent: THREE.Object3D,
  debris: DebrisPool,
  sampler: HeightSampler,
  at: { x: number; z: number; yaw: number },
): Promise<void> {
  register(await placeObject(stripDeps(physics, parent, debris, sampler), 'oak', { x: at.x, z: at.z, rotY: at.yaw }));
}
