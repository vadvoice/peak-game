import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';

export type SceneLights = {
  sun: THREE.DirectionalLight;
};

const _keyOffset = new THREE.Vector3();
const _origin = new THREE.Vector3(0, 0, 0);
const _snapRight = new THREE.Vector3();
const _snapUp = new THREE.Vector3();
const _snapFwd = new THREE.Vector3();
const _worldUp = new THREE.Vector3(0, 1, 0);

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
  sun.shadow.radius = CONFIG.lights.shadowRadiusTexels;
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

  // Snap the shadow frustum center to whole shadow texels in light space, so the
  // shadow map does not swim when the player moves a sub-texel amount.
  _snapFwd.copy(_keyOffset).normalize().negate();
  _snapRight.crossVectors(_snapFwd, _worldUp).normalize();
  _snapUp.crossVectors(_snapRight, _snapFwd);
  const texel = (2 * CONFIG.lights.shadowExtentM) / sun.shadow.mapSize.x;
  const ox = target.dot(_snapRight);
  const oy = target.dot(_snapUp);
  const dx = Math.round(ox / texel) * texel - ox;
  const dy = Math.round(oy / texel) * texel - oy;

  sun.target.position.copy(target).addScaledVector(_snapRight, dx).addScaledVector(_snapUp, dy);
  sun.position.copy(sun.target.position).add(_keyOffset);
  sun.target.updateMatrixWorld();
}

/**
 * Re-renders the sun shadow map on a fixed cadence (and at once on a time-of-day
 * change) instead of every frame. Dynamic casters still update at the cadence.
 */
export function createShadowRefresher(
  renderer: THREE.WebGLRenderer,
): { tick: (dt: number) => void } {
  const periodS = 1 / CONFIG.lights.shadowRefreshHz;
  let acc = periodS; // first frame always renders the map
  let lastElev = NaN;
  let lastAz = NaN;
  return {
    tick(dt: number): void {
      const L = CONFIG.lights;
      if (L.sunElevationDeg !== lastElev || L.sunAzimuthDeg !== lastAz) {
        lastElev = L.sunElevationDeg;
        lastAz = L.sunAzimuthDeg;
        renderer.shadowMap.needsUpdate = true;
        acc = 0;
      }
      acc += dt;
      if (acc >= periodS * 0.999) {
        acc -= periodS;
        if (acc < 0) acc = 0;
        renderer.shadowMap.needsUpdate = true;
      }
    },
  };
}
