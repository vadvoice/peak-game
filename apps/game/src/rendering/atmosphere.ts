import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { CONFIG } from '@peak/game-config';
import { syncAtmosphereFog } from './fog';

export type Atmosphere = {
  update(dt: number): void;
  /** Update Preetham sky uniforms before rebake. */
  setSkyParams(turbidity: number, rayleigh: number): void;
  /**
   * Day = Sky.js sun disc. Night = hide sun disc, show cool moon sphere on the key.
   */
  setCelestialMode(mode: 'sun' | 'moon'): void;
  /** Re-bake sky PMREM after sun/sky/fog TOD changes (disposes prior env RT). */
  rebakeEnvironment(): void;
  dispose(): void;
};

const SKY_MIE_COEFFICIENT = 0.0045;
const SKY_MIE_DIRECTIONAL_G = 0.82;
/** Keep under createRenderer camera.far (~200) so the dome is not clipped. */
const SKY_SCALE = 180;
/** Moon sits along the key direction from the camera (inside sky dome). */
const MOON_DISTANCE_M = 95;
const MOON_RADIUS_M = 2.4;

/**
 * Sky + sun-linked fog + sky PMREM as the only fill (no hemi/fill lights).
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
    cloudScale,
    cloudSpeed,
    cloudCoverage,
    cloudDensity,
    cloudElevation,
  } = CONFIG.atmosphere;

  const sky = new Sky();
  sky.name = 'atmosphereSky';
  sky.scale.setScalar(SKY_SCALE);

  const uniforms = sky.material.uniforms;
  const daySky = CONFIG.lights.tod.day;
  uniforms['turbidity'].value = daySky.skyTurbidity;
  uniforms['rayleigh'].value = daySky.skyRayleigh;
  uniforms['mieCoefficient'].value = SKY_MIE_COEFFICIENT;
  uniforms['mieDirectionalG'].value = SKY_MIE_DIRECTIONAL_G;
  uniforms['cloudScale'].value = cloudScale;
  uniforms['cloudSpeed'].value = cloudSpeed;
  uniforms['cloudCoverage'].value = cloudCoverage;
  uniforms['cloudDensity'].value = cloudDensity;
  uniforms['cloudElevation'].value = cloudElevation;

  const moonMat = new THREE.MeshBasicMaterial({
    color: 0xe8eef8,
    fog: false,
    depthWrite: false,
    toneMapped: false,
  });
  const moon = new THREE.Mesh(new THREE.SphereGeometry(MOON_RADIUS_M, 20, 20), moonMat);
  moon.name = 'atmosphereMoon';
  moon.visible = false;
  moon.frustumCulled = false;
  moon.renderOrder = -1;
  scene.add(moon);

  const sunDir = new THREE.Vector3();
  const moonDir = new THREE.Vector3();
  let lastCameraY = 0;
  let skyTime = 0;
  let envRT: THREE.WebGLRenderTarget | null = null;
  let celestialMode: 'sun' | 'moon' = 'sun';

  const densityForCameraY = (y: number): number => {
    const dens = CONFIG.atmosphere.fogDensity;
    if (!(hazeHeightRefM > 0) || hazeHeightMul >= 1) return dens;
    const t = THREE.MathUtils.clamp(y / hazeHeightRefM, 0, 1);
    return THREE.MathUtils.lerp(dens, dens * hazeHeightMul, t);
  };

  const syncSunSkyFog = (cameraY: number): void => {
    sunDir.copy(sun.position).sub(sun.target.position);
    if (sunDir.lengthSq() < 1e-8) {
      sunDir.set(18, 32, 20);
    }
    uniforms['sunPosition'].value.copy(sunDir);
    syncAtmosphereFog(scene, sun, densityForCameraY(cameraY));
  };

  const placeMoon = (camera: THREE.Camera): void => {
    if (!moon.visible) return;
    moonDir.copy(sun.position).sub(sun.target.position);
    if (moonDir.lengthSq() < 1e-8) moonDir.set(0.3, 0.9, 0.2);
    else moonDir.normalize();
    moon.position.copy(camera.position).addScaledVector(moonDir, MOON_DISTANCE_M);
  };

  const bakeEnvironment = (): void => {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new THREE.Scene();
    const showSun = uniforms['showSunDisc'];
    const prevShow = showSun?.value ?? 1;
    if (showSun) showSun.value = 0;
    const moonWasVisible = moon.visible;
    moon.visible = false;
    syncSunSkyFog(lastCameraY);
    const wasInScene = sky.parent === scene;
    if (wasInScene) scene.remove(sky);
    envScene.add(sky);
    const next = pmrem.fromScene(envScene, 0.04);
    envScene.remove(sky);
    scene.add(sky);
    if (showSun) showSun.value = prevShow;
    moon.visible = moonWasVisible;
    if (envRT) envRT.dispose();
    envRT = next;
    scene.environment = envRT.texture;
    scene.environmentIntensity = CONFIG.atmosphere.environmentIntensity;
    pmrem.dispose();
  };

  bakeEnvironment();

  sky.onBeforeRender = (_renderer, _scene, camera) => {
    sky.position.copy(camera.position);
    lastCameraY = camera.position.y;
    syncSunSkyFog(lastCameraY);
    placeMoon(camera);
  };

  syncSunSkyFog(0);

  return {
    update(dt: number): void {
      skyTime += dt;
      uniforms['time'].value = skyTime;
      syncSunSkyFog(lastCameraY);
    },
    setSkyParams(turbidity: number, rayleigh: number): void {
      uniforms['turbidity'].value = turbidity;
      uniforms['rayleigh'].value = rayleigh;
    },
    setCelestialMode(mode: 'sun' | 'moon'): void {
      celestialMode = mode;
      const showSun = uniforms['showSunDisc'];
      if (mode === 'moon') {
        if (showSun) showSun.value = 0;
        moon.visible = true;
      } else {
        if (showSun) showSun.value = 1;
        moon.visible = false;
      }
    },
    rebakeEnvironment(): void {
      bakeEnvironment();
      // Re-assert disc mode after bake (bake forces showSunDisc off mid-pass).
      const showSun = uniforms['showSunDisc'];
      if (celestialMode === 'moon') {
        if (showSun) showSun.value = 0;
        moon.visible = true;
      } else {
        if (showSun) showSun.value = 1;
        moon.visible = false;
      }
    },
    dispose(): void {
      sky.onBeforeRender = () => {};
      scene.remove(sky);
      scene.remove(moon);
      sky.geometry.dispose();
      sky.material.dispose();
      moon.geometry.dispose();
      moonMat.dispose();
      envRT?.dispose();
      envRT = null;
      scene.environment = null;
      scene.fog = null;
      scene.background = null;
    },
  };
}
