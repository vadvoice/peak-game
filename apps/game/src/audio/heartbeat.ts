/**
 * Hero heartbeat: a looped bed on the ambience layer while HP is low. Driven from the HUD's HP setter
 * (called on every HP change and regen tick). Gain and threshold live in AudioConfig HEARTBEAT.
 * The clip itself speeds up from slow to frantic; the loop restarts at slow, so the pace resets each cycle.
 */

import { HEARTBEAT } from '@peak/game-config';
import { preloadExtraSfx } from './sfx';
import { createLoopLayer } from './loopLayer';

const CLIP = 'sfx_hero_heartbeat_01';
const layer = createLoopLayer('ambience', HEARTBEAT.fadeSec);
let loadStarted = false;

export function setHeartbeat(on: boolean): void {
  if (!loadStarted) {
    loadStarted = true;
    preloadExtraSfx([[CLIP, '/audio/sfx/sfx_hero_heartbeat_01.mp3']]);
  }
  layer.set(on ? CLIP : null, HEARTBEAT.gain);
}
