/**
 * Hostile archetype SFX — paths under /audio/sfx/hostile/ (CC0; graceful skip if missing).
 * Does not use hero whoosh / impact / windup pools in apps/game/public/audio/sfx/.
 */

import type { HostileArchetype } from '@peak/game-config';
import { pitch, playFromPool, preloadExtraSfx } from './sfx';

const WHOOSH_LIGHT = [
  'hostile_whoosh_light_01',
  'hostile_whoosh_light_02',
] as const;
const WHOOSH_HEAVY = [
  'hostile_whoosh_heavy_01',
  'hostile_whoosh_heavy_02',
] as const;
const IMPACT_SHIELD = [
  'hostile_impact_shield_01',
  'hostile_impact_shield_02',
] as const;
const IMPACT_ARMOR = [
  'hostile_impact_armor_01',
  'hostile_impact_armor_02',
] as const;
const BLOCK = ['hostile_block_01', 'hostile_block_02'] as const;
const WINDUP_LIGHT = [
  'hostile_windup_telegraph_01',
  'hostile_windup_telegraph_02',
] as const;
const WINDUP_HEAVY = [
  'hostile_windup_heavy_01',
  'hostile_windup_heavy_02',
] as const;
const HURT = ['hostile_hurt_grunt_01', 'hostile_hurt_grunt_02'] as const;
const DEATH = ['hostile_death_fall_01', 'hostile_death_fall_02'] as const;
const ALERT_STUB = ['hostile_alert_stub_01'] as const;

const PRELOAD: Array<readonly [string, string]> = [
  ['hostile_whoosh_light_01', '/audio/sfx/hostile/whoosh_light_01.mp3'],
  ['hostile_whoosh_light_02', '/audio/sfx/hostile/whoosh_light_02.mp3'],
  ['hostile_whoosh_heavy_01', '/audio/sfx/hostile/whoosh_heavy_01.mp3'],
  ['hostile_whoosh_heavy_02', '/audio/sfx/hostile/whoosh_heavy_02.mp3'],
  ['hostile_impact_shield_01', '/audio/sfx/hostile/impact_shield_01.mp3'],
  ['hostile_impact_shield_02', '/audio/sfx/hostile/impact_shield_02.mp3'],
  ['hostile_impact_armor_01', '/audio/sfx/hostile/impact_armor_01.mp3'],
  ['hostile_impact_armor_02', '/audio/sfx/hostile/impact_armor_02.mp3'],
  ['hostile_block_01', '/audio/sfx/hostile/block_01.mp3'],
  ['hostile_block_02', '/audio/sfx/hostile/block_02.mp3'],
  ['hostile_windup_telegraph_01', '/audio/sfx/hostile/windup_telegraph_01.mp3'],
  ['hostile_windup_telegraph_02', '/audio/sfx/hostile/windup_telegraph_02.mp3'],
  ['hostile_windup_heavy_01', '/audio/sfx/hostile/windup_heavy_01.mp3'],
  ['hostile_windup_heavy_02', '/audio/sfx/hostile/windup_heavy_02.mp3'],
  ['hostile_hurt_grunt_01', '/audio/sfx/hostile/hurt_grunt_01.mp3'],
  ['hostile_hurt_grunt_02', '/audio/sfx/hostile/hurt_grunt_02.mp3'],
  ['hostile_death_fall_01', '/audio/sfx/hostile/death_fall_01.mp3'],
  ['hostile_death_fall_02', '/audio/sfx/hostile/death_fall_02.mp3'],
  ['hostile_alert_stub_01', '/audio/sfx/hostile/alert_stub_01.mp3'],
];

let loadStarted = false;

export function preloadHostileSfx(): void {
  if (loadStarted) return;
  loadStarted = true;
  preloadExtraSfx(PRELOAD);
}

function whooshPool(archetype: HostileArchetype): readonly string[] {
  return archetype === 'twoHandBrute' ? WHOOSH_HEAVY : WHOOSH_LIGHT;
}

function windupPool(archetype: HostileArchetype): readonly string[] {
  return archetype === 'twoHandBrute' ? WINDUP_HEAVY : WINDUP_LIGHT;
}

function whooshRate(archetype: HostileArchetype): number {
  if (archetype === 'lightRaider') return pitch() * 1.12;
  if (archetype === 'twoHandBrute') return pitch() * 0.88;
  return pitch();
}

function windupRate(archetype: HostileArchetype): number {
  if (archetype === 'lightRaider') return pitch() * 1.08;
  if (archetype === 'twoHandBrute') return pitch() * 0.82;
  return pitch() * 0.95;
}

export function playHostileSwingWhoosh(archetype: HostileArchetype): void {
  playFromPool(
    [...whooshPool(archetype)],
    { gain: archetype === 'twoHandBrute' ? 0.34 : 0.3, playbackRate: whooshRate(archetype) },
    `hostile-whoosh-${archetype}`,
  );
}

export function playHostileWindupTelegraph(archetype: HostileArchetype): void {
  playFromPool(
    [...windupPool(archetype)],
    { gain: 0.26, playbackRate: windupRate(archetype) },
    `hostile-windup-${archetype}`,
  );
}

export function playHostileMeleeImpact(
  archetype: HostileArchetype,
  opts?: { blocked?: boolean },
): void {
  if (opts?.blocked && archetype === 'shieldGuard') {
    if (
      playFromPool([...BLOCK], { gain: 0.36, playbackRate: pitch() }, 'hostile-block')
    ) {
      return;
    }
  }
  const pool =
    opts?.blocked && archetype === 'shieldGuard' ? IMPACT_SHIELD : IMPACT_ARMOR;
  const gain =
    archetype === 'twoHandBrute' ? 0.42 : archetype === 'shieldGuard' ? 0.34 : 0.32;
  playFromPool(
    [...pool],
    { gain, playbackRate: pitch() * (archetype === 'twoHandBrute' ? 0.92 : 1) },
    `hostile-impact-${archetype}`,
  );
}

export function playHostileHurtGrunt(archetype: HostileArchetype): void {
  playFromPool(
    [...HURT],
    {
      gain: archetype === 'twoHandBrute' ? 0.38 : 0.32,
      playbackRate: pitch() * (archetype === 'lightRaider' ? 1.1 : 0.96),
    },
    'hostile-hurt',
  );
}

export function playHostileDeathFall(archetype: HostileArchetype): void {
  playFromPool(
    [...DEATH],
    {
      gain: archetype === 'twoHandBrute' ? 0.44 : 0.4,
      playbackRate: pitch() * (archetype === 'lightRaider' ? 1.05 : 0.94),
    },
    'hostile-death',
  );
}

/** Short call when a duty guard spots the party (peace → alert). */
export function playHostileAlertStub(): void {
  playFromPool([...ALERT_STUB], { gain: 0.28, playbackRate: pitch() * 0.98, bus: 'voice' });
}