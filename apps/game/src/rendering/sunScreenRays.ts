import * as THREE from 'three';

const _sunDir = new THREE.Vector3();
const _look = new THREE.Vector3();
const _sunWorld = new THREE.Vector3();
const _ndc = new THREE.Vector3();

/** Stay inside camera.far (200) and the Sky dome (~180). */
const SUN_PROJECT_DISTANCE_M = 150;

/**
 * Project the sky sun onto UV. Uses camera + sun direction (same as Sky.js),
 * not `sun.position` (that sits ~48 m from the player and lands on hills).
 */
export function projectSunScreenUv(
  camera: THREE.Camera,
  sun: THREE.DirectionalLight,
  out: THREE.Vector2,
): boolean {
  _sunDir.copy(sun.position).sub(sun.target.position);
  if (_sunDir.lengthSq() < 1e-8) return false;
  _sunDir.normalize();

  camera.getWorldDirection(_look);
  if (_look.dot(_sunDir) <= 0) return false;

  _sunWorld.copy(camera.position).addScaledVector(_sunDir, SUN_PROJECT_DISTANCE_M);
  _ndc.copy(_sunWorld).project(camera);
  out.set((_ndc.x + 1) * 0.5, (_ndc.y + 1) * 0.5);
  return true;
}
