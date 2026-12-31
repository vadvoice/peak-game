import {
  COMBAT_TUNING,
  COMBO_MOVES,
  type CombatAction,
  type CombatContext,
  type CombatState,
  type ComboMove,
  type ComboMoveId,
} from '@peak/game-config';
import { seededRandom } from '@peak/sim';
import type { CharacterAnimator, OneShotName } from '../units/characterAnimator';
import { pickSwingMove } from '../feel/revengeClipTiming';

/**
 * Hopak move machine on the shared KayKit mixer.
 *
 * Owns its clock on the fixed step and drives the action's time scale from it,
 * so lunges and cancel windows do not depend on render rate.
 *
 * Blends go through `crossFadeFull`, not `AnimationAction.crossFadeFrom`: the
 * mixer layers set weights and time scales every frame, and three cancels a
 * built-in fade/warp on either call.
 */

type MixerSurface = Pick<
  CharacterAnimator,
  'crossFadeFull' | 'setFullTimeScale' | 'releaseFullBodyOneShot' | 'setActivity'
>;

export type CombatTick = {
  /** Move that started this tick. */
  began: ComboMoveId | null;
  /** Crossed from windup into the strike this tick. */
  strikeBegan: boolean;
  ended: boolean;
};

export type CombatAnimator = {
  state: () => CombatState;
  active: () => boolean;
  move: () => ComboMove | null;
  moveId: () => ComboMoveId | null;
  /** 0..1 through the current move, and its value one tick earlier. */
  progress: () => number;
  prevProgress: () => number;
  invulnerable: () => boolean;
  press: (action: CombatAction) => void;
  /** `vaultClip` is the `Dodge_*` matching the last dodge direction. */
  tick: (dt: number, ctx: CombatContext, vaultClip: OneShotName) => CombatTick;
  /** Touchdown. True when the move carries on along the ground. */
  noteLanded: () => boolean;
  /** Drop the move and buffer. The caller owns whatever plays next. */
  cancel: () => void;
  /** Revenge on: F starts the Hopak kick chain on the ground; no saber, no air moves. */
  setRevenge: (on: boolean) => void;
  /** Weapon for the sword string: heavy picks the axe chain; `durationScale` slows (>1) or speeds (<1) its moves. */
  setWeapon: (heavy: boolean, durationScale: number) => void;
};

const PRIORITY: Record<CombatAction, number> = { attack: 1, jump: 2, dodge: 3 };

/** Sword strings: they take the loot weapon's duration scale; kicks never do. */
const SWORD_MOVES: ReadonlySet<ComboMoveId> = new Set([
  'saberSlice',
  'saberSpin',
  'saberChop',
  'axeSlice',
  'axeSpin',
  'axeChop',
]);

/** True for the saber and axe strings (not kicks, revenge, air or vault). */
export function isSwordMove(id: ComboMoveId | null): boolean {
  return id !== null && SWORD_MOVES.has(id);
}

function smoothstep(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
}

/** Compressed windup → hang → explosive strike → contact beat → recovery. */
export function comboTimeScale(move: ComboMove, u: number): number {
  const { windup, strike, recovery } = move.timeScale;
  if (u < move.anticipationEnd) {
    const k = smoothstep(u / move.anticipationEnd);
    return windup * (1 + (COMBAT_TUNING.windupHang - 1) * k);
  }
  if (u < move.strikeEnd) return strike;
  const contact = COMBAT_TUNING.contactScale;
  const k = smoothstep((u - move.strikeEnd) / (1 - move.strikeEnd));
  return contact + (recovery - contact) * k;
}

export type CombatAnimatorOpts = {
  /** Overrides the seeded per-move roll (checks inject a stream). */
  random?: () => number;
};

export function createCombatAnimator(
  animator: MixerSurface,
  opts: CombatAnimatorOpts = {},
): CombatAnimator {
  /** Moves begun so far: the roll key, so the same hero input sequence picks the same variant. */
  let moveSeq = 0;
  const roll = (): (() => number) =>
    opts.random ?? seededRandom(`hero:move:${moveSeq}`);
  let id: ComboMoveId | null = null;
  let move: ComboMove | null = null;
  let u = 0;
  let prevU = 0;
  let buffered: CombatAction | null = null;
  let bufferLeft = 0;
  let airOpenerSpent = false;
  let airVaultSpent = false;
  let altKick = false;
  let revenge = false;
  let heavy = false;
  let tempo = 1;
  const out: CombatTick = { began: null, strikeBegan: false, ended: false };

  /** Opener on the ground: a fresh F rolls kick or sword 50/50. A live string follows its `next` link. */
  const groundOpener = (): ComboMoveId => {
    if (roll()() < 0.5) return 'hopakKick';
    return heavy ? 'axeSlice' : 'saberSlice';
  };

  const resolve = (
    action: CombatAction,
    airborne: boolean,
  ): ComboMoveId | null => {
    if (action === 'dodge') {
      if (!move || move.state === 'VAULT') return null;
      return airborne && airVaultSpent ? null : 'vault';
    }
    if (action === 'jump') {
      return move?.state === 'GROUND_COMBO' && !airborne && !revenge
        ? 'launcher'
        : null;
    }
    if (move && move.state !== 'VAULT') {
      if (!move.next) return null;
      const nextIsAir = COMBO_MOVES[move.next].state === 'AIR_COMBO';
      if (nextIsAir === airborne) return move.next;
    }
    if (revenge) {
      // Each F press rolls its own swing (50/50 by default); a live swing drops buffered presses.
      if (airborne) return null;
      return pickSwingMove(roll(), COMBAT_TUNING.revengeSpirit.horizontalChance);
    }
    if (!airborne) return groundOpener();
    return airOpenerSpent ? 'airSlam' : 'airKick';
  };

  /** Mixer speed for this move at progress `u`: sword moves follow the loot weapon's tempo. */
  const speedAt = (mid: ComboMoveId, m: ComboMove, at: number): number =>
    comboTimeScale(m, at) * (SWORD_MOVES.has(mid) ? tempo : 1);

  const begin = (
    next: ComboMoveId,
    airborne: boolean,
    vaultClip: OneShotName,
  ): void => {
    moveSeq++;
    id = next;
    move = COMBO_MOVES[next];
    u = 0;
    prevU = 0;
    buffered = null;
    bufferLeft = 0;
    if (move.state === 'AIR_COMBO') airOpenerSpent = true;
    if (move.state === 'VAULT' && airborne) airVaultSpent = true;
    let clip: OneShotName = move.clip;
    if (move.state === 'VAULT') {
      clip = vaultClip;
    } else if (clip === 'kick') {
      if (altKick) clip = 'kickAlt';
      altKick = !altKick;
    }
    animator.crossFadeFull(clip, {
      startAt: move.startAt,
      timeScale: speedAt(next, move, 0),
      fadeIn: move.fadeSec ?? COMBAT_TUNING.blendSec,
      fadeSec: move.fadeSec ?? COMBAT_TUNING.blendSec,
      hold: true,
    });
    out.began = next;
  };

  const clear = (): void => {
    id = null;
    move = null;
    u = 0;
    prevU = 0;
  };

  const tryBuffered = (airborne: boolean, vaultClip: OneShotName): boolean => {
    if (!buffered || bufferLeft <= 0) return false;
    const next = resolve(buffered, airborne);
    if (!next) return false;
    begin(next, airborne, vaultClip);
    return true;
  };

  return {
    state: () => move?.state ?? 'IDLE',
    active: () => move !== null,
    move: () => move,
    moveId: () => id,
    progress: () => u,
    prevProgress: () => prevU,
    invulnerable: () => !!move && u < (move.invulnerableUntil ?? 0),
    press(action) {
      if (buffered && bufferLeft > 0 && PRIORITY[action] < PRIORITY[buffered]) {
        return;
      }
      buffered = action;
      bufferLeft = COMBAT_TUNING.bufferSec;
    },
    tick(dt, ctx, vaultClip) {
      out.began = null;
      out.strikeBegan = false;
      out.ended = false;
      const airborne = !ctx.grounded;
      if (!airborne && move?.state !== 'AIR_COMBO') {
        airOpenerSpent = false;
        airVaultSpent = false;
      }

      if (move) {
        const diving = !!move.slam && airborne;
        let scale = speedAt(id!, move, u);
        prevU = u;
        u += (dt * scale) / (move.endAt - move.startAt);
        if (diving && u >= move.strikeEnd) {
          u = move.strikeEnd;
          scale = 0;
        }
        animator.setFullTimeScale(scale);
        out.strikeBegan =
          prevU < move.anticipationEnd && u >= move.anticipationEnd;
        const { from, to } = COMBAT_TUNING.cancelWindow;
        if (u >= from && u <= to) {
          tryBuffered(airborne, vaultClip);
        } else if (u >= 1) {
          clear();
          if (!ctx.canStart || !tryBuffered(airborne, vaultClip)) {
            out.ended = true;
            if (airborne) {
              animator.setActivity('jumpIdle', {
                fadeSec: COMBAT_TUNING.exitBlendSec,
              });
            } else {
              animator.releaseFullBodyOneShot(COMBAT_TUNING.exitBlendSec);
            }
          }
        }
      } else if (ctx.canStart) {
        tryBuffered(airborne, vaultClip);
      }

      bufferLeft = Math.max(0, bufferLeft - dt);
      if (bufferLeft <= 0) buffered = null;
      return out;
    },
    noteLanded() {
      if (!move) return false;
      if (move.slam) return true;
      if (move.state === 'AIR_COMBO' || move.state === 'LAUNCHER') {
        clear();
        return false;
      }
      return true;
    },
    cancel() {
      clear();
      buffered = null;
      bufferLeft = 0;
    },
    setRevenge(on) {
      revenge = on;
    },
    setWeapon(isHeavy, durationScale) {
      heavy = isHeavy;
      tempo = durationScale > 0 ? 1 / durationScale : 1;
    },
  };
}
