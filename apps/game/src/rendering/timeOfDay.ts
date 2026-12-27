import * as THREE from 'three';
import { CONFIG, type TimeOfDayId } from '@peak/game-config';
import type { Atmosphere } from './atmosphere';
import type { GameComposer } from './createComposer';
import type { ForestAir } from './forestAir';
import { syncSun } from './lights';
import { setWarmRimStrength } from './warmRim';

export type TimeOfDayContext = {
  scene: THREE.Scene;
  sun: THREE.DirectionalLight;
  renderer: THREE.WebGLRenderer;
  atmosphere: Atmosphere;
  composer: GameComposer;
  /** Only the strip has forest shafts and motes. */
  forestAir?: ForestAir;
  /** Current player/follow target for shadow frustum after angle change. */
  sunTarget: THREE.Vector3;
};

let currentTod: TimeOfDayId = 'day';

export function getTimeOfDay(): TimeOfDayId {
  return currentTod;
}

/**
 * Push the live CONFIG.lights / CONFIG.atmosphere values to sun, sky, env, post and shafts.
 * Does not read presets for those values, so slider edits stick. Sky turbidity and
 * rayleigh are not live config; they come from the current time-of-day preset.
 */
export function applyLighting(ctx: TimeOfDayContext): void {
  const L = CONFIG.lights;
  const preset = CONFIG.lights.tod[currentTod];

  ctx.sun.color.set(L.sunColor);
  ctx.sun.intensity = L.sunIntensity;
  syncSun(ctx.sun, ctx.sunTarget);

  ctx.atmosphere.setSkyParams(preset.skyTurbidity, preset.skyRayleigh);
  ctx.atmosphere.setCelestialMode(currentTod === 'night' ? 'moon' : 'sun');
  ctx.atmosphere.rebakeEnvironment();

  ctx.renderer.toneMappingExposure = L.toneMappingExposure;
  ctx.composer.applyLightsGrade();
  setWarmRimStrength(L.characterRimStrength);
  // Night zeros shafts + motes; day restores shaft opacity / amber dust.
  ctx.forestAir?.setTod(L.shaftOpacity, L.sunColor);
}

/**
 * Copy preset → live CONFIG.lights / atmosphere, then push to the scene.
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
  L.characterRimStrength = p.characterRimStrength;
  L.lanternPoolStrength = p.lanternPoolStrength;
  L.contrastAmount = p.contrastAmount;

  A.fogColor = p.fogColor;
  A.fogDensity = p.fogDensity;
  A.environmentIntensity = p.environmentIntensity;

  currentTod = id;
  applyLighting(ctx);
}

export function toggleTimeOfDay(ctx: TimeOfDayContext): TimeOfDayId {
  const next: TimeOfDayId = currentTod === 'day' ? 'night' : 'day';
  applyTimeOfDay(next, ctx);
  return next;
}
