/**
 * Body-hit sound layer for every melee connect (hero, ally, hostile). Clips in
 * /audio/sfx/hit/ are baked from Kenney CC0 by scripts/bake-hit-sfx-from-kenney.sh,
 * so the sound starts on the contact frame.
 */

import { COMBAT_TUNING } from '@peak/game-config';
import { pitch, playFromPool, preloadExtraSfx } from './sfx';

export type HitTier = keyof typeof COMBAT_TUNING.juice.hitSfxGain;

const BLUNT = ['hit_blunt_01', 'hit_blunt_02', 'hit_blunt_03'] as const;
const BLADE_FLESH = ['hit_blade_flesh_01', 'hit_blade_flesh_02'] as const;
const BLADE_ARMOR = ['hit_blade_armor_01', 'hit_blade_armor_02', 'hit_blade_armor_03'] as const;
const WOOD = ['hit_wood_01', 'hit_wood_02', 'hit_wood_03'] as const;

const FILES: Array<readonly [string, string]> = [
  ...[...BLUNT, ...BLADE_FLESH, ...BLADE_ARMOR, ...WOOD].map(
    (n) => [n, `/audio/sfx/hit/${n}.mp3`] as const,
  ),
];

let loadStarted = false;
export function preloadHitSfx(): void {
  if (loadStarted) return;
  loadStarted = true;
  preloadExtraSfx(FILES);
}

/**
 * One blow's sound. `blow` picks the material pool (kick thud or steel cut), `armored` swaps
 * flesh for plate. Pitch jitter keeps a crowd from sounding like one sample.
 */
/** A crowd swing lands on several bodies in one frame; one sound per material per window. */
const CROWD_WINDOW_MS = 40;
const lastAt = new Map<string, number>();

function crowdAllows(key: string): boolean {
  const now = performance.now();
  if (now - (lastAt.get(key) ?? -Infinity) < CROWD_WINDOW_MS) return false;
  lastAt.set(key, now);
  return true;
}

export function playHitBody(
  blow: 'blade' | 'blunt',
  tier: HitTier,
  armored: boolean,
): void {
  const key = `${blow}-${armored ? 'a' : 'f'}`;
  if (!crowdAllows(key)) return;
  const pool =
    blow === 'blunt' ? BLUNT : armored ? BLADE_ARMOR : BLADE_FLESH;
  playFromPool(
    [...pool],
    { gain: COMBAT_TUNING.juice.hitSfxGain[tier], playbackRate: pitch() },
    `hit-${key}`,
  );
}

export function playHitWood(tier: HitTier): void {
  if (!crowdAllows('wood')) return;
  playFromPool([...WOOD], { gain: COMBAT_TUNING.juice.hitSfxGain[tier] * 0.6, playbackRate: pitch() }, 'hit-wood');
}
