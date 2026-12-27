import * as THREE from 'three';

/**
 * Off-screen NPCs, animals and remote heroes advance their animation and
 * steering at this period (s). On-screen ones run every frame, and the
 * skipped time is carried into the next step, so nothing drifts.
 */
export const OFFSCREEN_STEP_SEC = 1 / 8;

/** Generous body radius: a body partly on screen counts as visible. */
const BODY_RADIUS_M = 2;

const _pv = new THREE.Matrix4();
const _frustum = new THREE.Frustum();
const _sphere = new THREE.Sphere(new THREE.Vector3(), BODY_RADIUS_M);

/**
 * Frustum for this frame's camera, or null when no camera is given (then
 * every body counts as visible and nothing is throttled).
 */
export function cullFrustum(camera?: THREE.Camera): THREE.Frustum | null {
  if (!camera) return null;
  camera.updateMatrixWorld();
  _pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  return _frustum.setFromProjectionMatrix(_pv);
}

export function inFrustum(
  frustum: THREE.Frustum,
  x: number,
  y: number,
  z: number,
): boolean {
  _sphere.center.set(x, y, z);
  return frustum.intersectsSphere(_sphere);
}
