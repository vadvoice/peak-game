/**
 * Landing map: a distant signal calls. A humpback song loops while the hero is within SIGNAL_CALL.hearM
 * of any signal, louder the closer it gets. Uses the ambience layer; gain and range live in AudioConfig.
 */

import { SIGNAL_CALL } from '@peak/game-config';
import { createLoopLayer } from '../audio/loopLayer';
import { loadBuffer } from '../audio/buffers';

const CLIP = 'sfx_signal_whale_loop_01';
const layer = createLoopLayer('ambience', SIGNAL_CALL.fadeSec);
let loadStarted = false;

/** `distance` is the metres to the nearest signal, or null when there is none. */
export function updateSignalCall(distance: number | null): void {
  if (!loadStarted) {
    loadStarted = true;
    void loadBuffer(CLIP, '/audio/sfx/sfx_signal_whale_loop_01.mp3');
  }
  if (distance === null || distance >= SIGNAL_CALL.hearM) {
    layer.set(null, 0);
    return;
  }
  const fall = 1 - distance / SIGNAL_CALL.hearM;
  layer.set(CLIP, SIGNAL_CALL.gain * fall);
}
