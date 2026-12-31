import type RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { CONFIG, type LayerId } from '@peak/game-config';
import { enableShadows, placeProp } from '../assets/loadGltf';
import type { PhysicsWorld } from '../physics/world';
import {
  SOLID_CLEARANCE_M,
  SOLID_LONG_M,
  clampRailHalfThickness,
  collectBodySpaceMeshBoxes,
  embedLift,
  fillBodySpaceBounds,
  railCapBox,
  supportContact,
  uprightLift,
  worldVisibleBounds,
  type SolidMeshFilter,
} from './seatBounds';
import {
  addBodyCapsule,
  addBodyCuboid,
  addBodyHull,
  addBodyTrimesh,
  createFixedBody,
  type TrackedCollider,
} from './staticColliders';
import type { HeightSampler } from './types';

export type SeatMode = 'upright' | 'conform' | 'embed';

/**
 * `visible` = full mesh AABB;
 * `trunk` = support-band capsule (trees);
 * `footprint` = thin ground slab (stalls / farm plots / crops);
 * `building` = per-mesh cuboids for KayKit Stone/White/Metal (izba walls);
 * `workshop` = per-mesh cuboids excluding Beige apron (mill/market + cargo);
 * `rail` = thin fence wall + flat top cap (jump-landable);
 * `shell` = hollow wagon: floor slab + four wall plates;
 * `deck` = thin slab across the top of the mesh (walkable bridge; space beneath stays open).
 */
export type ColliderBounds =
  | 'visible'
  | 'trunk'
  | 'footprint'
  | 'building'
  | 'workshop'
  | 'rail'
  | 'shell'
  | 'deck'
  | 'doorway';

/**
 * Triangles of a doorway piece in the body frame, merged over its meshes. Exact geometry, so the
 * passage between the jambs stays open (a box per run would close it).
 */
export function doorwayTriangles(root: THREE.Object3D): { vertices: Float32Array; indices: Uint32Array } {
  root.updateWorldMatrix(true, true);
  root.getWorldPosition(_worldPos);
  root.getWorldQuaternion(_worldQuat);
  const inv = new THREE.Matrix4().compose(_worldPos, _worldQuat, new THREE.Vector3(1, 1, 1)).invert();
  const verts: number[] = [];
  const idx: number[] = [];
  const v = new THREE.Vector3();
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const pos = obj.geometry.getAttribute('position');
    const base = verts.length / 3;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(obj.matrixWorld).applyMatrix4(inv);
      verts.push(v.x, v.y, v.z);
    }
    const index = obj.geometry.getIndex();
    const count = index ? index.count : pos.count;
    for (let i = 0; i < count; i++) idx.push(base + (index ? index.getX(i) : i));
  });
  return { vertices: new Float32Array(verts), indices: new Uint32Array(idx) };
}

/** Footprint slab half-height (m) — walk-under / near geometry stays freer. */
const FOOTPRINT_HALF_Y = 0.22;
/** Deck slab thickness (m), measured down from the mesh top. */
const DECK_THICKNESS_M = 0.24;

export type SeatedColliderOptions = {
  /** Scales box half-extents (destructible pad). */
  pad?: number;
  colliderBounds?: ColliderBounds;
};

export type PlaceSolidOptions = {
  x: number;
  z: number;
  rotY?: number;
  targetHeight: number;
  sampler: HeightSampler;
  membership: LayerId;
  mode?: SeatMode;
  pad?: number;
  colliderBounds?: ColliderBounds;
};

const TRUNK_HALF_MIN = 0.7;
const TRUNK_HALF_MAX = 1.35;

const _box = new THREE.Box3();
const _door = new THREE.Box3();
const _worldPos = new THREE.Vector3();
const _worldQuat = new THREE.Quaternion();
const _size = new THREE.Vector3();
const _center = new THREE.Vector3();
const _pivot = new THREE.Vector3();
const _axis = new THREE.Vector3();
const _inv = new THREE.Matrix4();

function addWorldY(root: THREE.Object3D, dy: number): void {
  if (Math.abs(dy) < 1e-5) return;
  root.getWorldPosition(_worldPos);
  _worldPos.y += dy;
  const parent = root.parent;
  if (!parent) {
    root.position.copy(_worldPos);
    return;
  }
  parent.updateWorldMatrix(true, false);
  _inv.copy(parent.matrixWorld).invert();
  root.position.copy(_worldPos).applyMatrix4(_inv);
}

function setWorldPose(
  root: THREE.Object3D,
  worldPos: THREE.Vector3,
  worldQuat: THREE.Quaternion,
): void {
  const parent = root.parent;
  if (!parent) {
    root.position.copy(worldPos);
    root.quaternion.copy(worldQuat);
    root.updateMatrix();
    return;
  }
  parent.updateWorldMatrix(true, false);
  const parentQuat = parent.getWorldQuaternion(new THREE.Quaternion());
  root.quaternion.copy(parentQuat.invert()).multiply(worldQuat);
  _inv.copy(parent.matrixWorld).invert();
  root.position.copy(worldPos).applyMatrix4(_inv);
  root.updateMatrix();
}

const SAMPLE_STEP_M = 1.5;

/**
 * Pitch a long footprint so both ends meet the heightfield.
 * Returns the extra world-Y lift (clearance + bulge). 0 when the piece stays upright.
 */
function conformPitch(root: THREE.Object3D, sampler: HeightSampler, box: THREE.Box3): number {
  const sizeX = box.max.x - box.min.x;
  const sizeZ = box.max.z - box.min.z;
  const alongX = sizeX >= sizeZ;
  const length = alongX ? sizeX : sizeZ;
  if (length <= SOLID_LONG_M) return 0;

  const midX = (box.min.x + box.max.x) * 0.5;
  const midZ = (box.min.z + box.max.z) * 0.5;
  const h0 = alongX
    ? sampler.sampleHeight(box.min.x, midZ)
    : sampler.sampleHeight(midX, box.min.z);
  const h1 = alongX
    ? sampler.sampleHeight(box.max.x, midZ)
    : sampler.sampleHeight(midX, box.max.z);
  const slope = Math.atan2(h1 - h0, length);
  const angle = alongX ? slope : -slope;
  if (Math.abs(angle) < 0.01 || Math.abs(angle) > 0.6) return 0;

  _pivot.set(midX, box.min.y, midZ);
  _axis.set(alongX ? 0 : 1, 0, alongX ? 1 : 0);
  const tilt = new THREE.Quaternion().setFromAxisAngle(_axis, angle);
  const worldQuat = root.getWorldQuaternion(new THREE.Quaternion());
  const nextQuat = tilt.clone().multiply(worldQuat);
  const worldPos = root.getWorldPosition(new THREE.Vector3());
  const offset = worldPos.sub(_pivot).applyQuaternion(tilt);
  const nextPos = _pivot.clone().add(offset);
  setWorldPose(root, nextPos, nextQuat);

  const nx = Math.max(1, Math.ceil((box.max.x - box.min.x) / SAMPLE_STEP_M));
  const nz = Math.max(1, Math.ceil((box.max.z - box.min.z) / SAMPLE_STEP_M));
  let lift = SOLID_CLEARANCE_M;
  for (let i = 0; i <= nx; i++) {
    const x = box.min.x + ((box.max.x - box.min.x) * i) / nx;
    for (let j = 0; j <= nz; j++) {
      const z = box.min.z + ((box.max.z - box.min.z) * j) / nz;
      const t = alongX ? (length > 1e-4 ? (x - box.min.x) / length : 0) : (z - box.min.z) / length;
      const plane = h0 + (h1 - h0) * t;
      lift = Math.max(lift, sampler.sampleHeight(x, z) + SOLID_CLEARANCE_M - plane);
    }
  }
  const align = (h0 + h1) * 0.5 - box.min.y;
  return align + lift;
}

function storeRest(root: THREE.Object3D): void {
  root.userData.restQuaternion = root.quaternion.clone();
}

/**
 * Seat a placed prop on the heightfield.
 * `upright` — support band (the mesh base) on the sample at that contact, plus clearance.
 * `conform` — long walls and wagons pitch so both ends meet the ground.
 * `embed` — pitch long footprints like `conform`, then plant on a small
 * centroid neighborhood (~0.45 m) so rocks do not hover when the support AABB
 * spans a multi-meter height delta (far corners may bury slightly).
 * Parent should be the scene or an untransformed group. Call after `placeProp` and parenting.
 */
function contactFilterForBounds(
  bounds: ColliderBounds | undefined,
): SolidMeshFilter | undefined {
  if (bounds === 'building') return 'walls';
  if (bounds === 'workshop') return 'structure';
  return undefined;
}

export function seatOnHeightfield(
  root: THREE.Object3D,
  sampler: HeightSampler,
  mode: SeatMode = 'upright',
  contactFilter?: SolidMeshFilter,
): void {
  if (mode === 'conform') {
    worldVisibleBounds(root, _box);
    if (!_box.isEmpty()) {
      const dy = conformPitch(root, sampler, _box);
      if (dy !== 0) {
        addWorldY(root, dy);
        storeRest(root);
        return;
      }
    }
  }

  if (mode === 'embed') {
    // Wide Kenney pancakes need slope pitch first; then centroid plant.
    worldVisibleBounds(root, _box);
    if (!_box.isEmpty()) {
      const dy = conformPitch(root, sampler, _box);
      if (dy !== 0) addWorldY(root, dy);
    }
    addWorldY(root, embedLift(root, sampler.sampleHeight, contactFilter));
    storeRest(root);
    return;
  }

  addWorldY(root, uprightLift(root, sampler.sampleHeight, contactFilter));
  storeRest(root);
}

function cuboidFromBox(
  box: THREE.Box3,
  pad: number,
): { half: THREE.Vector3; center: THREE.Vector3 } {
  box.getSize(_size);
  box.getCenter(_center);
  const half = _size.multiplyScalar(Math.max(pad, 1e-4) * 0.5);
  half.x = Math.max(half.x, 0.02);
  half.y = Math.max(half.y, 0.02);
  half.z = Math.max(half.z, 0.02);
  return { half: half.clone(), center: _center.clone() };
}

function openingAxis(local: THREE.Box3, cut: THREE.Box3): 'x' | 'z' | null {
  const xInset = cut.min.x > local.min.x + 0.02 && cut.max.x < local.max.x - 0.02;
  const zInset = cut.min.z > local.min.z + 0.02 && cut.max.z < local.max.z - 0.02;
  if (xInset && zInset) {
    const xOpen = cut.max.x - cut.min.x;
    const zOpen = cut.max.z - cut.min.z;
    return xOpen >= zOpen ? 'x' : 'z';
  }
  if (xInset) return 'x';
  if (zInset) return 'z';
  return null;
}

function pushSpan(parts: THREE.Box3[], min: THREE.Vector3, max: THREE.Vector3): void {
  if (max.x - min.x < 0.05 || max.y - min.y < 0.05 || max.z - min.z < 0.05) return;
  parts.push(new THREE.Box3(min.clone(), max.clone()));
}

/** Widen the door cut slightly so jamb AABBs do not eat the visual throat. */
const DOOR_THROAT_INFLATE_M = 0.06;

function inflateDoorCut(
  local: THREE.Box3,
  cut: THREE.Box3,
  axis: 'x' | 'z',
): THREE.Box3 {
  const out = cut.clone();
  if (axis === 'x') {
    out.min.x -= DOOR_THROAT_INFLATE_M;
    out.max.x += DOOR_THROAT_INFLATE_M;
  } else {
    out.min.z -= DOOR_THROAT_INFLATE_M;
    out.max.z += DOOR_THROAT_INFLATE_M;
  }
  out.min.x = Math.max(out.min.x, local.min.x);
  out.min.y = Math.max(out.min.y, local.min.y);
  out.min.z = Math.max(out.min.z, local.min.z);
  out.max.x = Math.min(out.max.x, local.max.x);
  out.max.y = Math.min(out.max.y, local.max.y);
  out.max.z = Math.min(out.max.z, local.max.z);
  return out;
}

/** Jambs + lintel so a hidden door mesh is not filled by the frame AABB. */
function openingParts(local: THREE.Box3, cutIn: THREE.Box3): THREE.Box3[] {
  // Axis from the raw door AABB — inflate may pin the cut to local edges.
  const axis = openingAxis(local, cutIn);
  if (!axis) return [local.clone()];
  const cut = inflateDoorCut(local, cutIn, axis);
  const parts: THREE.Box3[] = [];
  const y0 = local.min.y;
  const yDoor = cut.max.y;
  const y1 = local.max.y;
  if (axis === 'x') {
    pushSpan(
      parts,
      new THREE.Vector3(local.min.x, y0, local.min.z),
      new THREE.Vector3(cut.min.x, yDoor, local.max.z),
    );
    pushSpan(
      parts,
      new THREE.Vector3(cut.max.x, y0, local.min.z),
      new THREE.Vector3(local.max.x, yDoor, local.max.z),
    );
    pushSpan(
      parts,
      new THREE.Vector3(local.min.x, yDoor, local.min.z),
      new THREE.Vector3(local.max.x, y1, local.max.z),
    );
    pushSpan(
      parts,
      new THREE.Vector3(local.min.x, y0, local.min.z),
      new THREE.Vector3(local.max.x, cut.min.y, local.max.z),
    );
  } else {
    pushSpan(
      parts,
      new THREE.Vector3(local.min.x, y0, local.min.z),
      new THREE.Vector3(local.max.x, yDoor, cut.min.z),
    );
    pushSpan(
      parts,
      new THREE.Vector3(local.min.x, y0, cut.max.z),
      new THREE.Vector3(local.max.x, yDoor, local.max.z),
    );
    pushSpan(
      parts,
      new THREE.Vector3(local.min.x, yDoor, local.min.z),
      new THREE.Vector3(local.max.x, y1, local.max.z),
    );
    pushSpan(
      parts,
      new THREE.Vector3(local.min.x, y0, local.min.z),
      new THREE.Vector3(local.max.x, cut.min.y, local.max.z),
    );
  }
  return parts.length > 0 ? parts : [local.clone()];
}

function addCuboidsFromBoxes(
  physics: PhysicsWorld,
  body: RAPIER.RigidBody,
  parts: THREE.Box3[],
  pad: number,
  membership: LayerId,
): RAPIER.Collider {
  const first = cuboidFromBox(parts[0]!, pad);
  const collider = addBodyCuboid(physics, body, first.half, first.center, membership);
  for (let i = 1; i < parts.length; i++) {
    const part = cuboidFromBox(parts[i]!, pad);
    addBodyCuboid(physics, body, part.half, part.center, membership);
  }
  return collider;
}

/** Per-mesh cuboids from a KayKit solid filter; falls back to full visible AABB. */
function addFilteredMeshCuboids(
  physics: PhysicsWorld,
  body: RAPIER.RigidBody,
  root: THREE.Object3D,
  filter: SolidMeshFilter,
  pad: number,
  membership: LayerId,
): RAPIER.Collider {
  let parts = collectBodySpaceMeshBoxes(root, filter);
  if (parts.length === 0) {
    fillBodySpaceBounds(root, _box, _door);
    if (_box.isEmpty()) {
      throw new Error('seated collider has no visible mesh');
    }
    parts = [_box.clone()];
  }
  return addCuboidsFromBoxes(physics, body, parts, pad, membership);
}

/**
 * Hollow prop: thin floor + four wall plates so the bed is enterable but sides block.
 */
function addShellColliders(
  physics: PhysicsWorld,
  body: RAPIER.RigidBody,
  box: THREE.Box3,
  pad: number,
  membership: LayerId,
): RAPIER.Collider {
  const wall = CONFIG.physics.shellWallHalfThickness;
  const sizeX = box.max.x - box.min.x;
  const sizeY = box.max.y - box.min.y;
  const sizeZ = box.max.z - box.min.z;

  // Guard tiny shells — solid box instead of hollow.
  if (sizeX < wall * 4 || sizeZ < wall * 4 || sizeY < 0.2) {
    return addCuboidsFromBoxes(physics, body, [box.clone()], pad, membership);
  }

  const foot = box.clone();
  foot.max.y = foot.min.y + FOOTPRINT_HALF_Y * 2;
  const parts: THREE.Box3[] = [
    foot,
    // ±X walls
    new THREE.Box3(
      new THREE.Vector3(box.min.x, box.min.y, box.min.z),
      new THREE.Vector3(box.min.x + wall * 2, box.max.y, box.max.z),
    ),
    new THREE.Box3(
      new THREE.Vector3(box.max.x - wall * 2, box.min.y, box.min.z),
      new THREE.Vector3(box.max.x, box.max.y, box.max.z),
    ),
    // ±Z walls
    new THREE.Box3(
      new THREE.Vector3(box.min.x, box.min.y, box.min.z),
      new THREE.Vector3(box.max.x, box.max.y, box.min.z + wall * 2),
    ),
    new THREE.Box3(
      new THREE.Vector3(box.min.x, box.min.y, box.max.z - wall * 2),
      new THREE.Vector3(box.max.x, box.max.y, box.max.z),
    ),
  ];
  return addCuboidsFromBoxes(physics, body, parts, pad, membership);
}

/**
 * Fixed collider matching a seated prop, in meters (scale included).
 * Hidden meshes named like a door are cut out so an open gate stays a throat.
 * `trunk` uses a support-band capsule so canopy airspace stays walkable.
 * New blocking kits must call this — a visual-only place leaves a hole units walk through.
 */
const GENERIC_NODE_NAMES = new Set(['', 'Scene', 'prop']);

/**
 * Body name for a seated collider: `owner › part`, where owner is the nearest ancestor tagged with
 * `userData.objectId` (set by `placeObject`). So a collapse block reads `citadel › Block_07`, not just its mesh name.
 */
export function seatBodyName(root: THREE.Object3D): string {
  // glTF scene roots are named 'Scene' and carry no part name, so they read as the owner alone.
  const part = GENERIC_NODE_NAMES.has(root.name) ? '' : root.name;
  for (let o: THREE.Object3D | null = root; o; o = o.parent) {
    const owner = o.userData.objectId as string | undefined;
    if (owner) return !part || owner === part ? owner : `${owner} › ${part}`;
  }
  return part || 'prop';
}

export function addSeatedCollider(
  physics: PhysicsWorld,
  root: THREE.Object3D,
  membership: LayerId,
  options: SeatedColliderOptions = {},
): TrackedCollider {
  root.getWorldPosition(_worldPos);
  root.getWorldQuaternion(_worldQuat);
  const body = createFixedBody(physics, _worldPos, _worldQuat, seatBodyName(root));
  const pad = options.pad ?? 1;
  const mode = options.colliderBounds ?? 'visible';

  if (mode === 'trunk') {
    const contact = supportContact(root);
    if (!contact) {
      throw new Error('trunk collider has no support contact');
    }
    const radius = Math.min(
      CONFIG.physics.trunkRadiusMax,
      Math.max(CONFIG.physics.trunkRadiusMin, contact.span * 0.65),
    );
    const halfHeight = Math.min(
      TRUNK_HALF_MAX,
      Math.max(TRUNK_HALF_MIN, contact.span * 0.9 + 0.45),
    );
    _center.set(
      contact.cx,
      contact.minY + halfHeight + radius * 0.15,
      contact.cz,
    );
    _center.sub(_worldPos);
    _center.applyQuaternion(_worldQuat.clone().invert());
    const collider = addBodyCapsule(
      physics,
      body,
      halfHeight,
      radius,
      _center,
      membership,
    );
    return { body, collider };
  }

  if (mode === 'doorway') {
    const { vertices, indices } = doorwayTriangles(root);
    if (indices.length === 0) throw new Error('doorway collider has no triangles');
    const collider = addBodyTrimesh(physics, body, vertices, indices, membership);
    return { body, collider };
  }

  if (mode === 'building') {
    const collider = addFilteredMeshCuboids(
      physics,
      body,
      root,
      'walls',
      pad,
      membership,
    );
    return { body, collider };
  }

  if (mode === 'workshop') {
    const collider = addFilteredMeshCuboids(
      physics,
      body,
      root,
      'structure',
      pad,
      membership,
    );
    return { body, collider };
  }

  fillBodySpaceBounds(root, _box, _door);
  if (_box.isEmpty()) {
    throw new Error('seated collider has no visible mesh');
  }

  if (mode === 'shell') {
    const collider = addShellColliders(physics, body, _box, pad, membership);
    return { body, collider };
  }

  if (mode === 'rail') {
    clampRailHalfThickness(_box, CONFIG.physics.railHalfThickness);
    const cap = railCapBox(_box, CONFIG.physics.railCapHalfHeight);
    const collider = addCuboidsFromBoxes(physics, body, [_box.clone(), cap], pad, membership);
    return { body, collider };
  }

  if (mode === 'deck') {
    _box.min.y = _box.max.y - DECK_THICKNESS_M;
    const box = cuboidFromBox(_box, pad);
    const collider = addBodyCuboid(physics, body, box.half, box.center, membership);
    return { body, collider };
  }

  if (mode === 'footprint') {
    const foot = _box.clone();
    foot.max.y = foot.min.y + FOOTPRINT_HALF_Y * 2;
    const box = cuboidFromBox(foot, pad);
    const collider = addBodyCuboid(physics, body, box.half, box.center, membership);
    return { body, collider };
  }

  // visible (default) — door cutouts when present
  if (!_door.isEmpty()) {
    const parts = openingParts(_box, _door);
    const collider = addCuboidsFromBoxes(physics, body, parts, pad, membership);
    return { body, collider };
  }
  const box = cuboidFromBox(_box, pad);
  const collider = addBodyCuboid(physics, body, box.half, box.center, membership);
  return { body, collider };
}

/** Fixed body at the root's world pose with one convex hull (flat xyz, root-local, metres). */
export function addHullCollider(
  physics: PhysicsWorld,
  root: THREE.Object3D,
  points: readonly number[],
  membership: LayerId,
): TrackedCollider {
  root.getWorldPosition(_worldPos);
  root.getWorldQuaternion(_worldQuat);
  const body = createFixedBody(physics, _worldPos, _worldQuat, seatBodyName(root));
  const collider = addBodyHull(physics, body, points, membership);
  return { body, collider };
}

/**
 * Fixed body at the root's world pose with one cuboid per box. Boxes are in the root's local frame
 * (the piece's own coordinates, as the support graph writes them). Unlike `addSeatedCollider`, nothing moves.
 */
export function addBoxColliders(
  physics: PhysicsWorld,
  root: THREE.Object3D,
  boxes: THREE.Box3[],
  membership: LayerId,
): TrackedCollider {
  root.getWorldPosition(_worldPos);
  root.getWorldQuaternion(_worldQuat);
  const body = createFixedBody(physics, _worldPos, _worldQuat, seatBodyName(root));
  const collider = addCuboidsFromBoxes(physics, body, boxes, 1, membership);
  return { body, collider };
}

/** Seat, then a meter cuboid (or trunk capsule). Use when the object graph is already parented. */
export function solidify(
  physics: PhysicsWorld,
  root: THREE.Object3D,
  sampler: HeightSampler,
  membership: LayerId,
  options: {
    mode?: SeatMode;
    pad?: number;
    colliderBounds?: ColliderBounds;
  } = {},
): TrackedCollider {
  const contactFilter = contactFilterForBounds(options.colliderBounds);
  seatOnHeightfield(root, sampler, options.mode ?? 'upright', contactFilter);
  return addSeatedCollider(physics, root, membership, {
    pad: options.pad,
    colliderBounds: options.colliderBounds,
  });
}

/**
 * Scale, center, parent, seat on the support base, and block with a meter cuboid.
 * `feetY` stays 0 — seating owns world Y. Call with a clone, not the loaded template.
 */
export function placeOnGround(
  object: THREE.Object3D,
  parent: THREE.Object3D,
  opts: { x: number; z: number; rotY?: number; targetHeight: number },
): void {
  enableShadows(object);
  object.rotation.y = opts.rotY ?? 0;
  placeProp(object, { targetHeight: opts.targetHeight, feetY: 0 });
  object.position.x += opts.x;
  object.position.z += opts.z;
  parent.add(object);
}

/** One entry for a play-ring solid. A visual-only place is a hole units walk through. */
export function mountSolid(
  physics: PhysicsWorld,
  object: THREE.Object3D,
  parent: THREE.Object3D,
  opts: PlaceSolidOptions,
): TrackedCollider {
  placeOnGround(object, parent, opts);
  return solidify(physics, object, opts.sampler, opts.membership, opts);
}
