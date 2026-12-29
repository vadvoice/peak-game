/**
 * Squad ally one-shots: order ack tick, swing, struck grunt, down thud, recovered chime, join arpeggio.
 * Procedural WebAudio on pooled voices, no clips. Tunables: ALLY_SFX in @peak/game-config AudioConfig.
 * Hero, hostile and bow/staff cues stay in sfx.ts / hostileSfx.ts / spiritSfx.ts.
 */

import { ALLY_SFX as A } from '@peak/game-config';
import { getAudioContext, resumeAudio } from './context';
import { acquireVoice, setVoiceGain, type Voice, type VoiceBus } from './voices';
import { probe } from './layeredSfx';

let noise: AudioBuffer | null = null;
let noiseOwner: BaseAudioContext | null = null;
let lastAckAt = -Infinity;

function jitter(): number {
  return 1 + (Math.random() * 2 - 1) * A.pitchJitter;
}

/** One white-noise buffer per AudioContext, made on first use. */
function noiseBuffer(ac: AudioContext): AudioBuffer {
  if (noise && noiseOwner === ac) return noise;
  const len = Math.floor(ac.sampleRate * A.noiseSec);
  const buf = ac.createBuffer(1, len, ac.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  noise = buf;
  noiseOwner = ac;
  return buf;
}

/** A pooled voice, or null when audio is not running yet or the bus is full. */
function claim(bus: VoiceBus): { ac: AudioContext; voice: Voice } | null {
  const ac = getAudioContext();
  resumeAudio();
  // A source started while suspended never ends, so its voice would stay busy until a gesture.
  if (ac.state !== 'running') return null;
  const voice = acquireVoice(bus);
  return voice ? { ac, voice } : null;
}

/** Peak then linear fade to silence over `sec`, starting at `t`. */
function shape(voice: Voice, t: number, peak: number, sec: number): void {
  setVoiceGain(voice.gain, peak);
  voice.gain.gain.setValueAtTime(peak, t);
  voice.gain.gain.linearRampToValueAtTime(0, t + sec);
}

/** Frees the voice and disconnects the chain once the source ends. */
function finish(voice: Voice, src: AudioScheduledSourceNode, t: number, sec: number, ...nodes: AudioNode[]): void {
  src.onended = () => {
    voice.busy = false;
    src.disconnect();
    for (const n of nodes) n.disconnect();
  };
  src.start(t);
  src.stop(t + sec);
}

/** Oscillator glide on a pooled voice. `at` delays the note (seconds from now). */
function tone(bus: VoiceBus, type: OscillatorType, f0: number, f1: number, sec: number, peak: number, at = 0): void {
  const c = claim(bus);
  if (!c) return;
  const t = c.ac.currentTime + at;
  const osc = c.ac.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(f0, t);
  if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(f1, t + sec);
  shape(c.voice, t, peak, sec);
  osc.connect(c.voice.gain);
  finish(c.voice, osc, t, sec);
}

/** Noise through a bandpass that sweeps f0 → f1 on a pooled voice. */
function swoosh(bus: VoiceBus, f0: number, f1: number, sec: number, peak: number, q: number): void {
  const c = claim(bus);
  if (!c) return;
  const t = c.ac.currentTime;
  const src = c.ac.createBufferSource();
  src.buffer = noiseBuffer(c.ac);
  const bp = c.ac.createBiquadFilter();
  bp.type = 'bandpass';
  bp.Q.value = q;
  bp.frequency.setValueAtTime(f0, t);
  bp.frequency.exponentialRampToValueAtTime(f1, t + sec);
  shape(c.voice, t, peak, sec);
  src.connect(bp).connect(c.voice.gain);
  finish(c.voice, src, t, sec, bp);
}

/** Soft tick when one ally takes an order. Throttled: a squad hop plays one tick, not four. */
export function playAllyAck(): void {
  const ac = getAudioContext();
  if (ac.currentTime - lastAckAt < A.ackGapSec) return;
  lastAckAt = ac.currentTime;
  const j = jitter();
  tone('ui', 'triangle', A.ackHz[0] * j, A.ackHz[1] * j, A.ackSec, A.ackGain);
}

/** Ally blade or fist swing. Distinct from the hero's swing whoosh in sfx.ts. */
export function playAllySwing(): void {
  probe('allySwing');
  const j = jitter();
  swoosh('combat', A.swingHz[0] * j, A.swingHz[1] * j, A.swingSec, A.swingGain, A.swingQ);
}

/** Ally takes a hit: grunt plus breath. */
export function playAllyHurt(): void {
  probe('allyHurt');
  const j = jitter();
  tone('combat', 'sawtooth', A.hurtHz[0] * j, A.hurtHz[1] * j, A.hurtSec, A.hurtGain);
  swoosh('combat', 900 * j, 400 * j, A.hurtSec, A.hurtNoiseGain, 2);
}

/** Ally falls: thud and a short rumble. */
export function playAllyDown(): void {
  probe('allyDown');
  const j = jitter();
  tone('combat', 'sine', A.downHz[0] * j, A.downHz[1] * j, A.downSec, A.downGain);
  swoosh('combat', 500 * j, 120 * j, A.downSec, A.downRumbleGain, 0.8);
}

/** Ally back on their feet: two rising notes. */
export function playAllyRecovered(): void {
  const j = jitter();
  tone('ui', 'triangle', A.recoverHz[0] * j, A.recoverHz[0] * j, A.recoverNoteSec, A.recoverGain);
  tone('ui', 'triangle', A.recoverHz[1] * j, A.recoverHz[1] * j, A.recoverNoteSec, A.recoverGain, A.recoverGapSec);
}

/** Ally joins the party: three-note arpeggio. */
export function playAllyJoin(): void {
  const j = jitter();
  for (let i = 0; i < A.joinHz.length; i++) {
    const hz = A.joinHz[i]! * j;
    tone('ui', 'triangle', hz, hz, A.joinNoteSec, A.joinGain, i * A.joinGapSec);
  }
}
