import * as THREE from 'three';

/** Keep the base off the heightfield so coplanar triangles do not z-fight. */
export const SOLID_CLEARANCE_M = 0.04;
/** Tighter clearance for rocks that must sit flush (embed seat mode). */
export const EMBED_CLEARANCE_M = 0.01;
/**
 * Neighborhood half-size around the support centroid for embed height average.
 * Full-AABB max-lift on wide Kenney rocks hovered over depressions when one
 * uphill corner raised the whole slab — plant near the centroid instead.
 */
export const EMBED_SAMPLE_RADIUS_M = 0.45;
/** Footprints longer than this follow the slope instead of staying upright. */
export const SOLID_LONG_M = 2.5;
/** Vertices this close to the lowest point count as the ground contact. */
export const SUPPORT_BAND_M = 0.12;
/** Grid steps per axis when sampling embed footprint lift. */
const EMBED_GRID = 3;

const _v = new THREE.Vector3();
const _corner = new THREE.Vector3();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _unit = new THREE.Vector3(1, 1, 1);
const _body = new THREE.Matrix4();
const _inv = new THREE.Matrix4();

export type SupportContact = {
  cx: number;
  cz: number;
  minY: number;
  /** Longer XZ span of the support band (meters). */
  span: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
};

function chainVisible(obj: THREE.Object3D, root: THREE.Object3D): boolean {
  let cur: THREE.Object3D | null = obj;
  while (cur) {
    if (!cur.visible) return false;
    if (cur === root) return true;
    cur = cur.parent;
  }
  return false;
}

function isHiddenDoor(obj: THREE.Object3D, root: THREE.Object3D): boolean {
  if (chainVisible(obj, root)) return false;
  let cur: THREE.Object3D | null = obj;
  while (cur) {
    if (/door/i.test(cur.name)) return true;
    if (cur === root) break;
    cur = cur.parent;
  }
  return false;
}

function expandMeshCorners(
  mesh: THREE.Mesh,
  into: THREE.Box3,
  transform: THREE.Matrix4 | null,
): void {
  const geom = mesh.geometry;
  if (!geom.boundingBox) geom.computeBoundingBox();
  const bb = geom.boundingBox;
  if (!bb) return;
  const min = bb.min;
  const max = bb.max;
  for (let i = 0; i < 8; i++) {
    _corner.set(
      i & 1 ? max.x : min.x,
      i & 2 ? max.y : min.y,
      i & 4 ? max.z : min.z,
    );
    _corner.applyMatrix4(mesh.matrixWorld);
    if (transform) _corner.applyMatrix4(transform);
    into.expandByPoint(_corner);
  }
}

/** World AABB of visible meshes. Hidden door meshes are left out. */
export function worldVisibleBounds(root: THREE.Object3D, target: THREE.Box3): void {
  root.updateWorldMatrix(true, true);
  target.makeEmpty();
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || !chainVisible(obj, root)) return;
    expandMeshCorners(obj, target, null);
  });
}

/** KayKit / Quaternius material name on a mesh (empty if unnamed). */
export function meshMaterialName(mesh: THREE.Mesh): string {
  const mat = mesh.material;
  if (Array.isArray(mat)) {
    for (const m of mat) {
      if (m?.name) return m.name;
    }
    return '';
  }
  return mat?.name ?? '';
}

/**
 * Which KayKit meshes should drive a solid collider.
 * - `walls`: Stone / White / Metal — izba foundation + walls (drops Beige apron + Brown roof).
 * - `structure`: everything except Beige apron — workshops with cargo / hay.
 */
export type SolidMeshFilter = 'walls' | 'structure';

export function meshPassesSolidFilter(
  mesh: THREE.Mesh,
  filter: SolidMeshFilter,
): boolean {
  const name = meshMaterialName(mesh);
  if (filter === 'walls') {
    return /^(Stone|White|Metal)$/i.test(name);
  }
  // structure: keep wood/stone/cargo; drop beige ground / fabric pads.
  return !/^Beige$/i.test(name);
}

/**
 * KayKit izba `BrownDark` mixes wall timber with porch yard rails that stick
 * past the stone footprint. Colliders already ignore BrownDark (`walls`
 * filter); this drops the rail triangles so the visual matches.
 * Mutates BrownDark geometries in place — call once on the loaded template
 * before cloning house instances.
 */
export function stripKayKitYardRails(root: THREE.Object3D): void {
  root.updateWorldMatrix(true, true);
  const footprint = new THREE.Box3();
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    if (!meshPassesSolidFilter(obj, 'walls')) return;
    expandMeshCorners(obj, footprint, null);
  });
  if (footprint.isEmpty()) return;

  // Small pad so wall timber flush with stone faces is kept.
  const pad = 0.04;
  footprint.min.x -= pad;
  footprint.min.z -= pad;
  footprint.max.x += pad;
  footprint.max.z += pad;

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    if (!/^BrownDark$/i.test(meshMaterialName(obj))) return;
    const geom = obj.geometry;
    const pos = geom.getAttribute('position');
    if (!pos) return;

    const index = geom.index;
    const triCount = index ? index.count / 3 : pos.count / 3;
    if (triCount < 1) return;

    const keep: number[] = [];
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c = new THREE.Vector3();
    const mid = new THREE.Vector3();
    const toWorld = (i: number, out: THREE.Vector3): void => {
      out.fromBufferAttribute(pos, i).applyMatrix4(obj.matrixWorld);
    };
    const outsideXZ = (v: THREE.Vector3): boolean =>
      v.x < footprint.min.x ||
      v.x > footprint.max.x ||
      v.z < footprint.min.z ||
      v.z > footprint.max.z;

    for (let t = 0; t < triCount; t++) {
      const i0 = index ? index.getX(t * 3) : t * 3;
      const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;
      toWorld(i0, a);
      toWorld(i1, b);
      toWorld(i2, c);
      // Centroid outside stone/white XZ = porch rail (drops straddling stubs).
      mid.set((a.x + b.x + c.x) / 3, 0, (a.z + b.z + c.z) / 3);
      if (outsideXZ(mid)) continue;
      keep.push(i0, i1, i2);
    }

    if (keep.length === index?.count) return;
    if (keep.length === 0) {
      obj.visible = false;
      return;
    }
    geom.setIndex(keep);
    geom.computeBoundingBox();
    geom.computeBoundingSphere();
  });
}

/**
 * Visible-mesh AABB in the root's rigid frame (world position + rotation, scale 1).
 * Corners stay in meters, so a `placeProp` scale is part of the box.
 * Hidden door meshes go into `doors` for the open-gate cutout.
 */
export function fillBodySpaceBounds(
  root: THREE.Object3D,
  visible: THREE.Box3,
  doors: THREE.Box3,
  filter?: SolidMeshFilter,
): void {
  root.updateWorldMatrix(true, true);
  root.getWorldPosition(_pos);
  root.getWorldQuaternion(_quat);
  _body.compose(_pos, _quat, _unit);
  _inv.copy(_body).invert();
  visible.makeEmpty();
  doors.makeEmpty();
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    if (isHiddenDoor(obj, root)) {
      expandMeshCorners(obj, doors, _inv);
      return;
    }
    if (!chainVisible(obj, root)) return;
    if (filter && !meshPassesSolidFilter(obj, filter)) return;
    expandMeshCorners(obj, visible, _inv);
  });
}

/**
 * One body-local AABB per visible mesh (optional KayKit solid filter).
 * Used to decompose buildings into wall/foundation cuboids instead of one fat roof box.
 */
export function collectBodySpaceMeshBoxes(
  root: THREE.Object3D,
  filter?: SolidMeshFilter,
): THREE.Box3[] {
  root.updateWorldMatrix(true, true);
  root.getWorldPosition(_pos);
  root.getWorldQuaternion(_quat);
  _body.compose(_pos, _quat, _unit);
  _inv.copy(_body).invert();
  const parts: THREE.Box3[] = [];
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    if (isHiddenDoor(obj, root)) return;
    if (!chainVisible(obj, root)) return;
    if (filter && !meshPassesSolidFilter(obj, filter)) return;
    const box = new THREE.Box3();
    expandMeshCorners(obj, box, _inv);
    if (!box.isEmpty()) parts.push(box);
  });
  return parts;
}

/** Visible bounds in the rigid body frame. See `fillBodySpaceBounds`. */
export function bodySpaceBounds(
  root: THREE.Object3D,
  filter?: SolidMeshFilter,
): THREE.Box3 {
  const box = new THREE.Box3();
  const doors = new THREE.Box3();
  fillBodySpaceBounds(root, box, doors, filter);
  return box;
}

/**
 * Thin a body-space AABB along its short horizontal axis for fence rails.
 * Long axis and Y stay mesh-sized; short half-extent clamps to `halfThickness`.
 */
export function clampRailHalfThickness(box: THREE.Box3, halfThickness: number): void {
  if (box.isEmpty()) return;
  const sizeX = box.max.x - box.min.x;
  const sizeZ = box.max.z - box.min.z;
  const cap = Math.max(halfThickness, 0.02);
  if (sizeX <= sizeZ) {
    const cx = (box.min.x + box.max.x) * 0.5;
    const hx = Math.min(sizeX * 0.5, cap);
    box.min.x = cx - hx;
    box.max.x = cx + hx;
  } else {
    const cz = (box.min.z + box.max.z) * 0.5;
    const hz = Math.min(sizeZ * 0.5, cap);
    box.min.z = cz - hz;
    box.max.z = cz + hz;
  }
}

/** Flat landing slab on top of a rail AABB (same XZ as the rail, thin Y). */
export function railCapBox(rail: THREE.Box3, capHalfHeight: number): THREE.Box3 {
  const hy = Math.max(capHalfHeight, 0.03);
  const midY = rail.max.y;
  return new THREE.Box3(
    new THREE.Vector3(rail.min.x, midY - hy, rail.min.z),
    new THREE.Vector3(rail.max.x, midY + hy, rail.max.z),
  );
}

/**
 * Ground contact under the mesh base, not the canopy or roof.
 * Average of vertices within `SUPPORT_BAND_M` of the lowest visible point.
 */
export function supportContact(root: THREE.Object3D): SupportContact | null {
  root.updateWorldMatrix(true, true);
  let minY = Infinity;
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || !chainVisible(obj, root)) return;
    const pos = obj.geometry.getAttribute('position');
    if (!pos) return;
    for (let i = 0; i < pos.count; i++) {
      _v.fromBufferAttribute(pos, i).applyMatrix4(obj.matrixWorld);
      if (_v.y < minY) minY = _v.y;
    }
  });
  if (!Number.isFinite(minY)) return null;

  const band = minY + SUPPORT_BAND_M;
  let count = 0;
  let sx = 0;
  let sz = 0;
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || !chainVisible(obj, root)) return;
    const pos = obj.geometry.getAttribute('position');
    if (!pos) return;
    for (let i = 0; i < pos.count; i++) {
      _v.fromBufferAttribute(pos, i).applyMatrix4(obj.matrixWorld);
      if (_v.y > band) continue;
      count++;
      sx += _v.x;
      sz += _v.z;
      if (_v.x < minX) minX = _v.x;
      if (_v.x > maxX) maxX = _v.x;
      if (_v.z < minZ) minZ = _v.z;
      if (_v.z > maxZ) maxZ = _v.z;
    }
  });
  if (count === 0) return null;
  return {
    cx: sx / count,
    cz: sz / count,
    minY,
    span: Math.max(maxX - minX, maxZ - minZ),
    minX,
    maxX,
    minZ,
    maxZ,
  };
}

/** World-Y delta that puts the support base on `sampleHeight` plus clearance. */
export function uprightLift(
  root: THREE.Object3D,
  sampleHeight: (x: number, z: number) => number,
): number {
  const contact = supportContact(root);
  if (!contact) return 0;
  return sampleHeight(contact.cx, contact.cz) + SOLID_CLEARANCE_M - contact.minY;
}

/**
 * World-Y delta so the rock sits on the heightfield under its support centroid.
 * Averages a small XZ neighborhood (not max over the full support AABB) so wide
 * rocks plant instead of hovering when one uphill corner is high. Far corners
 * may bury slightly into the slope — that is the embed tradeoff. Pair with
 * `conform` pitch for long footprints when the caller opts in.
 */
export function embedLift(
  root: THREE.Object3D,
  sampleHeight: (x: number, z: number) => number,
): number {
  const contact = supportContact(root);
  if (!contact) return 0;
  const { minY, cx, cz } = contact;
  const rad = EMBED_SAMPLE_RADIUS_M;
  let sum = 0;
  let n = 0;
  for (let i = 0; i <= EMBED_GRID; i++) {
    const x = cx - rad + ((2 * rad) * i) / EMBED_GRID;
    for (let j = 0; j <= EMBED_GRID; j++) {
      const z = cz - rad + ((2 * rad) * j) / EMBED_GRID;
      sum += sampleHeight(x, z);
      n++;
    }
  }
  return sum / Math.max(n, 1) + EMBED_CLEARANCE_M - minY;
}

/** Instance matrix Y so a geometry's lowest vertex meets the terrain. */
export function groundedInstanceY(
  geometryMinY: number,
  scaleY: number,
  groundY: number,
): number {
  return groundY + SOLID_CLEARANCE_M - geometryMinY * scaleY;
}
