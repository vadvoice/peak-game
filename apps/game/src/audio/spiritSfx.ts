/**
 * Revenge spirit sound, synthesized in WebAudio (no sample, so no asset-manifest row).
 * Summon: a sub swell and wind build through the taunt raise. Blood lands: a boom and a crack,
 * then the spirit rises under a choir-like pad and rising wind for `riseSec`. A hit during the summon
 * fades the swell out. The slam (plant ends) thuds, each spirit swing and footfall get a low layer,
 * the recall sinks, and the cooldown clearing rings a chime.
 * Durations come from COMBAT_TUNING so the sound tracks the visual timing.
 */

import { COMBAT_TUNING } from '@peak/game-config';
import { getAudioContext, resumeAudio } from './context';
import { pitch, playFromPool } from './sfx';
import { acquireNoiseChain, acquireVoice, setVoiceGain, type NoiseChain, type Voice } from './voices';

let noiseBuf: AudioBuffer | null = null;

/** One-second white noise, built once (same as cannonAudio's buffer). */
function noise(ac: AudioContext): AudioBuffer {
  if (!noiseBuf) {
    noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  return noiseBuf;
}

/** Oscillator that sweeps f0→f1 with a fast attack and exponential release, on a pooled sfx voice. */
function sweep(type: OscillatorType, f0: number, f1: number, durSec: number, peak: number, attackSec: number): Voice | null {
  const voice = acquireVoice('sfx');
  if (!voice) return null;
  const ac = getAudioContext();
  resumeAudio();
  const t = ac.currentTime;
  const osc = ac.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(f0, t);
  osc.frequency.exponentialRampToValueAtTime(f1, t + durSec);
  setVoiceGain(voice.gain, 0.0001);
  voice.gain.gain.exponentialRampToValueAtTime(peak, t + attackSec);
  voice.gain.gain.exponentialRampToValueAtTime(0.0001, t + durSec);
  osc.connect(voice.gain);
  osc.onended = () => {
    voice.busy = false;
  };
  osc.start(t);
  osc.stop(t + durSec + 0.02);
  return voice;
}

/** Filtered noise whose filter frequency sweeps f0→f1 over durSec, shaped by an envelope. */
function noiseSwell(
  chain: NoiseChain,
  type: BiquadFilterType,
  f0: number,
  f1: number,
  durSec: number,
  peak: number,
  attackSec: number,
): void {
  const ac = getAudioContext();
  resumeAudio();
  const t = ac.currentTime;
  chain.filter.type = type;
  chain.filter.Q.value = 1;
  chain.filter.frequency.cancelScheduledValues(t);
  chain.filter.frequency.setValueAtTime(f0, t);
  chain.filter.frequency.exponentialRampToValueAtTime(f1, t + durSec);
  const g = chain.gain.gain;
  g.cancelScheduledValues(0);
  g.setValueAtTime(0.0001, t);
  g.exponentialRampToValueAtTime(peak, t + attackSec);
  g.exponentialRampToValueAtTime(0.0001, t + durSec);
  const src = ac.createBufferSource();
  src.buffer = noise(ac);
  src.loop = true; // the buffer is 1 s; loop so the swell lasts its full envelope
  src.connect(chain.filter);
  src.onended = () => {
    chain.busy = false;
  };
  src.start(t);
  src.stop(t + durSec + 0.02);
}

/** Detuned sawtooth stack (D2, A2, D3) through a lowpass that opens as the spirit rises. */
function choirPad(durSec: number, peak: number): void {
  const chain = acquireNoiseChain();
  if (!chain) return;
  const ac = getAudioContext();
  resumeAudio();
  const t = ac.currentTime;
  chain.filter.type = 'lowpass';
  chain.filter.Q.value = 2;
  chain.filter.frequency.cancelScheduledValues(t);
  chain.filter.frequency.setValueAtTime(350, t);
  chain.filter.frequency.exponentialRampToValueAtTime(2200, t + durSec);
  const g = chain.gain.gain;
  g.cancelScheduledValues(0);
  g.setValueAtTime(0.0001, t);
  g.exponentialRampToValueAtTime(peak, t + 0.6);
  g.setValueAtTime(peak, t + durSec - 0.8);
  g.exponentialRampToValueAtTime(0.0001, t + durSec);
  const freqs = [73.42, 73.9, 110, 146.83];
  freqs.forEach((f, i) => {
    const o = ac.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = f;
    o.connect(chain.filter);
    if (i === 0) {
      o.onended = () => {
        chain.busy = false;
      };
    }
    o.start(t);
    o.stop(t + durSec + 0.02);
  });
}

/** Summon swell handles, kept so a cancel can fade them. Valid only until `summonEndAt`. */
let summonVoice: Voice | null = null;
let summonChain: NoiseChain | null = null;
let summonEndAt = 0;

/** Summon start: a sub swell and wind build through the taunt raise. */
export function playSpiritSummon(): void {
  const sec = COMBAT_TUNING.revenge.summonSec;
  summonVoice = sweep('sine', 48, 96, sec, 0.45, 0.8);
  summonChain = acquireNoiseChain();
  if (summonChain) noiseSwell(summonChain, 'bandpass', 220, 900, sec, 0.16, 1.2);
  summonEndAt = getAudioContext().currentTime + sec;
}

/** Summon cut short by a hit: fade the swell out over ~0.15 s instead of letting it run. */
export function cancelSpiritSummon(): void {
  const ac = getAudioContext();
  const t = ac.currentTime;
  if (t < summonEndAt) {
    for (const node of [summonVoice?.gain, summonChain?.gain]) {
      if (!node) continue;
      node.gain.cancelScheduledValues(t);
      node.gain.setTargetAtTime(0.0001, t, 0.05);
    }
  }
  summonVoice = null;
  summonChain = null;
}

/** Where the finale clip's impact sits (s into the file): its reversed swell builds up to it. */
const SPIRIT_FINALE_IMPACT_SEC = 1.5;

/** Blood lands: a boom and a crack, then the spirit rises under the pad and rising wind. The finale's impact lands as the rise completes. */
export function playSpiritEmerge(): void {
  const rise = COMBAT_TUNING.revengeSpirit.riseSec;
  sweep('sine', 110, 36, 1.4, 0.8, 0.02);
  const crack = acquireNoiseChain();
  if (crack) noiseSwell(crack, 'highpass', 3000, 1200, 0.3, 0.4, 0.005);
  const wind = acquireNoiseChain();
  if (wind) noiseSwell(wind, 'bandpass', 400, 3500, rise + 0.6, 0.22, 1.0);
  choirPad(rise + 0.6, 0.12);
  playFromPool(['sfx_spirit_finale_01'], { gain: 0.7, bus: 'sfx', delaySec: Math.max(0, rise - SPIRIT_FINALE_IMPACT_SEC) }, 'spirit-finale');
}

/** Slam (plant ends, saber comes down): a sub thud with a debris crack and a low rumble tail. */
export function playSpiritSlam(): void {
  sweep('sine', 80 * pitch(), 30, 1.1, 0.9, 0.01);
  const crack = acquireNoiseChain();
  if (crack) noiseSwell(crack, 'lowpass', 900, 200, 0.6, 0.5, 0.01);
}

/** Each spirit swing that lands: a heavy body under the hero's saber layer. */
export function playSpiritStrike(): void {
  sweep('sine', 120 * pitch(), 45, 0.35, 0.6, 0.005);
  const body = acquireNoiseChain();
  if (body) noiseSwell(body, 'bandpass', 1800, 700, 0.25, 0.35, 0.003);
}

/** A walking foot lands: a short low thump with grit. */
export function playSpiritStep(): void {
  sweep('sine', 90 * pitch(), 40, 0.22, 0.45, 0.004);
  const grit = acquireNoiseChain();
  if (grit) noiseSwell(grit, 'lowpass', 700, 300, 0.14, 0.2, 0.003);
}

/** Recall: the spirit sinks over its fade, a falling tone and wind drain away. The hero's startled gasp marks the change back. */
export function playSpiritRecall(): void {
  const sec = COMBAT_TUNING.revengeSpirit.fadeSec;
  sweep('sine', 260, 70, sec, 0.3, 0.05);
  const wind = acquireNoiseChain();
  if (wind) noiseSwell(wind, 'lowpass', 2000, 200, sec, 0.15, 0.1);
  playFromPool(['sfx_spirit_gasp_01'], { gain: 0.6, bus: 'sfx' }, 'spirit-gasp');
}

/** Armed and off cooldown: a short rising fifth, so the player knows the spirit can be summoned. */
export function playRevengeReady(): void {
  sweep('triangle', 330, 660, 0.35, 0.18, 0.02);
  sweep('sine', 495, 990, 0.35, 0.1, 0.02);
}
