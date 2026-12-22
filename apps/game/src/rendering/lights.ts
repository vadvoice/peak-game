import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';

export type SceneLights = {
  sun: THREE.DirectionalLight;
};

const _keyOffset = new THREE.Vector3();
const _origin = new THREE.Vector3(0, 0, 0);

export function addLights(scene: THREE.Scene): SceneLights {
  const { sunColor, sunIntensity, shadowExtentM } = CONFIG.lights;

  // Sole realtime light — sky bounce comes from scene.environment (PMREM), not hemi/fill.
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

  // Initial pose — overwritten each frame after player sync.
  syncSun(sun, _origin);

  return { sun };
}

/**
 * Fixed world-space golden-hour sun, shadow frustum centered on the player.
 * Call after the player target is known (camera not required).
 */
export function syncSun(
  sun: THREE.DirectionalLight,
  target: THREE.Vector3,
): void {
  const { sunElevationDeg, sunAzimuthDeg, sunDistanceM } = CONFIG.lights;

  const elev = THREE.MathUtils.degToRad(sunElevationDeg);
  const az = THREE.MathUtils.degToRad(sunAzimuthDeg);
  const cosE = Math.cos(elev);
  const sinE = Math.sin(elev);

  // Azimuth 0 = from −Z (toward fort along the strip); +90 = from +X.
  _keyOffset.set(
    Math.sin(az) * cosE * sunDistanceM,
    sinE * sunDistanceM,
    -Math.cos(az) * cosE * sunDistanceM,
  );

  sun.target.position.copy(target);
  sun.position.copy(target).add(_keyOffset);
  sun.target.updateMatrixWorld();
}
