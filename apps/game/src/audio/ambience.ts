import { getAudioContext, getBus, resumeAudio } from './context';

const CROSSFADE_SEC = 1.2;
const BED_GAIN = 0.85;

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

const URLS: Record<Exclude<AmbId, 'none'>, string> = {
  forest_steppe: '/audio/ambience/amb_forest_steppe_a.mp3',
  fort_approach: '/audio/ambience/amb_fort_approach_a.mp3',
  // amb.dnipro / overlook beds: add URL only when the mp3 ships (soft-fail load).
};

const buffers = new Map<string, AudioBuffer>();
let loadStarted = false;
let activeId: AmbId = 'none';
let bedGain: GainNode | null = null;
let currentSrc: AudioBufferSourceNode | null = null;
let fadeTimer: ReturnType<typeof setTimeout> | null = null;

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
}

function ensureBedGain(): GainNode {
  if (!bedGain) {
    bedGain = getAudioContext().createGain();
    bedGain.gain.value = 0;
    bedGain.connect(getBus('ambience'));
  }
  return bedGain;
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
