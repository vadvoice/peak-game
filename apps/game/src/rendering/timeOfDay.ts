import * as THREE from 'three';
import { CONFIG, type TimeOfDayId } from '@peak/game-config';
import type { Atmosphere } from './atmosphere';
import type { GameComposer } from './createComposer';
import type { ForestAir } from './forestAir';
import { syncSun } from './lights';

export type TimeOfDayContext = {
  scene: THREE.Scene;
  sun: THREE.DirectionalLight;
  renderer: THREE.WebGLRenderer;
  atmosphere: Atmosphere;
  composer: GameComposer;
  forestAir: ForestAir;
  /** Current player/follow target for shadow frustum after angle change. */
  sunTarget: THREE.Vector3;
};

let currentTod: TimeOfDayId = 'day';

export function getTimeOfDay(): TimeOfDayId {
  return currentTod;
}

/**
 * Copy preset → live CONFIG.lights / atmosphere, then push to sun / sky / fog / post / shafts.
 */
export function applyTimeOfDay(id: TimeOfDayId, ctx: TimeOfDayContext): void {
  const p = CONFIG.lights.tod[id];
  const L = CONFIG.lights;
  const A = CONFIG.atmosphere;

  L.sunColor = p.sunColor;
  L.sunIntensity = p.sunIntensity;
  L.toneMappingExposure = p.toneMappingExposure;
  L.sunElevationDeg = p.sunElevationDeg;
  L.sunAzimuthDeg = p.sunAzimuthDeg;
  L.shadowTint = p.shadowTint;
  L.shadowTintAmount = p.shadowTintAmount;
  L.highlightTintAmount = p.highlightTintAmount;
  L.bloomThreshold = p.bloomThreshold;
  L.bloomStrength = p.bloomStrength;
  L.bloomRadius = p.bloomRadius;
  L.shaftOpacity = p.shaftOpacity;
  L.sunScreenRayIntensity = p.sunScreenRayIntensity;

  A.fogColor = p.fogColor;
  A.fogDensity = p.fogDensity;
  A.environmentIntensity = p.environmentIntensity;

  ctx.sun.color.set(p.sunColor);
  ctx.sun.intensity = p.sunIntensity;
  syncSun(ctx.sun, ctx.sunTarget);

  ctx.atmosphere.setSkyParams(p.skyTurbidity, p.skyRayleigh);
  ctx.atmosphere.setCelestialMode(id === 'night' ? 'moon' : 'sun');
  ctx.atmosphere.rebakeEnvironment();

  ctx.renderer.toneMappingExposure = p.toneMappingExposure;
  ctx.composer.applyLightsGrade();
  // Night zeros shafts + motes; day restores shaft opacity / amber dust.
  ctx.forestAir.setTod(p.shaftOpacity, p.sunColor);

  currentTod = id;
}

export function toggleTimeOfDay(ctx: TimeOfDayContext): TimeOfDayId {
  const next: TimeOfDayId = currentTod === 'day' ? 'night' : 'day';
  applyTimeOfDay(next, ctx);
  return next;
}
