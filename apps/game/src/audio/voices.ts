/**
 * Shared one-shot voice pools. Each bus has a fixed number of reusable gain nodes (cap per bus in
 * AUDIO_MIX). The noise chains (filter + gain) are pooled too. Only the AudioBufferSource is created
 * per play, because Web Audio sources are single-use by design.
 */

import { AUDIO_MIX, type MixBusId } from '@peak/game-config';
import { getAudioContext, getBus, resumeAudio } from './context';

export type VoiceBus = MixBusId;

const NOISE_CAP = 6;

export type Voice = {
  gain: GainNode;
  busy: boolean;
  /** Live buffer source, so a steal can stop it. Cleared when it ends. */
  src: AudioBufferSourceNode | null;
  startedAt: number;
};
export type NoiseChain = { filter: BiquadFilterNode; gain: GainNode; busy: boolean };

const pools = new Map<VoiceBus, Voice[]>();
let noisePool: NoiseChain[] | null = null;

function poolFor(bus: VoiceBus): Voice[] {
  let pool = pools.get(bus);
  if (pool) return pool;
  const ac = getAudioContext();
  const out = getBus(bus);
  pool = [];
  for (let i = 0; i < AUDIO_MIX.voiceCap[bus as keyof typeof AUDIO_MIX.voiceCap]; i++) {
    const gain = ac.createGain();
    gain.gain.value = 0;
    gain.connect(out);
    pool.push({ gain, busy: false, src: null, startedAt: 0 });
  }
  pools.set(bus, pool);
  return pool;
}

/** Free voice on `bus`. A bus listed in `stealOnFull` stops its oldest live voice when full. */
export function acquireVoice(bus: VoiceBus): Voice | null {
  const pool = poolFor(bus);
  for (const v of pool) {
    if (!v.busy) {
      v.busy = true;
      return v;
    }
  }
  if (!(AUDIO_MIX.stealOnFull as readonly string[]).includes(bus)) return null;
  let oldest = pool[0]!;
  for (const v of pool) if (v.startedAt < oldest.startedAt) oldest = v;
  const stale = oldest.src;
  oldest.src = null;
  try {
    stale?.stop();
  } catch {
    // already stopped
  }
  oldest.busy = true;
  return oldest;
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
  delaySec = 0,
): boolean {
  const ac = getAudioContext();
  resumeAudio();
  // A source started while suspended never ends, so its voice would stay busy until a gesture.
  if (ac.state !== 'running') return false;
  const voice = acquireVoice(bus);
  if (!voice) return false;
  const src = ac.createBufferSource();
  src.buffer = buf;
  src.playbackRate.value = playbackRate;
  setVoiceGain(voice.gain, gain);
  src.connect(voice.gain);
  voice.src = src;
  voice.startedAt = ac.currentTime;
  // A stolen source also fires onended; the identity check stops it freeing the new owner.
  src.onended = () => {
    if (voice.src === src) {
      voice.busy = false;
      voice.src = null;
    }
  };
  src.start(ac.currentTime + delaySec);
  return true;
}
