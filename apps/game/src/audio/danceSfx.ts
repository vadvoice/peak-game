/**
 * Ritual-dance sounds: a quiet hum while dancing, a tick per right step, a fanfare chord on completion,
 * a buzz on a wrong step and a close tick on leaving. The skill wheel's own sounds (open, hover tick,
 * pick chime) are exported as plain functions. Procedural WebAudio on the ui bus.
 * Tunables: SKILL_WHEEL_TUNING.audio.
 * Existing skill sounds are not repeated here: horn plays playHorn when its gesture lands,
 * beacon's kindling already plays playOrderAck (help/helpFeedback.ts), and revenge's summon swell
 * plays from feel/revengeFx.ts.
 */

import { SKILL_WHEEL_TUNING, type SkillWheelId } from '@peak/game-config';
import type { DanceEvents } from '../ui/skillDance';
import { getAudioContext, getBus, resumeAudio } from './context';
import { playFromPool, playSpellCast } from './sfx';
import { acquireVoice, setVoiceGain } from './voices';

const A = SKILL_WHEEL_TUNING.audio;
const BUS = 'ui';

let hum: { osc: OscillatorNode; gain: GainNode } | null = null;

/** One-shot oscillator sweep on a pooled ui voice, starting `delay` s from now. Silent if the bus is full or audio is not running. */
function tone(type: OscillatorType, f0: number, f1: number, sec: number, peak: number, delay = 0): void {
  const ac = getAudioContext();
  resumeAudio();
  // A source started while suspended never ends, so its voice would stay busy until a gesture.
  if (ac.state !== 'running') return;
  const voice = acquireVoice(BUS);
  if (!voice) return;
  const t = ac.currentTime + delay;
  const osc = ac.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(f0, t);
  osc.frequency.exponentialRampToValueAtTime(f1, t + sec);
  setVoiceGain(voice.gain, peak);
  voice.gain.gain.setValueAtTime(peak, t);
  voice.gain.gain.linearRampToValueAtTime(0, t + sec);
  osc.connect(voice.gain);
  osc.onended = () => {
    voice.busy = false;
    osc.disconnect();
  };
  osc.start(t);
  osc.stop(t + sec);
}

function startHum(): void {
  if (hum) return;
  const ac = getAudioContext();
  resumeAudio();
  if (ac.state !== 'running') return;
  const t = ac.currentTime;
  const gain = ac.createGain();
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(A.humGain, t + A.humFadeSec);
  const osc = ac.createOscillator();
  osc.frequency.value = A.humHz;
  osc.connect(gain).connect(getBus(BUS));
  osc.start(t);
  hum = { osc, gain };
}

/** Fades the hum out, then the node stops and disconnects itself. */
function stopHum(): void {
  if (!hum) return;
  const { osc, gain } = hum;
  hum = null;
  const t = getAudioContext().currentTime;
  gain.gain.cancelScheduledValues(t);
  gain.gain.setValueAtTime(gain.gain.value, t);
  gain.gain.linearRampToValueAtTime(0, t + A.humFadeSec);
  osc.stop(t + A.humFadeSec);
  osc.onended = () => {
    osc.disconnect();
    gain.disconnect();
  };
}

/** Ring open (appearance): a pure cinematic sub drop, deep pitch falling and sustaining. */
export function playWheelOpen(): void {
  playFromPool(['ui_wheel_appear_01'], { gain: A.wheelOpenClipGain, bus: 'ui' }, 'wheel-open');
}

/** Hover moved onto a new slice. */
export function playWheelTick(): void {
  tone('sine', A.wheelTickHz, A.wheelTickHz, A.wheelTickSec, A.wheelTickGain);
}

/** Pick: a two-note chime as the chosen slice bounces out, with a sub drop reveal under it. */
export function playWheelPick(): void {
  playFromPool(['ui_reveal_sub_01'], { gain: A.pickClipGain, bus: 'ui' }, 'wheel-reveal');
  tone('sine', A.wheelPickHz[0], A.wheelPickHz[0], A.wheelPickSec, A.wheelPickGain);
  tone('sine', A.wheelPickHz[1], A.wheelPickHz[1], A.wheelPickSec, A.wheelPickGain, A.wheelPickGapSec);
}

/** Dance complete: a stacked fanfare chord, notes entering one after another. */
function playFanfare(): void {
  A.fanfareHz.forEach((hz, i) => {
    tone('triangle', hz, hz, A.fanfareSec, A.fanfareGain, i * A.fanfareStaggerSec);
  });
}

/** Per-skill addition on top of the fanfare. Horn and beacon already sound on their own. */
function fireCue(id: SkillWheelId): void {
  if (id === 'revenge') playSpellCast();
}

export function createDanceSfx(): { events: DanceEvents; dispose(): void } {
  let live = true;

  const events: DanceEvents = {
    onStart: () => {
      if (!live) return;
      tone('sine', A.openHz[0], A.openHz[1], A.openSec, A.openGain);
      startHum();
    },
    onStep: (step, index) => {
      if (!live) return;
      const hz = A.tickHz[Math.min(index, A.tickHz.length - 1)] * A.tickStepMul[step];
      tone('sine', hz, hz, A.tickSec, A.tickGain);
    },
    onComplete: (id) => {
      if (!live) return;
      stopHum();
      playFanfare();
      playFromPool(['sfx_spell_success_slowmo_01'], { gain: A.completeClipGain, bus: 'ui' }, 'spell-success');
      fireCue(id);
    },
    onMiss: (progress) => {
      if (!live) return;
      // The hum keeps running: the dance starts over.
      const mul = progress > 0 ? A.failProgressMul : 1;
      tone('sawtooth', A.wrongHz, A.wrongHz, A.wrongSec * mul, A.wrongGain * mul);
    },
    onCancel: () => {
      if (!live) return;
      stopHum();
      tone('triangle', A.cancelHz[0], A.cancelHz[1], A.cancelSec, A.cancelGain);
    },
  };

  return {
    events,
    dispose() {
      live = false;
      if (hum) {
        hum.osc.stop();
        hum.osc.disconnect();
        hum.gain.disconnect();
        hum = null;
      }
    },
  };
}
