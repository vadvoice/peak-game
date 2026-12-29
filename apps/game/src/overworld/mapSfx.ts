/**
 * Landing-map sound: footsteps on the map surface, a distant clash near each burning front, and a
 * confirm chime when a signal is answered. Uses only the buffer store and voice pools, not the full
 * sfx module, so the landing does not pull the combat audio into its bundle.
 */

import { HIT_SURFACES, MAP_SFX, SOUND_FILES } from '@peak/game-config';
import { getBuffer, hasBuffer, loadBuffer } from '../audio/buffers';
import { playOnBus } from '../audio/voices';

// Landing hero steps: soft carpet, muffled (generated 2026-12-29). The dirt walk stays in the strip.
const FOOT = ['sfx_foot_carpet_01', 'sfx_foot_carpet_02', 'sfx_foot_carpet_03'];
const CLASH = HIT_SURFACES.bladeArmor.clips;
const CONFIRM = ['ui_confirm_01'];
const SIGNAL = ['sfx_signal_blade_01'];
const LAUNCH = ['sfx_signal_laser_01'];

const pathOf = (name: string): string =>
  (SOUND_FILES as Record<string, string>)[name] ?? `/audio/sfx/${name}.mp3`;

let loadStarted = false;
/** Start loading the few map clips (once). Safe before the first gesture: decoding waits for audio. */
export function preloadMapSfx(): void {
  if (loadStarted) return;
  loadStarted = true;
  for (const name of [...FOOT, ...CLASH, ...CONFIRM, ...SIGNAL, ...LAUNCH]) void loadBuffer(name, pathOf(name));
}

const pitch = (): number => 0.92 + Math.random() * 0.16;

/** Plays one random loaded clip from `names` on `bus`; silent until its buffer has loaded. */
function play(names: readonly string[], gain: number, rate: number, bus: 'sfx' | 'combat' | 'ui'): void {
  const loaded = names.filter((n) => hasBuffer(n));
  if (loaded.length === 0) return;
  const buf = getBuffer(loaded[Math.floor(Math.random() * loaded.length)]!);
  if (buf) playOnBus(buf, bus, gain, rate);
}

/** One footstep on the map. Running is louder than walking. */
export function playMapStep(strength: number): void {
  play(FOOT, MAP_SFX.stepGain * strength, pitch(), 'sfx');
}

/** Distant clash from a burning front; `nearness` is 0 far away, 1 on top of it. */
export function playFrontClash(nearness: number): void {
  if (nearness <= 0) return;
  play(CLASH, MAP_SFX.clashGain * nearness, pitch() * 0.85, 'combat');
}

/** A signal answered: a short confirm before the strip opens. */
export function playAnswerChime(): void {
  play(CONFIRM, MAP_SFX.confirmGain, pitch(), 'ui');
}

/** Opening a signal: an energy blade swing with a hum. */
export function playSignalOpen(): void {
  play(SIGNAL, MAP_SFX.signalGain, pitch(), 'ui');
}

/** Committing to a signal: an orbital laser roar with a sub shockwave. */
export function playSignalLaunch(): void {
  play(LAUNCH, MAP_SFX.launchGain, pitch(), 'sfx');
}

/** Per-front clash timer: a burning front clashes now and then while the hero is within clashRangeM. */
export function frontClashDelay(): number {
  return MAP_SFX.clashMinSec + Math.random() * MAP_SFX.clashJitterSec;
}

export const FRONT_CLASH_RANGE_M = MAP_SFX.clashRangeM;
