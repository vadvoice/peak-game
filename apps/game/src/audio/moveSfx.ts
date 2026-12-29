/**
 * Hero combat move cues: a deep effort voice with a low thud, plus a swing for weapon moves,
 * played when the move starts. The blow itself is the hit layer (hitSfx). Clips in
 * /audio/sfx/ are layered Kenney CC0 recordings (bake-audio-from-refs.sh); the move → clip map is
 * MOVE_SFX in @peak/game-config AudioConfig.
 */

import {
  DUST_SFX_GAIN,
  FLIP_MOVES,
  FLIP_SFX_GAIN,
  JUMP_SFX,
  LAND_SFX,
  WINDUP_MOVE_SFX,
  WINDUP_SFX_GAIN,
  MOVE_SFX,
  MOVE_SFX_GAIN,
  SOUND_FILES,
  type ComboMoveId,
} from '@peak/game-config';
import { pitch, playFromPool, preloadExtraSfx } from './sfx';

let loadStarted = false;
export function preloadMoveSfx(): void {
  if (loadStarted) return;
  loadStarted = true;
  preloadExtraSfx(
    Object.entries(SOUND_FILES).filter(([name]) => /^(move|land|dust|flip|jump|windup)_/.test(name)),
  );
}

/** Plays the cue for a hero move as it starts. Moves without a cue (spirit slashes) play nothing. */
export function playMoveCue(move: ComboMoveId): void {
  const clip = MOVE_SFX[move];
  if (!clip) return;
  playFromPool([clip], { gain: MOVE_SFX_GAIN, playbackRate: pitch(), bus: 'combat' });
}

/** Heavy landing thud after an air trick; louder for a harder touchdown. */
export function playLandCue(impactSpeed: number): void {
  const t = Math.min(1, Math.max(0, impactSpeed / LAND_SFX.fullSpeed));
  const scale = LAND_SFX.minScale + (1 - LAND_SFX.minScale) * t;
  playFromPool(['land_heavy_01'], { gain: LAND_SFX.gain * scale, playbackRate: pitch(), bus: 'combat' });
}

/** Dust puff on a heavy touchdown. */
export function playDustCue(): void {
  playFromPool(['dust_burst_01'], { gain: DUST_SFX_GAIN, playbackRate: pitch(), bus: 'combat' });
}

/** Flip whoosh for a 360 degree stunt move; no-op for other moves. */
export function playFlipCue(move: ComboMoveId): void {
  if (!FLIP_MOVES.includes(move)) return;
  playFromPool(['flip_01'], { gain: FLIP_SFX_GAIN, playbackRate: pitch(), bus: 'combat' });
}

/** Take-off cue for a jump; the double jump uses its own lighter clip. */
export function playJumpCue(isDoubleJump: boolean): void {
  playFromPool([isDoubleJump ? 'jump_double_01' : 'jump_01'], {
    gain: isDoubleJump ? JUMP_SFX.doubleGain : JUMP_SFX.gain,
    playbackRate: pitch(),
    bus: 'combat',
  });
}

/** Weapon windup layer on move start (saber draw or axe cloth and creak); moves without one play nothing. */
export function playMoveWindupCue(move: ComboMoveId): void {
  const clips = WINDUP_MOVE_SFX[move];
  if (!clips) return;
  playFromPool(clips, { gain: WINDUP_SFX_GAIN, playbackRate: pitch(), bus: 'combat' }, `windup-${move}`);
}
