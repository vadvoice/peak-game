/**
 * A looping bed on one bus. `set(name, gain)` crossfades to a new loop, and the old one fades out
 * on its own source and gain. A loop whose file is still loading starts when it arrives, if still wanted.
 */

import { bufferSettled, getBuffer, hasBuffer } from './buffers';
import { getAudioContext, getBus, resumeAudio } from './context';

type LoopBus = 'music' | 'ambience';
type Loop = { name: string; src: AudioBufferSourceNode; gain: GainNode };

export type LoopLayer = {
  /** `name` is a loaded buffer name, or null to fade out. `gain` is the layer's level before the bus. */
  set(name: string | null, gain: number): void;
};

/** Gain changes smaller than this are ignored, so per-frame callers do not restart ramps. */
const GAIN_EPS = 1e-3;

export function createLoopLayer(bus: LoopBus, fadeSec: number): LoopLayer {
  let wantedName: string | null = null;
  let wantedGain = 0;
  let current: Loop | null = null;

  function rampTo(g: AudioParam, value: number, now: number): void {
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(value, now + fadeSec);
  }

  function retire(loop: Loop, now: number): void {
    rampTo(loop.gain.gain, 0, now);
    loop.src.stop(now + fadeSec + 0.05);
    loop.src.onended = () => loop.gain.disconnect();
  }

  function fadeIn(name: string): void {
    const ac = getAudioContext();
    resumeAudio();
    const now = ac.currentTime;
    const gain = ac.createGain();
    gain.gain.value = 0;
    gain.connect(getBus(bus));
    const src = ac.createBufferSource();
    src.buffer = getBuffer(name)!;
    src.loop = true;
    src.connect(gain);
    src.start();
    current = { name, src, gain };
    rampTo(gain.gain, wantedGain, now);
  }

  return {
    set(name, gain) {
      if (name === wantedName) {
        if (Math.abs(gain - wantedGain) < GAIN_EPS) return;
        wantedGain = gain;
        if (current) rampTo(current.gain.gain, gain, getAudioContext().currentTime);
        return;
      }
      wantedName = name;
      wantedGain = gain;
      const now = getAudioContext().currentTime;
      if (current) {
        retire(current, now);
        current = null;
      }
      if (!name) return;
      if (hasBuffer(name)) {
        fadeIn(name);
        return;
      }
      void bufferSettled(name).then(() => {
        if (wantedName === name && !current && hasBuffer(name)) fadeIn(name);
      });
    },
  };
}
