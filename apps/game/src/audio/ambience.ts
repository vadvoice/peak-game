import { CONFIG } from '@peak/game-config';
import { getAudioContext, getBus, resumeAudio } from './context';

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

const URLS: Record<Exclude<AmbId, 'none'>, string> = {
  forest_steppe: '/audio/ambience/amb_forest_steppe_a.mp3',
  fort_approach: '/audio/ambience/amb_fort_approach_a.mp3',
};

const DNIRO_URL = '/audio/ambience/amb_dnipro_a.mp3';
const RIVER_BED_GAIN = 0.38;

const OVERLAY_URLS: Record<Exclude<OverlayId, 'none'>, string> = {
  hub_village: '/audio/ambience/amb_hub_village_a.mp3',
  camp: '/audio/ambience/amb_camp_a.mp3',
};

const buffers = new Map<string, AudioBuffer>();
let loadStarted = false;
let activeId: AmbId = 'none';
let activeOverlay: OverlayId = 'none';
let bedGain: GainNode | null = null;
let overlayGain: GainNode | null = null;
let currentSrc: AudioBufferSourceNode | null = null;
let overlaySrc: AudioBufferSourceNode | null = null;
let fadeTimer: ReturnType<typeof setTimeout> | null = null;
let overlayFadeTimer: ReturnType<typeof setTimeout> | null = null;
let riverGain: GainNode | null = null;
let riverSrc: AudioBufferSourceNode | null = null;
let riverTarget = 0;

async function tryLoad(key: string, url: string): Promise<void> {
  try {
    const res = await fetch(url);
    if (!res.ok) return;
    const ac = getAudioContext();
    const raw = await res.arrayBuffer();
    const buf = await ac.decodeAudioData(raw.slice(0));
    buffers.set(key, buf);
  } catch {
    // missing asset — no bed
  }
}

export function preloadAmbience(): void {
  if (loadStarted) return;
  loadStarted = true;
  for (const [key, url] of Object.entries(URLS)) {
    void tryLoad(key, url);
  }
  for (const [key, url] of Object.entries(OVERLAY_URLS)) {
    void tryLoad(`overlay_${key}`, url);
  }
  void tryLoad('dnipro', DNIRO_URL);
}

function ensureBedGain(): GainNode {
  if (!bedGain) {
    bedGain = getAudioContext().createGain();
    bedGain.gain.value = 0;
    bedGain.connect(getBus('ambience'));
  }
  return bedGain;
}

function ensureOverlayGain(): GainNode {
  if (!overlayGain) {
    overlayGain = getAudioContext().createGain();
    overlayGain.gain.value = 0;
    overlayGain.connect(getBus('ambience'));
  }
  return overlayGain;
}

function stopCurrent(immediate: boolean): void {
  const src = currentSrc;
  if (!src) return;
  currentSrc = null;
  try {
    if (immediate) {
      src.stop();
    } else {
      src.stop(getAudioContext().currentTime + CROSSFADE_SEC);
    }
  } catch {
    // already stopped
  }
}

function stopOverlay(immediate: boolean): void {
  const src = overlaySrc;
  if (!src) return;
  overlaySrc = null;
  try {
    if (immediate) {
      src.stop();
    } else {
      src.stop(getAudioContext().currentTime + OVERLAY_FADE_SEC);
    }
  } catch {
    // already stopped
  }
}

function startLoop(id: Exclude<AmbId, 'none'>): void {
  const buf = buffers.get(id);
  if (!buf) return;
  const ac = getAudioContext();
  resumeAudio();
  const gain = ensureBedGain();
  const src = ac.createBufferSource();
  src.buffer = buf;
  src.loop = true;
  src.connect(gain);
  src.start();
  currentSrc = src;
}

function ensureRiverGain(): GainNode {
  if (!riverGain) {
    riverGain = getAudioContext().createGain();
    riverGain.gain.value = 0;
    riverGain.connect(getBus('ambience'));
  }
  return riverGain;
}

function stopRiver(immediate: boolean): void {
  const src = riverSrc;
  if (!src) return;
  riverSrc = null;
  try {
    if (immediate) {
      src.stop();
    } else {
      src.stop(getAudioContext().currentTime + CROSSFADE_SEC);
    }
  } catch {
    // already stopped
  }
}

function startRiverLoop(): void {
  const buf = buffers.get('dnipro');
  if (!buf) return;
  const ac = getAudioContext();
  resumeAudio();
  const gain = ensureRiverGain();
  const src = ac.createBufferSource();
  src.buffer = buf;
  src.loop = true;
  src.connect(gain);
  src.start();
  riverSrc = src;
}

/**
 * Crossfade amb.dnipro under the region bed while in the river band.
 * Hub / camp overlays stay on their own bus node — not ducked by this layer.
 */
export function setRiverAmbienceBlend(target: number): void {
  const t = Math.max(0, Math.min(1, target));
  if (Math.abs(t - riverTarget) < 0.02) return;
  riverTarget = t;
  const ac = getAudioContext();
  const gain = ensureRiverGain();
  const now = ac.currentTime;
  if (t > 0.02 && !riverSrc) startRiverLoop();
  gain.gain.cancelScheduledValues(now);
  gain.gain.setValueAtTime(gain.gain.value, now);
  gain.gain.linearRampToValueAtTime(t * RIVER_BED_GAIN, now + CROSSFADE_SEC);
  if (t <= 0.02) {
    stopRiver(false);
  }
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

function startOverlayLoop(id: Exclude<OverlayId, 'none'>): void {
  const buf = buffers.get(`overlay_${id}`);
  if (!buf) return;
  const ac = getAudioContext();
  resumeAudio();
  const gain = ensureOverlayGain();
  const src = ac.createBufferSource();
  src.buffer = buf;
  src.loop = true;
  src.connect(gain);
  src.start();
  overlaySrc = src;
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
  if (id === activeId) return;
  activeId = id;
  const ac = getAudioContext();
  const gain = ensureBedGain();
  const now = ac.currentTime;

  if (fadeTimer) {
    clearTimeout(fadeTimer);
    fadeTimer = null;
  }

  gain.gain.cancelScheduledValues(now);
  gain.gain.setValueAtTime(gain.gain.value, now);

  if (id === 'none') {
    gain.gain.linearRampToValueAtTime(0, now + CROSSFADE_SEC);
    stopCurrent(false);
    fadeTimer = setTimeout(() => {
      stopCurrent(true);
      fadeTimer = null;
    }, CROSSFADE_SEC * 1000);
    return;
  }

  stopCurrent(true);
  startLoop(id);
  gain.gain.linearRampToValueAtTime(BED_GAIN, now + CROSSFADE_SEC);
}

const OVERLAY_GAIN: Record<Exclude<OverlayId, 'none'>, number> = {
  hub_village: 0.48,
  camp: 0.55,
};

export function setAmbienceOverlay(id: OverlayId): void {
  if (id === activeOverlay) return;
  activeOverlay = id;
  const ac = getAudioContext();
  const gain = ensureOverlayGain();
  const now = ac.currentTime;

  if (overlayFadeTimer) {
    clearTimeout(overlayFadeTimer);
    overlayFadeTimer = null;
  }

  gain.gain.cancelScheduledValues(now);
  gain.gain.setValueAtTime(gain.gain.value, now);

  if (id === 'none') {
    gain.gain.linearRampToValueAtTime(0, now + OVERLAY_FADE_SEC);
    stopOverlay(false);
    overlayFadeTimer = setTimeout(() => {
      stopOverlay(true);
      overlayFadeTimer = null;
    }, OVERLAY_FADE_SEC * 1000);
    return;
  }

  stopOverlay(true);
  startOverlayLoop(id);
  gain.gain.linearRampToValueAtTime(OVERLAY_GAIN[id], now + OVERLAY_FADE_SEC);
}