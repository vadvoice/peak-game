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
 * Sky + sun-linked fog + one-shot sky PMREM as the only fill (no hemi/fill lights).
 * Must not touch terrain/props.
 */
export function createAtmosphere(
  scene: THREE.Scene,
  sun: THREE.DirectionalLight,
  renderer: THREE.WebGLRenderer,
): Atmosphere {
  const {
    hazeHeightRefM,
    hazeHeightMul,
    fogDensity,
    cloudScale,
    cloudSpeed,
    cloudCoverage,
    cloudDensity,
    cloudElevation,
    environmentIntensity,
  } = CONFIG.atmosphere;

  const sky = new Sky();
  sky.name = 'atmosphereSky';
  sky.scale.setScalar(SKY_SCALE);

  const uniforms = sky.material.uniforms;
  uniforms['turbidity'].value = SKY_TURBIDITY;
  uniforms['rayleigh'].value = SKY_RAYLEIGH;
  uniforms['mieCoefficient'].value = SKY_MIE_COEFFICIENT;
  uniforms['mieDirectionalG'].value = SKY_MIE_DIRECTIONAL_G;
  uniforms['cloudScale'].value = cloudScale;
  uniforms['cloudSpeed'].value = cloudSpeed;
  uniforms['cloudCoverage'].value = cloudCoverage;
  uniforms['cloudDensity'].value = cloudDensity;
  uniforms['cloudElevation'].value = cloudElevation;

  const sunDir = new THREE.Vector3();
  let lastCameraY = 0;
  let skyTime = 0;

  const densityForCameraY = (y: number): number => {
    if (!(hazeHeightRefM > 0) || hazeHeightMul >= 1) return fogDensity;
    const t = THREE.MathUtils.clamp(y / hazeHeightRefM, 0, 1);
    return THREE.MathUtils.lerp(fogDensity, fogDensity * hazeHeightMul, t);
  };

  const syncSunSkyFog = (cameraY: number): void => {
    sunDir.copy(sun.position).sub(sun.target.position);
    if (sunDir.lengthSq() < 1e-8) {
      sunDir.set(18, 32, 20);
    }
    uniforms['sunPosition'].value.copy(sunDir);
    syncAtmosphereFog(scene, sun, densityForCameraY(cameraY));
  };

  // Bake sky into IBL once (no sun disc — avoids specular hotspots). Sky bounce ≠ a 2nd light.
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const showSun = uniforms['showSunDisc'];
  const prevShow = showSun?.value ?? 1;
  if (showSun) showSun.value = 0;
  // Seed sun dir before bake so sky radiosity matches golden hour.
  syncSunSkyFog(0);
  envScene.add(sky);
  const envRT = pmrem.fromScene(envScene, 0.04);
  scene.add(sky);
  if (showSun) showSun.value = prevShow;
  scene.environment = envRT.texture;
  scene.environmentIntensity = environmentIntensity;
  pmrem.dispose();

  sky.onBeforeRender = (_renderer, _scene, camera) => {
    sky.position.copy(camera.position);
    lastCameraY = camera.position.y;
    syncSunSkyFog(lastCameraY);
  };

  syncSunSkyFog(0);

  return {
    update(dt: number): void {
      skyTime += dt;
      uniforms['time'].value = skyTime;
      syncSunSkyFog(lastCameraY);
    },
    dispose(): void {
      sky.onBeforeRender = () => {};
      scene.remove(sky);
      sky.geometry.dispose();
      sky.material.dispose();
      envRT.dispose();
      scene.environment = null;
      scene.fog = null;
      scene.background = null;
    },
  };
}
