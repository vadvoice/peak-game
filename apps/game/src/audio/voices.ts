/**
 * Shared one-shot voice pools. Every bus has a fixed number of reusable gain nodes, and the
 * noise chains (filter + gain) are pooled too. Only the AudioBufferSource is created per play,
 * because Web Audio sources are single-use by design.
 */

import { getAudioContext, getBus, resumeAudio } from './context';

export type VoiceBus = 'sfx' | 'voice' | 'ui' | 'ambience';

/** Concurrent one-shots per bus. Above this, new plays are dropped (same as the sfx bus always did). */
const VOICE_CAP = 12;
const NOISE_CAP = 6;

export type Voice = { gain: GainNode; busy: boolean };
export type NoiseChain = { filter: BiquadFilterNode; gain: GainNode; busy: boolean };

const pools = new Map<VoiceBus, Voice[]>();
let noisePool: NoiseChain[] | null = null;

function poolFor(bus: VoiceBus): Voice[] {
  let pool = pools.get(bus);
  if (pool) return pool;
  const ac = getAudioContext();
  const out = getBus(bus);
  pool = [];
  for (let i = 0; i < VOICE_CAP; i++) {
    const gain = ac.createGain();
    gain.gain.value = 0;
    gain.connect(out);
    pool.push({ gain, busy: false });
  }
  pools.set(bus, pool);
  return pool;
}

export function acquireVoice(bus: VoiceBus): Voice | null {
  for (const v of poolFor(bus)) {
    if (!v.busy) {
      v.busy = true;
      return v;
    }
  }
  return null;
}

/** Pooled filter + gain into the sfx bus, for synthesized noise bursts. */
export function acquireNoiseChain(): NoiseChain | null {
  if (!noisePool) {
    const ac = getAudioContext();
    const out = getBus('sfx');
    noisePool = [];
    for (let i = 0; i < NOISE_CAP; i++) {
      const filter = ac.createBiquadFilter();
      const gain = ac.createGain();
      filter.connect(gain).connect(out);
      noisePool.push({ filter, gain, busy: false });
    }
  }
  for (const c of noisePool) {
    if (!c.busy) {
      c.busy = true;
      return c;
    }
  }
  return null;
}

/** Set a pooled gain to a fixed value, dropping any envelope left from a previous play. */
export function setVoiceGain(gain: GainNode, value: number): void {
  gain.gain.cancelScheduledValues(0);
  gain.gain.value = value;
}

/** Play a decoded buffer through a capped voice on `bus`. Returns false if the bus is full. */
export function playOnBus(
  buf: AudioBuffer,
  bus: VoiceBus,
  gain: number,
  playbackRate = 1,
): boolean {
  const voice = acquireVoice(bus);
  if (!voice) return false;
  const ac = getAudioContext();
  resumeAudio();
  const src = ac.createBufferSource();
  src.buffer = buf;
  src.playbackRate.value = playbackRate;
  setVoiceGain(voice.gain, gain);
  src.connect(voice.gain);
  src.onended = () => {
    voice.busy = false;
  };
  src.start();
  return true;
}
