/** Dips the music and ambience buses for a trigger, then recovers. Depths and timings live in AUDIO_MIX. */

import { AUDIO_MIX, type DuckTrigger } from '@peak/game-config';
import { getAudioContext, getBus } from './context';

export function duck(trigger: DuckTrigger): void {
  const spec = AUDIO_MIX.duck[trigger];
  const ac = getAudioContext();
  const now = ac.currentTime;
  const { downSec, holdSec, upSec } = spec;
  for (const id of ['music', 'ambience'] as const) {
    const base = AUDIO_MIX.bus[id];
    const low = base * spec[id];
    const g = getBus(id).gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(low, now + downSec);
    g.setValueAtTime(low, now + downSec + holdSec);
    g.linearRampToValueAtTime(base, now + downSec + holdSec + upSec);
  }
}
