/**
 * Hero cues that had no sound: the second wind (stamina back past the recover mark). Procedural
 * WebAudio on a pooled sfx voice, no clip. Tunables: HERO_SFX in @peak/game-config AudioConfig.
 */

import { HERO_SFX } from '@peak/game-config';
import { getAudioContext, resumeAudio } from './context';
import { acquireVoice, setVoiceGain } from './voices';

const W = HERO_SFX.secondWind;

/** One sine-ish note on a pooled sfx voice. Silent if the bus is full or audio is not running. */
function note(hz: number, delaySec: number, sec: number, peak: number): void {
  const ac = getAudioContext();
  resumeAudio();
  if (ac.state !== 'running') return;
  const voice = acquireVoice('sfx');
  if (!voice) return;
  const t = ac.currentTime + delaySec;
  const osc = ac.createOscillator();
  osc.type = 'triangle';
  osc.frequency.value = hz;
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

/** Rising two-note chime when stamina recovers past the mark. */
export function playSecondWind(): void {
  note(W.hz, 0, W.noteSec, W.gain);
  note(W.hz * W.fifthRatio, W.delaySec, W.noteSec, W.gain);
}
