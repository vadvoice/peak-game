/** Shared Web Audio graph: buses → master → limiter → destination. Gains and limiter live in AUDIO_MIX. */

import { AUDIO_MIX, type MixBusId } from '@peak/game-config';

let ctx: AudioContext | null = null;

type BusId = MixBusId;

const buses = new Map<BusId, GainNode>();

export function getAudioContext(): AudioContext {
  if (!ctx) {
    ctx = new AudioContext();
    const master = ctx.createGain();
    master.gain.value = AUDIO_MIX.bus.master;
    const L = AUDIO_MIX.limiter;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = L.threshold;
    limiter.knee.value = L.knee;
    limiter.ratio.value = L.ratio;
    limiter.attack.value = L.attackSec;
    limiter.release.value = L.releaseSec;
    master.connect(limiter).connect(ctx.destination);
    buses.set('master', master);

    for (const id of ['sfx', 'combat', 'hostile', 'ambience', 'music', 'voice', 'ui'] as const) {
      const g = ctx.createGain();
      g.gain.value = AUDIO_MIX.bus[id];
      // combat and hostile are sub-buses of sfx, so one sfx gain ducks both.
      g.connect(id === 'combat' || id === 'hostile' ? buses.get('sfx')! : master);
      buses.set(id, g);
    }
  }
  return ctx;
}

export function getBus(id: BusId): GainNode {
  getAudioContext();
  return buses.get(id)!;
}

/** Resume after browser autoplay policy (call from gesture handlers if needed). */
export function resumeAudio(): void {
  const ac = getAudioContext();
  if (ac.state === 'suspended') void ac.resume();
}
