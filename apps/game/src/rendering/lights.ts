import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';

export type SceneLights = {
  sun: THREE.DirectionalLight;
  fill: THREE.DirectionalLight;
};

const _look = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _keyOffset = new THREE.Vector3();
const _fillOffset = new THREE.Vector3();

export function addLights(scene: THREE.Scene): SceneLights {
  const {
    hemiSky,
    hemiGround,
    hemiIntensity,
    sunColor,
    sunIntensity,
    fillColor,
    fillIntensity,
    shadowExtentM,
  } = CONFIG.lights;

  const hemi = new THREE.HemisphereLight(hemiSky, hemiGround, hemiIntensity);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(sunColor, sunIntensity);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 140;
  const d = shadowExtentM;
  sun.shadow.camera.left = -d;
  sun.shadow.camera.right = d;
  sun.shadow.camera.top = d;
  sun.shadow.camera.bottom = -d;
  sun.shadow.bias = -0.0005;
  scene.add(sun);
  scene.add(sun.target);

  const fill = new THREE.DirectionalLight(fillColor, fillIntensity);
  fill.castShadow = false;
  scene.add(fill);
  scene.add(fill.target);

  // Initial pose — overwritten each frame after follow.update.
  sun.position.set(18, 32, 20);
  fill.position.set(-12, 18, -16);

  return { sun, fill };
}

/**
 * Golden-hour backlight key + camera-side fill.
 * Call **after** follow camera settles so lookDir matches the framed shot.
 */
export function syncKeyAndFill(
  sun: THREE.DirectionalLight,
  fill: THREE.DirectionalLight,
  camera: THREE.PerspectiveCamera,
  target: THREE.Vector3,
): void {
  const {
    sunElevationDeg,
    sunAzimuthFromCameraDeg,
    sunDistanceM,
  } = CONFIG.lights;

  camera.getWorldDirection(_look);
  if (_look.lengthSq() < 1e-8) {
    _look.set(0, 0, -1);
  } else {
    _look.normalize();
  }

  _right.crossVectors(_look, _up);
  if (_right.lengthSq() < 1e-8) {
    _right.set(1, 0, 0);
  } else {
    _right.normalize();
  }

  const elev = THREE.MathUtils.degToRad(sunElevationDeg);
  const az = THREE.MathUtils.degToRad(sunAzimuthFromCameraDeg);
  const cosE = Math.cos(elev);
  const sinE = Math.sin(elev);
  const cosA = Math.cos(az);
  const sinA = Math.sin(az);

  // Behind the look-at: −look on XZ, then yaw around up, lift by elevation.
  _keyOffset
    .copy(_look)
    .multiplyScalar(-cosE * cosA * sunDistanceM)
    .addScaledVector(_right, cosE * sinA * sunDistanceM)
    .addScaledVector(_up, sinE * sunDistanceM);

  sun.target.position.copy(target);
  sun.position.copy(target).add(_keyOffset);
  sun.target.updateMatrixWorld();

  // Soft fill from roughly camera side (toward the player from the lens).
  _fillOffset.copy(_look).multiplyScalar(-sunDistanceM * 0.55);
  _fillOffset.y = sunDistanceM * 0.35;
  fill.target.position.copy(target);
  fill.position.copy(target).add(_fillOffset);
  fill.target.updateMatrixWorld();
}
