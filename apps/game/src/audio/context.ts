/** Shared Web Audio graph: master → destination; sfx / ambience / music → master. */

let ctx: AudioContext | null = null;

type BusId = 'master' | 'sfx' | 'ambience' | 'music' | 'voice' | 'ui';

const DEFAULT_BUS_GAIN: Record<BusId, number> = {
  master: 1,
  sfx: 1,
  ambience: 0.45,
  music: 0.35,
  voice: 0.72,
  ui: 0.52,
};

const buses = new Map<BusId, GainNode>();

export function getAudioContext(): AudioContext {
  if (!ctx) {
    ctx = new AudioContext();
    const master = ctx.createGain();
    master.gain.value = DEFAULT_BUS_GAIN.master;
    master.connect(ctx.destination);
    buses.set('master', master);

    for (const id of ['sfx', 'ambience', 'music', 'voice', 'ui'] as const) {
      const g = ctx.createGain();
      g.gain.value = DEFAULT_BUS_GAIN[id];
      g.connect(master);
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

export { DEFAULT_BUS_GAIN };