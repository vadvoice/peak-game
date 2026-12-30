import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { CONFIG, MISSION_LIFE } from '@peak/game-config';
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

/** Soften Preetham sun halo so the disc does not white-out the upper frame. */
const SKY_MIE_COEFFICIENT = 0.0022;
const SKY_MIE_DIRECTIONAL_G = 0.68;
/** Cap Sky HDR before tonemap — keeps look-into-sun amber, not chalk. */
const SKY_HDR_CLAMP = 1.35;
/** Soft disc; full 1.0 + HDR sundisc white-outs overlooks. */
const DAY_SUN_DISC = 0.22;
/** Keep under createRenderer camera.far (~200) so the dome is not clipped. */
const SKY_SCALE = 180;
/** Soft additive corona — slightly large/close so follow-cam still catches backlight. */
const CORONA_DISTANCE_M = 72;
const CORONA_SIZE_M = 40;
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

  // Soften raw sundisc; clamp scattering so look-into-sun stays amber, not chalk.
  if (uniforms['showSunDisc']) uniforms['showSunDisc'].value = DAY_SUN_DISC;
  sky.material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      'gl_FragColor = vec4( texColor, 1.0 );',
      `texColor = min( texColor, vec3( ${SKY_HDR_CLAMP.toFixed(2)} ) );
			gl_FragColor = vec4( texColor, 1.0 );`,
    );
  };
  sky.material.needsUpdate = true;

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

  // Soft sun corona — smooth radial falloff, no screen-space smear.
  const coronaCanvas = document.createElement('canvas');
  coronaCanvas.width = 128;
  coronaCanvas.height = 128;
  {
    const ctx = coronaCanvas.getContext('2d')!;
    const g = ctx.createRadialGradient(64, 64, 1, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,255,255,0.95)');
    g.addColorStop(0.12, 'rgba(255,255,255,0.5)');
    g.addColorStop(0.4, 'rgba(255,255,255,0.14)');
    g.addColorStop(0.72, 'rgba(255,255,255,0.04)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  }
  const coronaTex = new THREE.CanvasTexture(coronaCanvas);
  coronaTex.colorSpace = THREE.SRGBColorSpace;
  const coronaMat = new THREE.MeshBasicMaterial({
    map: coronaTex,
    color: CONFIG.lights.sunColor,
    transparent: true,
    opacity: 0.68,
    depthWrite: false,
    depthTest: false,
    fog: false,
    blending: THREE.AdditiveBlending,
    toneMapped: true,
    side: THREE.DoubleSide,
  });
  const corona = new THREE.Mesh(new THREE.PlaneGeometry(CORONA_SIZE_M, CORONA_SIZE_M), coronaMat);
  corona.name = 'atmosphereSunCorona';
  corona.frustumCulled = false;
  corona.renderOrder = -2;
  scene.add(corona);

  const sunDir = new THREE.Vector3();
  const moonDir = new THREE.Vector3();
  const coronaPos = new THREE.Vector3();
  let lastCameraY = 0;
  let skyTime = 0;
  let envRT: THREE.WebGLRenderTarget | null = null;
  let celestialMode: 'sun' | 'moon' = 'sun';

  const densityForCameraY = (y: number): number => {
    const dens = CONFIG.atmosphere.fogDensity;
    const low = hazeHeightRefM > 0 ? THREE.MathUtils.clamp(y / hazeHeightRefM, 0, 1) : 1;
    let out = hazeHeightRefM > 0 && hazeHeightMul < 1 ? THREE.MathUtils.lerp(dens, dens * hazeHeightMul, low) : dens;
    // Mission mist (scene.userData.mistInHollows, set by the mission terrain): thickest low down, gone by the haze height.
    if (scene.userData.mistInHollows) out *= THREE.MathUtils.lerp(MISSION_LIFE.mist.densityMul, 1, low);
    return out;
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

  const placeCorona = (camera: THREE.Camera): void => {
    if (!corona.visible) return;
    sunDir.copy(sun.position).sub(sun.target.position);
    if (sunDir.lengthSq() < 1e-8) sunDir.set(0.3, 0.8, 0.4);
    else sunDir.normalize();
    coronaPos.copy(camera.position).addScaledVector(sunDir, CORONA_DISTANCE_M);
    corona.position.copy(coronaPos);
    corona.quaternion.copy(camera.quaternion);
    coronaMat.color.copy(sun.color);
  };

  const bakeEnvironment = (): void => {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new THREE.Scene();
    const showSun = uniforms['showSunDisc'];
    const prevShow = showSun?.value ?? 1;
    if (showSun) showSun.value = 0;
    const moonWasVisible = moon.visible;
    const coronaWasVisible = corona.visible;
    moon.visible = false;
    corona.visible = false;
    syncSunSkyFog(lastCameraY);
    const wasInScene = sky.parent === scene;
    if (wasInScene) scene.remove(sky);
    envScene.add(sky);
    const next = pmrem.fromScene(envScene, 0.04);
    envScene.remove(sky);
    scene.add(sky);
    if (showSun) showSun.value = prevShow;
    moon.visible = moonWasVisible;
    corona.visible = coronaWasVisible;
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
    placeCorona(camera);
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
        corona.visible = false;
      } else {
        if (showSun) showSun.value = DAY_SUN_DISC;
        moon.visible = false;
        corona.visible = true;
      }
    },
    rebakeEnvironment(): void {
      bakeEnvironment();
      // Re-assert disc mode after bake (bake forces showSunDisc off mid-pass).
      const showSun = uniforms['showSunDisc'];
      if (celestialMode === 'moon') {
        if (showSun) showSun.value = 0;
        moon.visible = true;
        corona.visible = false;
      } else {
        if (showSun) showSun.value = DAY_SUN_DISC;
        moon.visible = false;
        corona.visible = true;
      }
    },
    dispose(): void {
      sky.onBeforeRender = () => {};
      scene.remove(sky);
      scene.remove(moon);
      scene.remove(corona);
      sky.geometry.dispose();
      sky.material.dispose();
      moon.geometry.dispose();
      moonMat.dispose();
      corona.geometry.dispose();
      coronaMat.dispose();
      coronaTex.dispose();
      envRT?.dispose();
      envRT = null;
      scene.environment = null;
      scene.fog = null;
      scene.background = null;
    },
  };
}
