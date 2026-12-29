/**
 * Procedural hostile cues layered on top of the shipped clips in hostileSfx.ts: a block clang,
 * a windup growl and a body thud on the ground. Oscillators only, on the pooled hostile voice bus.
 * Tunables: HOSTILE_SFX_EXTRA (@peak/game-config AudioConfig).
 */

import { HOSTILE_SFX_EXTRA as X, type HostileArchetype } from '@peak/game-config';
import { getAudioContext, resumeAudio } from './context';
import { pitch } from './sfx';
import { acquireVoice, setVoiceGain } from './voices';

const BUS = 'hostile';

/**
 * Plays one synth voice on a pooled hostile voice. `build` connects its nodes to `out` and returns
 * them; the voice frees when the first one ends (all stop at the same time). Silent if the bus is full.
 */
function onVoice(
  sec: number,
  peak: number,
  build: (ac: AudioContext, t: number, out: GainNode) => AudioScheduledSourceNode[],
): void {
  const ac = getAudioContext();
  resumeAudio();
  // A source started while suspended never ends, so its voice would stay busy until a gesture.
  if (ac.state !== 'running') return;
  const voice = acquireVoice(BUS);
  if (!voice) return;
  const t = ac.currentTime;
  setVoiceGain(voice.gain, peak);
  voice.gain.gain.setValueAtTime(peak, t);
  voice.gain.gain.linearRampToValueAtTime(0, t + sec);
  const nodes = build(ac, t, voice.gain);
  nodes[0].onended = () => {
    voice.busy = false;
  };
  for (const n of nodes) {
    n.start(t);
    n.stop(t + sec);
  }
}

/** A shield or guard blocked: inharmonic metal partials ring out over the shared block clip. */
export function playHostileBlockClang(): void {
  const { partialsHz, decaySec, gain } = X.blockClang;
  const p = pitch();
  onVoice(decaySec, gain, (ac, _t, out) =>
    partialsHz.map((hz) => {
      const osc = ac.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = hz * p;
      osc.connect(out);
      return osc;
    }),
  );
}

/** Windup growl under the coil clip. Heavier archetypes growl lower, light raiders higher. */
export function playHostileWindupGrowl(archetype: HostileArchetype): void {
  const { startHz, endHz, lowpassHz, sec, gain } = X.windupGrowl;
  const mul = archetype === 'twoHandBrute' ? 0.8 : archetype === 'lightRaider' ? 1.15 : 1;
  const p = pitch() * mul;
  onVoice(sec, gain, (ac, t, out) => {
    const osc = ac.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(startHz * p, t);
    osc.frequency.exponentialRampToValueAtTime(endHz * p, t + sec);
    const lp = ac.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = lowpassHz;
    osc.connect(lp).connect(out);
    return [osc];
  });
}

/** Body hits the ground under the death fall clip. */
export function playHostileDeathThud(): void {
  const { startHz, endHz, sec, gain } = X.deathThud;
  const p = pitch();
  onVoice(sec, gain, (ac, t, out) => {
    const osc = ac.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(startHz * p, t);
    osc.frequency.exponentialRampToValueAtTime(endHz * p, t + sec);
    osc.connect(out);
    return [osc];
  });
}
