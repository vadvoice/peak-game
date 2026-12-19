import * as THREE from 'three';

const _sunWorld = new THREE.Vector3();
const _ndc = new THREE.Vector3();

/**
 * Project the directional sun onto UV space (0–1). Returns false when the sun
 * is behind the camera (no forward-facing disc to streak from).
 */
export function projectSunScreenUv(
  camera: THREE.Camera,
  sun: THREE.DirectionalLight,
  out: THREE.Vector2,
): boolean {
  _sunWorld.copy(sun.position);
  _ndc.copy(_sunWorld).project(camera);
  if (_ndc.z > 1) return false;
  out.set((_ndc.x + 1) * 0.5, (_ndc.y + 1) * 0.5);
  return _ndc.z < 1;
}