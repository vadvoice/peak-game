import { CONFIG, type HeroGestureKind } from '@peak/game-config';
import type { OneShotName } from '../units/characterAnimator';

export type CommandVerbPhase = 'idle' | 'plant' | 'gesture' | 'recover';

export type CommandVerbBegin = {
  kind: HeroGestureKind;
  clip: OneShotName;
  timeScale: number;
  /** Clip time passed to `playFull` (`endAtSec * timeScale`). */
  endAt: number;
};

export type CommandVerbTick = {
  enteredGesture: boolean;
  peaked: boolean;
  enteredRecover: boolean;
  ended: boolean;
};

export type HeroCommandVerb = {
  phase: () => CommandVerbPhase;
  active: () => boolean;
  blocksMove: () => boolean;
  blocksDash: () => boolean;
  kind: () => HeroGestureKind | null;
  tryBegin: (
    kind: HeroGestureKind,
    onPeak: () => void,
    reducedMotion: boolean,
  ) => CommandVerbBegin | null;
  tick: (dt: number) => CommandVerbTick;
  /** Cut the verb. `firePeak` still delivers a pending broadcast. */
  interrupt: (firePeak: boolean) => void;
  reset: () => void;
};

const emptyTick = (): CommandVerbTick => ({
  enteredGesture: false,
  peaked: false,
  enteredRecover: false,
  ended: false,
});

export function createHeroCommandVerb(): HeroCommandVerb {
  let phase: CommandVerbPhase = 'idle';
  let elapsed = 0;
  let kind: HeroGestureKind | null = null;
  let plantSec = 0;
  let gestureSec = 0;
  let peakSec = 0;
  let recoverSec = 0;
  let peaked = false;
  let onPeak: (() => void) | null = null;

  const firePeak = (): void => {
    if (peaked) return;
    peaked = true;
    const cb = onPeak;
    onPeak = null;
    cb?.();
  };

  const clear = (): void => {
    phase = 'idle';
    elapsed = 0;
    kind = null;
    plantSec = 0;
    gestureSec = 0;
    peakSec = 0;
    recoverSec = 0;
    peaked = false;
    onPeak = null;
  };

  return {
    phase: () => phase,
    active: () => phase !== 'idle',
    blocksMove: () => {
      if (phase === 'idle') return false;
      if (kind === 'horn') return true;
      return phase === 'plant' || phase === 'gesture';
    },
    blocksDash: () => phase !== 'idle',
    kind: () => kind,
    tryBegin(nextKind, peak, reducedMotion) {
      if (phase !== 'idle') return null;
      const g = CONFIG.orders.heroGesture;
      const step = g[nextKind];
      const scale = reducedMotion ? g.reducedMotionScale : 1;
      kind = nextKind;
      onPeak = peak;
      peaked = false;
      plantSec = reducedMotion ? 0 : g.plantMs / 1000;
      gestureSec = step.endAtSec * scale;
      peakSec = Math.min(step.broadcastAtSec * scale, gestureSec * 0.92);
      recoverSec =
        nextKind === 'horn' ? g.hornMoveLockSec : g.recoverMs / 1000;
      elapsed = 0;
      phase = plantSec > 1e-4 ? 'plant' : 'gesture';
      return {
        kind: nextKind,
        clip: step.clip,
        timeScale: step.timeScale,
        endAt: gestureSec * step.timeScale,
      };
    },
    tick(dt) {
      const out = emptyTick();
      if (phase === 'idle') return out;
      elapsed += dt;

      if (phase === 'plant') {
        if (elapsed >= plantSec) {
          phase = 'gesture';
          elapsed = 0;
          out.enteredGesture = true;
        }
        return out;
      }

      if (phase === 'gesture') {
        if (!peaked && elapsed >= peakSec) {
          firePeak();
          out.peaked = true;
          // The peak may have dropped the gesture (interrupt): do not revive it into recover.
          if (phase !== 'gesture') return out;
        }
        if (elapsed >= gestureSec) {
          if (!peaked) {
            firePeak();
            out.peaked = true;
          }
          phase = 'recover';
          elapsed = 0;
          out.enteredRecover = true;
        }
        return out;
      }

      if (elapsed >= recoverSec) {
        clear();
        out.ended = true;
      }
      return out;
    },
    interrupt(shouldFirePeak) {
      if (phase === 'idle') return;
      if (shouldFirePeak) firePeak();
      clear();
    },
    reset() {
      clear();
    },
  };
}
