/**
 * Diving Eagle sounds: one cue per strike stage, fired once at the stage's start. Existing clips
 * where they fit; the circle screech, fold build and dive whistle are synthesized on the sfx bus.
 * Tunables: EAGLE_TUNING.audio (gains linear, Hz sweeps, times in s).
 */

import { EAGLE_TUNING } from '@peak/game-config';
import { getAudioContext, resumeAudio } from './context';
import { playFromPool, pitch } from './sfx';
import { acquireVoice, setVoiceGain } from './voices';

export type EagleStage = 'cast' | 'approach' | 'circle' | 'climb' | 'fold' | 'dive' | 'impact';

const A = EAGLE_TUNING.audio;
const T = EAGLE_TUNING.strike;

const CAST_POOL = ['sfx_cast_01', 'sfx_cast_02'] as const;
const WHOOSH_POOL = ['whoosh_a', 'whoosh_b', 'whoosh_c'] as const;
const IMPACT_POOL = ['impact_a', 'impact_b', 'impact_c'] as const;
const BLAST_POOL = ['sfx_keg_blast_01', 'sfx_keg_blast_02'] as const;
const CRACK_POOL = ['sfx_prop_break_01', 'sfx_prop_break_02', 'sfx_prop_break_03'] as const;

/** One oscillator sweep f0→f1 on a pooled sfx voice, starting `delaySec` from now. Silent when the bus is full or audio is not running. */
function sweep(
  type: OscillatorType,
  f0: number,
  f1: number,
  durSec: number,
  peak: number,
  attackSec: number,
  delaySec = 0,
): void {
  if (typeof AudioContext === 'undefined') return; // no Web Audio (headless or old browser): stay silent
  const ac = getAudioContext();
  resumeAudio();
  // A source started while suspended never ends, so its voice would stay busy until a gesture.
  if (ac.state !== 'running') return;
  const voice = acquireVoice('sfx');
  if (!voice) return;
  const t = ac.currentTime + delaySec;
  const osc = ac.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(f0, t);
  osc.frequency.exponentialRampToValueAtTime(f1, t + durSec);
  setVoiceGain(voice.gain, 0.0001);
  voice.gain.gain.setValueAtTime(0.0001, t);
  voice.gain.gain.exponentialRampToValueAtTime(peak, t + attackSec);
  voice.gain.gain.exponentialRampToValueAtTime(0.0001, t + durSec);
  osc.connect(voice.gain);
  osc.onended = () => {
    voice.busy = false;
    osc.disconnect();
  };
  osc.start(t);
  osc.stop(t + durSec + 0.02);
}

export function playEagleStage(stage: EagleStage): void {
  switch (stage) {
    case 'cast':
      playFromPool(CAST_POOL, { gain: A.castGain, playbackRate: pitch() });
      return;
    case 'approach':
      // Slow, heavy wing air: the whoosh pool pitched down.
      playFromPool(WHOOSH_POOL, { gain: A.approachGain, playbackRate: pitch() * 0.7 });
      return;
    case 'circle':
      // Two-chirp screech that catches the hero's attention.
      sweep('triangle', A.screechHz[0], A.screechHz[1], A.screechSec, A.circleGain, 0.02);
      sweep('triangle', A.screechHz[1], A.screechHz[0], A.screechSec, A.circleGain, 0.02, A.screechSec + 0.08);
      return;
    case 'climb':
      // Air rush: the whoosh pool pitched up.
      playFromPool(WHOOSH_POOL, { gain: A.climbGain, playbackRate: pitch() * 1.4 });
      return;
    case 'fold':
      // Tonal build as the wings lock into the trident; rises over the fold.
      sweep('sine', A.foldHz[0], A.foldHz[1], T.foldSec, A.foldGain, 0.05);
      return;
    case 'dive':
      // Falling whistle that rises toward impact: lasts the whole dive, so it ends on the blast.
      sweep('sine', A.diveHz[0], A.diveHz[1], T.diveSec, A.diveGain, 0.05);
      playFromPool(WHOOSH_POOL, { gain: A.diveGain * 0.6, playbackRate: pitch() * 1.1 });
      return;
    case 'impact':
      playFromPool(BLAST_POOL, { gain: A.impactGain, playbackRate: pitch() * 0.9 }, 'eagle-blast');
      playFromPool(IMPACT_POOL, { gain: A.impactThumpGain, playbackRate: pitch() * 0.6 }, 'eagle-thump');
      playFromPool(CRACK_POOL, { gain: A.impactCrackGain, playbackRate: pitch() * 1.4 }, 'eagle-crack');
      return;
  }
}
