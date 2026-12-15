import * as THREE from 'three';

const OUTLINE_NAME = 'interactOutline';

const sharedMat = new THREE.LineBasicMaterial({
  color: 0xffffff,
  transparent: true,
  opacity: 0.95,
  depthTest: true,
  depthWrite: false,
});

/**
 * Build (once) white edge outlines under each static mesh of an interactable root.
 * Skinned meshes are skipped — bind-pose edges freeze in T-pose while the
 * character animates. Use `ensureCharacterInteractOutline` for people.
 */
export function ensureInteractOutline(root: THREE.Object3D): void {
  if (root.userData.interactOutlineReady) return;
  root.userData.interactOutlineReady = true;

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || !obj.geometry) return;
    if (obj instanceof THREE.SkinnedMesh) return;
    if (obj.getObjectByName(OUTLINE_NAME)) return;
    const edges = new THREE.EdgesGeometry(obj.geometry, 20);
    const lines = new THREE.LineSegments(edges, sharedMat);
    lines.name = OUTLINE_NAME;
    lines.visible = false;
    lines.renderOrder = 10;
    lines.userData.skipCameraCollision = true;
    obj.add(lines);
  });
}

/**
 * Capsule wireframe parented to the character root (body center). Follows
 * root yaw/position so hire highlight stays on the living pose, not bind pose.
 */
export function ensureCharacterInteractOutline(
  root: THREE.Object3D,
  opts: { halfHeight: number; radius: number },
): void {
  if (root.userData.interactOutlineReady) return;
  root.userData.interactOutlineReady = true;

  const cylH = Math.max(0.05, opts.halfHeight * 2);
  const geo = new THREE.EdgesGeometry(
    new THREE.CapsuleGeometry(opts.radius * 1.08, cylH, 3, 8),
  );
  const lines = new THREE.LineSegments(geo, sharedMat);
  lines.name = OUTLINE_NAME;
  lines.visible = false;
  lines.renderOrder = 10;
  lines.userData.skipCameraCollision = true;
  root.add(lines);
}

export function setInteractOutline(
  root: THREE.Object3D | null,
  on: boolean,
): void {
  if (!root) return;
  root.traverse((obj) => {
    if (obj.name === OUTLINE_NAME) obj.visible = on;
  });
}

/** Hide previous, show next (single active outline). */
export function focusInteractOutline(
  prev: THREE.Object3D | null,
  next: THREE.Object3D | null,
): THREE.Object3D | null {
  if (prev === next) {
    if (next) setInteractOutline(next, true);
    return next;
  }
  if (prev) setInteractOutline(prev, false);
  if (next) setInteractOutline(next, true);
  return next;
}
