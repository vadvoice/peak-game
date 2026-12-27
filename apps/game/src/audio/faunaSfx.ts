/**
 * Fauna atmosphere one-shots — alert / return only (no combat or death).
 * Paths: /audio/sfx/fauna/ — forest vs hub livestock bands per CONFIG.fauna.
 */

import type { FaunaBand } from '@peak/game-config';
import { playFromPool, preloadExtraSfx } from './sfx';

const FOREST_ALERT = ['fauna_forest_alert_01', 'fauna_forest_alert_02'] as const;
const FOREST_RETURN = ['fauna_forest_return_01', 'fauna_forest_return_02'] as const;
const HUB_ALERT = ['fauna_hub_alert_01', 'fauna_hub_alert_02'] as const;
const HUB_RETURN = ['fauna_hub_return_01', 'fauna_hub_return_02'] as const;

const PRELOAD: Array<[string, string]> = [
  ['fauna_forest_alert_01', '/audio/sfx/fauna/forest_alert_01.mp3'],
  ['fauna_forest_alert_02', '/audio/sfx/fauna/forest_alert_02.mp3'],
  ['fauna_forest_return_01', '/audio/sfx/fauna/forest_return_01.mp3'],
  ['fauna_forest_return_02', '/audio/sfx/fauna/forest_return_02.mp3'],
  ['fauna_hub_alert_01', '/audio/sfx/fauna/hub_alert_01.mp3'],
  ['fauna_hub_alert_02', '/audio/sfx/fauna/hub_alert_02.mp3'],
  ['fauna_hub_return_01', '/audio/sfx/fauna/hub_return_01.mp3'],
  ['fauna_hub_return_02', '/audio/sfx/fauna/hub_return_02.mp3'],
];

let loadStarted = false;
const MAX_FAUNA_VOICES = 2;
/** Wall-clock end time (s) of each live fauna voice; expired slots are reused by time check, no timers. */
const voiceEndSec: number[] = [];
const VOICE_HOLD_SEC = 0.9;
const DEBOUNCE_SEC = 1.4;

const lastGlobalPlay = { t: 0 };

export function preloadFaunaSfx(): void {
  if (loadStarted) return;
  loadStarted = true;
  preloadExtraSfx(PRELOAD);
}

function distanceGain(distM: number): number {
  const near = 6;
  const far = 22;
  if (distM <= near) return 0.28;
  if (distM >= far) return 0.08;
  const u = (distM - near) / (far - near);
  return 0.28 - u * 0.2;
}

function tryFaunaPlay(
  names: readonly string[],
  gain: number,
  poolKey: string,
  nowSec: number,
): void {
  if (nowSec - lastGlobalPlay.t < DEBOUNCE_SEC) return;
  let live = 0;
  for (const end of voiceEndSec) if (end > nowSec) live += 1;
  if (live >= MAX_FAUNA_VOICES) return;
  const ok = playFromPool(
    names,
    { gain, playbackRate: 0.94 + Math.random() * 0.12, bus: 'ambience' },
    poolKey,
  );
  if (!ok) return;
  lastGlobalPlay.t = nowSec;
  const end = nowSec + VOICE_HOLD_SEC;
  const free = voiceEndSec.findIndex((t) => t <= nowSec);
  if (free >= 0) voiceEndSec[free] = end;
  else voiceEndSec.push(end);
}

export type FaunaAudioPhase = 'idle' | 'walk' | 'eat' | 'alert' | 'flee' | 'return';

/** Call when a single animal's behaviour phase changes (debounced + poly-capped). */
export function onFaunaPhaseChange(
  band: FaunaBand,
  prev: FaunaAudioPhase,
  next: FaunaAudioPhase,
  distToPlayerM: number,
): void {
  if (prev === next) return;
  const nowSec = performance.now() / 1000;
  const gain = distanceGain(distToPlayerM);
  if (next === 'alert') {
    const pool = band === 'forest' ? FOREST_ALERT : HUB_ALERT;
    tryFaunaPlay(pool, gain, `fauna-alert-${band}`, nowSec);
  } else if (next === 'return' && (prev === 'flee' || prev === 'alert')) {
    const pool = band === 'forest' ? FOREST_RETURN : HUB_RETURN;
    tryFaunaPlay(pool, gain * 0.85, `fauna-return-${band}`, nowSec);
  }
}