import { COMBAT_TUNING } from '@peak/game-config';
import type { CharacterAnimator } from '../units/characterAnimator';

/**
 * Hero blend node for the berserk full-body states: idle (locomotion), taunt (summon raise), attack
 * (spirit swing, driven by the move machine in CombatAnimator), return (the taunt reversed on the
 * upper body while the legs stay on locomotion). Entering the taunt is an overlap blend
 * (`crossFadeFull`), so locomotion never shows through the raise. The taunt holds its last pose
 * until the plant's chop replaces it. Transitions only; no per-frame work.
 */

export type HeroBlendState = 'idle' | 'taunt' | 'attack' | 'return';

export type HeroBlend = {
  state: () => HeroBlendState;
  /** Summon began: play the taunt at the time scale that fits the summon window. */
  enterTaunt: () => void;
  /** Berserk over (timeout or Q): play the taunt backwards on the upper body, ending in revertSec. */
  enterReturn: () => void;
  /** A spirit swing started (the move machine owns the clip). */
  noteAttack: () => void;
  /** Summon, return or move over; the caller releases the clip. */
  leave: () => void;
};

/**
 * `tauntSec` is the BerserkTaunt clip duration. The reverse plays that clip back to its first frame
 * in `berserk.revertSec`, so the return ends on the same beat as the berserk state (`returning`).
 */
export function createHeroBlend(
  animator: Pick<CharacterAnimator, 'crossFadeFull' | 'playUpper'>,
  tauntSec: number,
): HeroBlend {
  let state: HeroBlendState = 'idle';
  return {
    state: () => state,
    enterTaunt() {
      state = 'taunt';
      animator.crossFadeFull('berserkTaunt', {
        timeScale: COMBAT_TUNING.berserk.tauntTimeScale,
        fadeSec: COMBAT_TUNING.blendSec,
        fadeIn: COMBAT_TUNING.blendSec,
        hold: true,
      });
    },
    enterReturn() {
      state = 'return';
      // Negative timeScale plays backwards; startAt = end of clip. hold: the forward-only release
      // (time >= endAt) must not fire, the caller releases after revertSec.
      animator.playUpper('berserkTaunt', {
        timeScale: -(tauntSec / COMBAT_TUNING.berserk.revertSec),
        startAt: tauntSec,
        fadeIn: COMBAT_TUNING.blendSec,
        hold: true,
      });
    },
    noteAttack() {
      state = 'attack';
    },
    leave() {
      state = 'idle';
    },
  };
}
