import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { CONFIG } from '@peak/game-config';
import { syncAtmosphereFog } from './fog';

export type Atmosphere = {
  update(dt: number): void;
  dispose(): void;
};

/** Preetham uniforms for warm autumn amber (art brief); fog/haze density stays in CONFIG. */
const SKY_TURBIDITY = 7;
const SKY_RAYLEIGH = 2.15;
const SKY_MIE_COEFFICIENT = 0.0045;
const SKY_MIE_DIRECTIONAL_G = 0.82;
/** Keep under createRenderer camera.far (~200) so the dome is not clipped. */
const SKY_SCALE = 180;

/**
 * Sky + sun-linked fog/background.
 * Perceived curvature via haze/sky match — no planetary sphere. Must not touch terrain/props.
 */
export function createAtmosphere(
  scene: THREE.Scene,
  sun: THREE.DirectionalLight,
): Atmosphere {
  const { hazeHeightRefM, hazeHeightMul, fogDensity } = CONFIG.atmosphere;

  const sky = new Sky();
  sky.name = 'atmosphereSky';
  sky.scale.setScalar(SKY_SCALE);

  const uniforms = sky.material.uniforms;
  uniforms['turbidity'].value = SKY_TURBIDITY;
  uniforms['rayleigh'].value = SKY_RAYLEIGH;
  uniforms['mieCoefficient'].value = SKY_MIE_COEFFICIENT;
  uniforms['mieDirectionalG'].value = SKY_MIE_DIRECTIONAL_G;
  // Light cloud veil — keeps amber horizon readable
  uniforms['cloudCoverage'].value = 0.22;
  uniforms['cloudDensity'].value = 0.35;

  const sunDir = new THREE.Vector3();
  let lastCameraY = 0;

  const densityForCameraY = (y: number): number => {
    if (!(hazeHeightRefM > 0) || hazeHeightMul >= 1) return fogDensity;
    const t = THREE.MathUtils.clamp(y / hazeHeightRefM, 0, 1);
    // Valley (low y) denser; ridges thin toward fogDensity × hazeHeightMul
    return THREE.MathUtils.lerp(fogDensity, fogDensity * hazeHeightMul, t);
  };

  const syncSunSkyFog = (cameraY: number): void => {
    // DirectionalLight shines from position → target; sky disc sits along that axis.
    sunDir.copy(sun.position).sub(sun.target.position);
    if (sunDir.lengthSq() < 1e-8) {
      sunDir.set(18, 32, 20);
    }
    uniforms['sunPosition'].value.copy(sunDir);
    syncAtmosphereFog(scene, sun, densityForCameraY(cameraY));
  };

  // Track camera so the unit-box dome stays around the view (short camera.far).
  sky.onBeforeRender = (_renderer, _scene, camera) => {
    sky.position.copy(camera.position);
    lastCameraY = camera.position.y;
    syncSunSkyFog(lastCameraY);
  };

  scene.add(sky);
  syncSunSkyFog(0);

  return {
    update(_dt: number): void {
      // Refresh if sun moves between frames; height haze uses last rendered camera Y.
      syncSunSkyFog(lastCameraY);
    },
    dispose(): void {
      sky.onBeforeRender = () => {};
      scene.remove(sky);
      sky.geometry.dispose();
      sky.material.dispose();
      scene.fog = null;
      scene.background = null;
    },
  };
}
