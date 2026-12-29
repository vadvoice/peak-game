/**
 * Body-hit sound layer for every melee connect (hero, ally, hostile). Clips in
 * /audio/sfx/hit/ are baked from Kenney CC0 by scripts/bake-audio-from-refs.sh, so the sound
 * starts on the contact frame. Which clips a surface uses, and its level, live in
 * @peak/game-config AudioConfig (HIT_SURFACES, SOUND_FILES).
 */

import {
  COMBAT_TUNING,
  HIT_CROWD_WINDOW_MS,
  HIT_SURFACES,
  SOUND_FILES,
  type HitSurfaceId,
} from '@peak/game-config';
import { pitch, playFromPool, preloadExtraSfx } from './sfx';

export type HitTier = keyof typeof COMBAT_TUNING.juice.hitSfxGain;

let loadStarted = false;
export function preloadHitSfx(): void {
  if (loadStarted) return;
  loadStarted = true;
  preloadExtraSfx(Object.entries(SOUND_FILES).filter(([name]) => name.startsWith('hit_')));
}

const lastAt = new Map<string, number>();

/**
 * The crowd window only throttles other fighters. The hero's own blow always plays, and it
 * stamps the window so a crowd sound does not stack on top of it.
 * Takes the window only when the sound plays, so a silent or unloaded pool does not eat it.
 */
function playSurface(surface: HitSurfaceId, tier: HitTier, poolKey: string, fromHero: boolean): void {
  const now = performance.now();
  if (!fromHero && now - (lastAt.get(surface) ?? -Infinity) < HIT_CROWD_WINDOW_MS) return;
  const s = HIT_SURFACES[surface];
  const gain = COMBAT_TUNING.juice.hitSfxGain[tier] * s.gain;
  if (playFromPool(s.clips, { gain, playbackRate: pitch() * s.rate, bus: 'combat' }, poolKey)) {
    lastAt.set(surface, now);
  }
}

/** One blow's sound. `blow` picks the material (kick thud or steel cut), `armored` swaps flesh for plate. */
export function playHitBody(
  blow: 'blade' | 'blunt',
  tier: HitTier,
  armored: boolean,
  fromHero = false,
): void {
  const surface: HitSurfaceId = blow === 'blunt' ? 'blunt' : armored ? 'bladeArmor' : 'bladeFlesh';
  playSurface(surface, tier, `hit-${surface}`, fromHero);
}

export function playHitWood(tier: HitTier, fromHero = false): void {
  playSurface('wood', tier, 'hit-wood', fromHero);
}
