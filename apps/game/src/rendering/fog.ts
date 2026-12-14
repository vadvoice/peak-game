import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';

/**
 * Exp2 fog + soft clear color matched to horizon haze.
 * Prefer `CONFIG.atmosphere`. Sky mesh (stream A) is the real backdrop — background
 * is only a warm under-fill so clear color never reads as flat paper grey.
 */
export function syncAtmosphereFog(
  scene: THREE.Scene,
  sun?: THREE.DirectionalLight,
  density: number = CONFIG.atmosphere.fogDensity,
): void {
  const { fogColor, backgroundMul, sunLinkedFog } = CONFIG.atmosphere;
  const color = new THREE.Color(fogColor);
  if (sunLinkedFog && sun) {
    color.lerp(sun.color, 0.18);
  }

  if (scene.fog instanceof THREE.FogExp2) {
    scene.fog.color.copy(color);
    scene.fog.density = density;
  } else {
    scene.fog = new THREE.FogExp2(color, density);
  }

  if (scene.background instanceof THREE.Color) {
    scene.background.copy(color).multiplyScalar(backgroundMul);
  } else {
    scene.background = color.clone().multiplyScalar(backgroundMul);
  }
}

/** @deprecated Prefer syncAtmosphereFog from createAtmosphere; kept for call-site clarity. */
export function applyFog(scene: THREE.Scene): void {
  syncAtmosphereFog(scene);
}
