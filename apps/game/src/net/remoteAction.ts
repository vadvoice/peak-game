import { COMBAT_TUNING, COMBO_MOVES, CONFIG, type ComboMove, type ComboMoveId } from '@peak/game-config';
import type { CoopActionName } from '@peak/contracts';
import { comboTimeScale } from '../player/CombatAnimator';
import type { CharacterAnimator, CharacterClips } from '../units/characterAnimator';

/**
 * Plays a replicated hero action on a remote character. Moves follow the local move machine's
 * time scale, so the hit window lands on the same progress on every screen.
 */

const STEP = 1 / 120;

/** Advances a move's progress by `sec` seconds, in the local machine's fixed-step curve. */
export function advanceMove(move: ComboMove, u: number, sec: number): number {
  const span = move.endAt - move.startAt;
  for (let t = 0; t < sec && u < 1; t += STEP) {
    u = Math.min(1, u + (Math.min(STEP, sec - t) * comboTimeScale(move, u)) / span);
  }
  return u;
}

const moveMsCache = new Map<string, number>();

/** Wall ms a move takes from progress 0 to 1. Cached per move id. */
function moveMs(id: ComboMoveId): number {
  let ms = moveMsCache.get(id);
  if (ms === undefined) {
    let u = 0;
    let sec = 0;
    while (u < 1) {
      u = advanceMove(COMBO_MOVES[id], u, STEP);
      sec += STEP;
    }
    ms = sec * 1000;
    moveMsCache.set(id, ms);
  }
  return ms;
}

const DASH_MS = CONFIG.player.dash.windupMs + CONFIG.player.dash.burstMs + CONFIG.player.dash.recoverMs;

/** How long a replicated action stays live. Sit has no end on its own: the server holds it until the hero stands. */
export function actionDurationMs(name: CoopActionName): number {
  if (name === 'none') return 0;
  if (name === 'dash') return DASH_MS;
  if (name === 'sit') return Infinity;
  return moveMs(name as ComboMoveId);
}

export type RemoteAction = {
  /** Starts `name` `elapsedMs` into it (more than 0 for a late join). Replaces any live action. */
  begin: (name: CoopActionName, elapsedMs: number) => void;
  /** Advances the live action by the frame's mixer dt. */
  tick: (dt: number) => void;
  /** The replicated action ended: a sit stands up, other actions blend out. */
  stop: () => void;
  active: () => boolean;
  /** A combo move is live (the blade swings): the trail samples only then. */
  swinging: () => boolean;
};

type Live =
  | { kind: 'move'; move: ComboMove; u: number }
  | { kind: 'dash'; sec: number }
  | { kind: 'sit'; sec: number; idle: boolean }
  | { kind: 'standUp'; sec: number };

export function createRemoteAction(animator: CharacterAnimator, clips: CharacterClips): RemoteAction {
  let live: Live | null = null;

  return {
    begin(name, elapsedMs) {
      const sec = Math.max(0, elapsedMs) / 1000;
      animator.setActivity(null);
      if (name === 'dash') {
        const timeScale = clips.dodgeForward.duration / (DASH_MS / 1000);
        animator.playFull('dodgeForward', {
          startAt: sec * timeScale,
          timeScale,
          fadeIn: 0.04,
          fadeOut: CONFIG.player.dash.recoverMs / 1000,
        });
        live = { kind: 'dash', sec };
      } else if (name === 'sit') {
        const down = clips.sitChairDown.duration;
        if (sec < down) {
          animator.playFull('sitChairDown', { startAt: sec, fadeIn: 0.06, fadeOut: 0.14 });
        } else {
          animator.setActivity('sitIdle');
        }
        live = { kind: 'sit', sec, idle: sec >= down };
      } else {
        const move = COMBO_MOVES[name as ComboMoveId];
        const u = advanceMove(move, 0, sec);
        const fade = move.fadeSec ?? COMBAT_TUNING.blendSec;
        animator.crossFadeFull(move.clip, {
          startAt: move.startAt + u * (move.endAt - move.startAt),
          timeScale: comboTimeScale(move, u),
          fadeIn: fade,
          fadeSec: fade,
          hold: true,
        });
        live = { kind: 'move', move, u };
      }
    },
    tick(dt) {
      if (!live) return;
      if (live.kind === 'move') {
        const { move } = live;
        live.u = Math.min(1, live.u + (dt * comboTimeScale(move, live.u)) / (move.endAt - move.startAt));
        if (live.u >= 1) {
          live = null;
          animator.releaseFullBodyOneShot(COMBAT_TUNING.exitBlendSec);
          return;
        }
        animator.setFullTimeScale(comboTimeScale(move, live.u));
      } else if (live.kind === 'dash') {
        live.sec += dt;
        if (live.sec >= DASH_MS / 1000) live = null;
      } else if (live.kind === 'sit') {
        live.sec += dt;
        if (!live.idle && live.sec >= clips.sitChairDown.duration) {
          live.idle = true;
          animator.setActivity('sitIdle');
        }
      } else {
        live.sec += dt;
        if (live.sec >= clips.sitChairStandUp.duration) live = null;
      }
    },
    stop() {
      if (!live) return;
      if (live.kind === 'sit') {
        animator.setActivity(null);
        animator.playFull('sitChairStandUp', { fadeIn: 0.06, fadeOut: 0.14 });
        live = { kind: 'standUp', sec: 0 };
        return;
      }
      if (live.kind === 'move') animator.releaseFullBodyOneShot(COMBAT_TUNING.exitBlendSec);
      else if (live.kind === 'dash') animator.releaseFullBodyOneShot(CONFIG.player.dash.recoverMs / 1000);
      live = null;
    },
    active: () => live !== null,
    swinging: () => live?.kind === 'move',
  };
}
