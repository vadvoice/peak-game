/**
 * Hostile melee SFX. Swings and wind-ups reuse the hero's root clips (Kenney), with a per-archetype
 * pitch so light and brute read apart. Blocks and death falls are Kenney clips under sfx/hostile/.
 * Pain grunts and the alert call are external CC0 recordings (Kenney has no voices).
 * Clip names, levels and pitch per archetype live in @peak/game-config AudioConfig (HOSTILE_SFX).
 */

import {
  HOSTILE_ALERT,
  HOSTILE_BLOCK,
  HOSTILE_CLASH,
  HOSTILE_DRAW,
  HOSTILE_FALL_SUB,
  HOSTILE_ALERT_CRY,
  HOSTILE_CRY_CHANCE,
  HOSTILE_SFX,
  SOUND_FILES,
  type HostileArchetype,
  type HostileArchetypeSfx,
  type SoundPool,
} from '@peak/game-config';
import { duck } from './duck';
import { pitch, playFromPool, preloadExtraSfx } from './sfx';
import type { VoiceBus } from './voices';

let loadStarted = false;

export function preloadHostileSfx(): void {
  if (loadStarted) return;
  loadStarted = true;
  preloadExtraSfx(Object.entries(SOUND_FILES).filter(([name]) => name.startsWith('hostile_')));
}

function play(pool: SoundPool, poolKey: string, bus: VoiceBus = 'hostile'): void {
  playFromPool(pool.clips, { gain: pool.gain, playbackRate: pitch() * pool.rate, bus }, poolKey);
}

function sfxOf(archetype: HostileArchetype): HostileArchetypeSfx {
  return HOSTILE_SFX[archetype];
}

/** A finisher (`heavy`) is the same whoosh pool, heavier and lower. */
export function playHostileSwingWhoosh(archetype: HostileArchetype, heavy = false): void {
  const pool = sfxOf(archetype).whoosh;
  if (heavy) play({ ...pool, gain: pool.gain * 1.6, rate: pool.rate * 0.8 }, `hostile-heavy-${archetype}`);
  else play(pool, `hostile-whoosh-${archetype}`);
}

/** Some swings shout a battle cry on top of the whoosh (chance per swing, not every one). */
export function playHostileBattleCry(archetype: HostileArchetype): void {
  if (Math.random() >= HOSTILE_CRY_CHANCE) return;
  play(sfxOf(archetype).cry, `hostile-cry-${archetype}`);
}

/** A guard spotted the hero: one shout, quieter with distance, rate-limited so a pack does not stack. */
let lastAlertCryMs = -Infinity;
export function playHostileAlertCry(archetype: HostileArchetype, distM: number): void {
  const now = performance.now();
  if (now - lastAlertCryMs < HOSTILE_ALERT_CRY.cooldownSec * 1000) return;
  const span = HOSTILE_ALERT_CRY.hearM - HOSTILE_ALERT_CRY.nearM;
  const fall = 1 - (distM - HOSTILE_ALERT_CRY.nearM) / span;
  const falloff = Math.min(1, Math.max(0, fall));
  if (falloff <= 0) return;
  lastAlertCryMs = now;
  const pool = sfxOf(archetype).cry;
  play({ ...pool, gain: pool.gain * falloff }, `hostile-alert-cry-`);
  play({ ...HOSTILE_DRAW, gain: HOSTILE_DRAW.gain * falloff }, 'hostile-draw');
}

export function playHostileWindupTelegraph(archetype: HostileArchetype): void {
  const { windup, windupSub } = sfxOf(archetype);
  play(windup, `hostile-windup-${archetype}`);
  if (windupSub) play(windupSub, `hostile-windup-sub-${archetype}`);
}

/** A shield or guard blocked the blow. Unblocked hits use the shared hit layer (audio/hitSfx). */
export function playHostileBlock(): void {
  play(HOSTILE_BLOCK, 'hostile-block');
}

/** Steel meets steel on a blocked blow. */
export function playHostileClash(): void {
  play(HOSTILE_CLASH, 'hostile-clash');
}

export function playHostileHurtGrunt(archetype: HostileArchetype): void {
  play(sfxOf(archetype).hurt, `hostile-hurt-${archetype}`);
}

export function playHostileDeathFall(archetype: HostileArchetype): void {
  play(sfxOf(archetype).death, `hostile-death-${archetype}`);
  play(HOSTILE_FALL_SUB, 'hostile-fall-sub');
}

/** Short call when a duty guard spots the party (peace → alert). */
export function playHostileAlertStub(): void {
  duck('voice');
  play(HOSTILE_ALERT, 'hostile-alert', 'voice');
}
