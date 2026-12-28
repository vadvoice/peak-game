import { CONFIG } from '@peak/game-config';
import { loadBuffer } from './buffers';
import { createLoopLayer } from './loopLayer';

const CROSSFADE_SEC = 1.2;
const BED_GAIN = 0.85;
const OVERLAY_FADE_SEC = 2;

/** South of this Z → forest/hub bed; north → fort approach. */
export const AMB_Z_FOREST = 28;
/** Soft river corridor band (still forest_steppe until amb.dnipro ships). */
export const AMB_Z_RIVER_LO = 18;
export const AMB_Z_RIVER_HI = 48;
/** Fort courtyard / gate approach marker. */
export const AMB_Z_FORT = 8;
/** Far overlook / ridge (still fort_approach until a dedicated bed exists). */
export const AMB_Z_OVERLOOK = -20;

type AmbId = 'forest_steppe' | 'fort_approach' | 'none';
type OverlayId = 'hub_village' | 'camp' | 'none';

const BED_URLS: Record<Exclude<AmbId, 'none'>, string> = {
  forest_steppe: '/audio/ambience/amb_forest_steppe_a.mp3',
  fort_approach: '/audio/ambience/amb_fort_approach_a.mp3',
};
const DNIPRO_URL = '/audio/ambience/amb_dnipro_a.mp3';
const RIVER_BED_GAIN = 0.38;
const OVERLAY_URLS: Record<Exclude<OverlayId, 'none'>, string> = {
  hub_village: '/audio/ambience/amb_hub_village_a.mp3',
  camp: '/audio/ambience/amb_camp_a.mp3',
};
const OVERLAY_GAIN: Record<Exclude<OverlayId, 'none'>, number> = {
  hub_village: 0.48,
  camp: 0.55,
};

const bedLayer = createLoopLayer('ambience', CROSSFADE_SEC);
const overlayLayer = createLoopLayer('ambience', OVERLAY_FADE_SEC);
const riverLayer = createLoopLayer('ambience', CROSSFADE_SEC);
let loadStarted = false;
let riverTarget = 0;

export function preloadAmbience(): void {
  if (loadStarted) return;
  loadStarted = true;
  for (const [id, url] of Object.entries(BED_URLS)) void loadBuffer(`amb:${id}`, url);
  for (const [id, url] of Object.entries(OVERLAY_URLS)) void loadBuffer(`amb:overlay_${id}`, url);
  void loadBuffer('amb:dnipro', DNIPRO_URL);
}

/**
 * Crossfade amb.dnipro under the region bed while in the river band.
 * Hub / camp overlays stay on their own layer — not ducked by this layer.
 */
export function setRiverAmbienceBlend(target: number): void {
  const t = Math.max(0, Math.min(1, target));
  if (Math.abs(t - riverTarget) < 0.02) return;
  riverTarget = t;
  riverLayer.set(t > 0.02 ? 'amb:dnipro' : null, t * RIVER_BED_GAIN);
}

/** Region bed + optional river blend from strip position. */
export function updateStripAmbience(x: number, z: number): void {
  setAmbience(ambienceIdForZ(z));
  setAmbienceOverlay(resolveAmbienceOverlay(x, z));
  const inRiver = inRiverAmbienceBand(z);
  const nearHub =
    resolveAmbienceOverlay(x, z) === 'hub_village' ||
    resolveAmbienceOverlay(x, z) === 'camp';
  const riverTargetBlend = inRiver && !nearHub ? 1 : inRiver ? 0.35 : 0;
  setRiverAmbienceBlend(riverTargetBlend);
}

/**
 * Resolve strip ambience from MainCharacter Z.
 * River / overlook zones are marked for future beds; today they reuse the two shipped loops.
 */
export function ambienceIdForZ(z: number): Exclude<AmbId, 'none'> {
  if (z > AMB_Z_FOREST) return 'forest_steppe';
  return 'fort_approach';
}

/** True when player is in the soft river corridor (visual band / future amb.dnipro). */
export function inRiverAmbienceBand(z: number): boolean {
  return z >= AMB_Z_RIVER_LO && z <= AMB_Z_RIVER_HI;
}

function hubOverlayForPosition(x: number, z: number): OverlayId {
  if (z < 40) return 'none';
  const hub = CONFIG.hub;
  const dx = x - hub.well.x;
  const dz = z - hub.well.z;
  if (dx * dx + dz * dz < 42 * 42) return 'hub_village';
  return 'none';
}

function campOverlayForPosition(x: number, z: number): OverlayId {
  const f = CONFIG.camp.fire;
  const dx = x - f.x;
  const dz = z - f.z;
  if (dx * dx + dz * dz < 16 * 16) return 'camp';
  return 'none';
}

export function resolveAmbienceOverlay(x: number, z: number): OverlayId {
  const camp = campOverlayForPosition(x, z);
  if (camp !== 'none') return camp;
  return hubOverlayForPosition(x, z);
}

export function setAmbience(id: AmbId): void {
  bedLayer.set(id === 'none' ? null : `amb:${id}`, BED_GAIN);
}

export function setAmbienceOverlay(id: OverlayId): void {
  overlayLayer.set(id === 'none' ? null : `amb:overlay_${id}`, id === 'none' ? 0 : OVERLAY_GAIN[id]);
}
