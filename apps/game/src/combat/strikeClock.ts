import type { Damageable } from './melee';

/** Shared melee phase clock. No Rapier, no mixer. */
export type StrikePhase = 'idle' | 'windup' | 'active' | 'recover';

export type StrikeWindows = {
  windupMs: number;
  activeMs: number;
  recoverMs: number;
};

export type StrikeTick = {
  enteredActive: boolean;
  enteredRecover: boolean;
  ended: boolean;
  hitWindow: boolean;
};

const emptyTick = (): StrikeTick => ({
  enteredActive: false,
  enteredRecover: false,
  ended: false,
  hitWindow: false,
});

export type StrikeClock = {
  phase: () => StrikePhase;
  active: () => boolean;
  /** Committed body: no free locomotion. */
  blocksMove: () => boolean;
  /** Dash stays locked through windup + active. */
  blocksDash: () => boolean;
  stepIndex: () => number;
  elapsed: () => number;
  tryBegin: (
    stepIndex: number,
    windows: StrikeWindows,
    durationScale?: number,
  ) => boolean;
  bufferPress: (bufferMs: number) => void;
  consumeBuffer: () => boolean;
  buffered: () => boolean;
  tickBuffer: (dt: number) => void;
  tick: (dt: number) => StrikeTick;
  /** End recover now so a buffered chain link can start. */
  cancelRecover: () => boolean;
  /** True the first time this target is struck this swing. */
  claimHit: (target: Damageable) => boolean;
  hitCount: () => number;
  reset: () => void;
};

export function createStrikeClock(): StrikeClock {
  let phase: StrikePhase = 'idle';
  let elapsed = 0;
  let stepIndex = 0;
  let windupSec = 0;
  let activeSec = 0;
  let recoverSec = 0;
  let buffered = false;
  let bufferLeft = 0;
  const hit = new Set<Damageable>();

  const clearSwing = (): void => {
    phase = 'idle';
    elapsed = 0;
    hit.clear();
  };

  return {
    phase: () => phase,
    active: () => phase !== 'idle',
    blocksMove: () => phase !== 'idle',
    blocksDash: () => phase === 'windup' || phase === 'active',
    stepIndex: () => stepIndex,
    elapsed: () => elapsed,
    tryBegin(nextStep, windows, durationScale = 1) {
      if (phase !== 'idle') return false;
      const scale = durationScale > 0 ? durationScale : 1;
      phase = 'windup';
      elapsed = 0;
      stepIndex = nextStep;
      windupSec = (windows.windupMs / 1000) * scale;
      activeSec = (windows.activeMs / 1000) * scale;
      recoverSec = (windows.recoverMs / 1000) * scale;
      buffered = false;
      bufferLeft = 0;
      hit.clear();
      return true;
    },
    bufferPress(bufferMs) {
      buffered = true;
      bufferLeft = bufferMs / 1000;
    },
    consumeBuffer() {
      if (!buffered) return false;
      buffered = false;
      bufferLeft = 0;
      return true;
    },
    buffered: () => buffered,
    tickBuffer(dt) {
      if (!buffered || phase !== 'idle') return;
      bufferLeft = Math.max(0, bufferLeft - dt);
      if (bufferLeft <= 0) buffered = false;
    },
    tick(dt) {
      const out = emptyTick();
      if (phase === 'idle') return out;
      elapsed += dt;
      if (phase === 'windup' && elapsed >= windupSec) {
        phase = 'active';
        elapsed = 0;
        out.enteredActive = true;
        out.hitWindow = true;
        return out;
      }
      if (phase === 'active') {
        out.hitWindow = true;
        if (elapsed >= activeSec) {
          phase = 'recover';
          elapsed = 0;
          out.enteredRecover = true;
        }
        return out;
      }
      if (phase === 'recover' && elapsed >= recoverSec) {
        clearSwing();
        out.ended = true;
      }
      return out;
    },
    cancelRecover() {
      if (phase !== 'recover') return false;
      clearSwing();
      return true;
    },
    claimHit(target) {
      if (hit.has(target)) return false;
      hit.add(target);
      return true;
    },
    hitCount: () => hit.size,
    reset() {
      clearSwing();
      stepIndex = 0;
      buffered = false;
      bufferLeft = 0;
    },
  };
}

/** Ease-out metres this frame. Same curve family as dash burst. */
export function strikeStepSegment(
  elapsed: number,
  dt: number,
  duration: number,
  distance: number,
  k: number,
): number {
  if (duration <= 1e-6 || distance <= 0) return 0;
  const t1 = Math.min(duration, elapsed + dt);
  const u0 = 1 - elapsed / duration;
  const u1 = 1 - t1 / duration;
  const frac0 = Math.pow(Math.max(0, u0), k);
  const frac1 = Math.pow(Math.max(0, u1), k);
  return distance * (frac0 - frac1);
}
