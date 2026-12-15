import * as THREE from 'three';

/** Keep the base off the heightfield so coplanar triangles do not z-fight. */
export const SOLID_CLEARANCE_M = 0.04;
/** Footprints longer than this follow the slope instead of staying upright. */
export const SOLID_LONG_M = 2.5;
/** Vertices this close to the lowest point count as the ground contact. */
export const SUPPORT_BAND_M = 0.12;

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

/**
 * Visible-mesh AABB in the root's rigid frame (world position + rotation, scale 1).
 * Corners stay in meters, so a `placeProp` scale is part of the box.
 * Hidden door meshes go into `doors` for the open-gate cutout.
 */
export function fillBodySpaceBounds(
  root: THREE.Object3D,
  visible: THREE.Box3,
  doors: THREE.Box3,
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
    expandMeshCorners(obj, visible, _inv);
  });
}

/** Visible bounds in the rigid body frame. See `fillBodySpaceBounds`. */
export function bodySpaceBounds(root: THREE.Object3D): THREE.Box3 {
  const box = new THREE.Box3();
  const doors = new THREE.Box3();
  fillBodySpaceBounds(root, box, doors);
  return box;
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

/** Instance matrix Y so a geometry's lowest vertex meets the terrain. */
export function groundedInstanceY(
  geometryMinY: number,
  scaleY: number,
  groundY: number,
): number {
  return groundY + SOLID_CLEARANCE_M - geometryMinY * scaleY;
}
