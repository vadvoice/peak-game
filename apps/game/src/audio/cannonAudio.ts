/**
 * Cannon one-shots: sampled cues from /audio/sfx/cannon_*.mp3 (CC0, Kenney), plus WebAudio
 * noise for the fuse hiss and wheel rumble. Reuses the sfx pool helpers; no per-frame allocation.
 */

import type { CannonEvent } from '../lab/destruction/cannonContract';
import { getAudioContext, resumeAudio } from './context';
import { pitch, playFromPool, preloadExtraSfx } from './sfx';
import { acquireNoiseChain } from './voices';

// Mutable so playFromPool gets a ready array; no spread per event.
const BOOM: string[] = ['cannon_boom_01', 'cannon_boom_02'];
const LOAD: string[] = ['cannon_load_thud_01'];
const RAM: string[] = ['cannon_ram_01'];
const CLACK: string[] = ['cannon_pickup_clack_01'];
const CARRY: string[] = ['cannon_carry_01'];
const IMPACT: string[] = ['cannon_impact_thud_01'];

/** Wheel retrigger distance (m). Presentation-only tuning, not a gameplay value. */
const ROLL_STEP_M = 0.5;

let loadStarted = false;
let noiseBuf: AudioBuffer | null = null;
let rollAccumM = 0;

export function preloadCannonAudio(): void {
  if (loadStarted) return;
  loadStarted = true;
  preloadExtraSfx([
    ['cannon_boom_01', '/audio/sfx/cannon_boom_01.mp3'],
    ['cannon_boom_02', '/audio/sfx/cannon_boom_02.mp3'],
    ['cannon_load_thud_01', '/audio/sfx/cannon_load_thud_01.mp3'],
    ['cannon_ram_01', '/audio/sfx/cannon_ram_01.mp3'],
    ['cannon_pickup_clack_01', '/audio/sfx/cannon_pickup_clack_01.mp3'],
    ['cannon_carry_01', '/audio/sfx/sfx_cannon_carry_01.mp3'],
    ['cannon_impact_thud_01', '/audio/sfx/cannon_impact_thud_01.mp3'],
  ]);
}

/** One-second white noise, built once and reused by every synthesized burst. */
function noise(ac: AudioContext): AudioBuffer {
  if (!noiseBuf) {
    noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  return noiseBuf;
}

/** Filtered noise with a short exponential envelope. Random start offset avoids identical repeats. */
function noiseBurst(
  filter: BiquadFilterType,
  freq: number,
  durSec: number,
  peak: number,
  attackSec: number,
): void {
  const chain = acquireNoiseChain();
  if (!chain) return;
  const ac = getAudioContext();
  resumeAudio();
  const t = ac.currentTime;
  const src = ac.createBufferSource();
  src.buffer = noise(ac);
  chain.filter.type = filter;
  chain.filter.frequency.value = freq;
  const g = chain.gain.gain;
  g.cancelScheduledValues(0);
  g.setValueAtTime(0.0001, t);
  g.exponentialRampToValueAtTime(peak, t + attackSec);
  g.exponentialRampToValueAtTime(0.0001, t + durSec);
  src.connect(chain.filter);
  src.onended = () => {
    chain.busy = false;
  };
  src.start(t, Math.random() * 0.8);
  src.stop(t + durSec + 0.02);
}

export function playCannonEvent(ev: CannonEvent): void {
  switch (ev.kind) {
    case 'pickup':
      playFromPool(CARRY, { gain: 0.35, playbackRate: pitch() }, 'cannon-carry');
      return;
    case 'putBack':
      playFromPool(CLACK, { gain: 0.28, playbackRate: pitch() * 0.8 }, 'cannon-clack');
      return;
    case 'loaded':
      playFromPool(LOAD, { gain: 0.4, playbackRate: pitch() }, 'cannon-load');
      return;
    case 'ram':
      playFromPool(RAM, { gain: 0.4, playbackRate: pitch() }, 'cannon-ram');
      return;
    case 'fuseLit':
      // Hiss: high-passed noise, fades out over the burn.
      noiseBurst('highpass', 4000, 0.9, 0.1, 0.05);
      return;
    case 'fire':
      // Gunpowder blast (bake in scripts/bake-audio-from-refs.sh); near full speed so the tail stays short.
      playFromPool(BOOM, { gain: 0.75, playbackRate: pitch() * 0.9 }, 'cannon-boom');
      return;
    case 'roll':
      rollAccumM += ev.distM;
      if (rollAccumM < ROLL_STEP_M) return;
      rollAccumM = 0;
      // Wheel rumble: low-passed noise, retriggered per ROLL_STEP_M of travel.
      noiseBurst('lowpass', 220, 0.22, 0.25, 0.03);
      return;
    case 'pierce':
      // Short wood crack: the thud sample pitched up and quiet.
      playFromPool(IMPACT, { gain: 0.3, playbackRate: pitch() * 1.5 }, 'cannon-pierce');
      return;
    case 'burst':
      // Layered heavy boom: gunpowder blast, low thud, then a noise tail.
      playFromPool(BOOM, { gain: 0.9, playbackRate: pitch() * 0.9 }, 'cannon-boom');
      playFromPool(IMPACT, { gain: 0.45, playbackRate: pitch() * 0.6 }, 'cannon-impact');
      noiseBurst('lowpass', 300, 1.1, 0.35, 0.01);
      return;
    case 'detent':
      // 3 ms click from white noise.
      noiseBurst('highpass', 3500, 0.003, 0.25, 0.0005);
      return;
  }
}
