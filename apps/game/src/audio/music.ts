import { getAudioContext, getBus, resumeAudio } from './context';

const CROSSFADE_SEC = 1.5;
const BED_GAIN = 1;
const DUCK_GAIN = 0.35;
const DUCK_DOWN_SEC = 0.08;
const DUCK_HOLD_SEC = 0.6;
const DUCK_UP_SEC = 0.35;

type MusicId = 'hub' | 'skirmish' | 'none';

const URLS: Record<Exclude<MusicId, 'none'>, string> = {
  hub: '/audio/music/mus_hub_a.mp3',
  skirmish: '/audio/music/mus_skirmish_a.mp3',
};

const buffers = new Map<string, AudioBuffer>();
let loadStarted = false;
let activeId: MusicId = 'none';
let bedGain: GainNode | null = null;
let currentSrc: AudioBufferSourceNode | null = null;
let fadeTimer: ReturnType<typeof setTimeout> | null = null;
let duckUntil = 0;

async function tryLoad(key: string, url: string): Promise<void> {
  try {
    const res = await fetch(url);
    if (!res.ok) return;
    const ac = getAudioContext();
    const raw = await res.arrayBuffer();
    const buf = await ac.decodeAudioData(raw.slice(0));
    buffers.set(key, buf);
  } catch {
    // missing asset
  }
}

export function preloadMusic(): void {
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
    bedGain.connect(getBus('music'));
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

function startLoop(id: Exclude<MusicId, 'none'>): void {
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

export function setMusic(id: MusicId): void {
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
  const target = duckUntil > performance.now() ? BED_GAIN * DUCK_GAIN : BED_GAIN;
  gain.gain.linearRampToValueAtTime(target, now + CROSSFADE_SEC);
}

/** Tween music bed gain down ~0.35 for hold window then restore. */
export function duckMusic(_dbLinearApprox?: number): void {
  const ac = getAudioContext();
  if (activeId === 'none' || !bedGain) return;
  const now = ac.currentTime;
  const g = bedGain.gain;
  duckUntil = performance.now() + (DUCK_DOWN_SEC + DUCK_HOLD_SEC + DUCK_UP_SEC) * 1000;

  g.cancelScheduledValues(now);
  g.setValueAtTime(g.value, now);
  g.linearRampToValueAtTime(BED_GAIN * DUCK_GAIN, now + DUCK_DOWN_SEC);
  g.setValueAtTime(BED_GAIN * DUCK_GAIN, now + DUCK_DOWN_SEC + DUCK_HOLD_SEC);
  g.linearRampToValueAtTime(BED_GAIN, now + DUCK_DOWN_SEC + DUCK_HOLD_SEC + DUCK_UP_SEC);
}

export function duckMusicForSfx(): void {
  duckMusic();
}