/**
 * The ritual dance: after the wheel picks a skill, the player presses its step sequence.
 * A right step advances, a wrong one ends the dance, the last one fires after the lock-in
 * (the constellation collapses to the hand, then the skill fires as the ring opens).
 * Knockdown leaves the dance; so does reopening the wheel.
 * No DOM or three.js here: visuals and sound subscribe through DanceEvents.
 */
import { SKILL_WHEEL_TUNING as T, type DanceStep, type SkillWheelId } from '@peak/game-config';
import type { InputActions } from '../input/actions';

export type DanceEvents = {
  onStart?: (id: SkillWheelId) => void;
  /** A right step. `index` is its 0-based position in the sequence. */
  onStep?: (step: DanceStep, index: number) => void;
  /** A wrong step: the dance ends and the hero gets control back. `progress` = steps danced before the miss. */
  onMiss?: (progress: number) => void;
  /** The last step landed; the skill fires right after. */
  onComplete?: (id: SkillWheelId) => void;
  onCancel?: () => void;
};

export type SkillDance = {
  start(id: SkillWheelId): void;
  cancel(): void;
  /** Call once per frame with the frame's dt (s). */
  update(dt: number): void;
  /** `id` is null while not dancing. */
  state(): Readonly<{ id: SkillWheelId | null; done: number }>;
};

export function createSkillDance(opts: {
  input: Pick<InputActions, 'setDancing' | 'takeDanceStep'>;
  isDown: () => boolean;
  onActivate: (id: SkillWheelId) => void;
  listeners: DanceEvents[];
}): SkillDance {
  const { input, listeners } = opts;
  const state: { id: SkillWheelId | null; done: number } = { id: null, done: 0 };
  // Last step danced: the skill fires when the lock-in has played out.
  let pendingFire: { id: SkillWheelId; left: number } | null = null;

  const leave = (): void => {
    state.id = null;
    state.done = 0;
    input.setDancing(false);
  };

  const cancel = (): void => {
    if (!state.id) return;
    leave();
    for (const l of listeners) l.onCancel?.();
  };

  return {
    start(id) {
      cancel();
      // A new dance supersedes a finished one whose skill has not fired yet.
      pendingFire = null;
      if (opts.isDown()) return;
      state.id = id;
      input.setDancing(true);
      for (const l of listeners) l.onStart?.(id);
    },
    cancel,
    update(dt) {
      if (pendingFire) {
        if (opts.isDown()) pendingFire = null;
        else if ((pendingFire.left -= dt) <= 0) {
          const id = pendingFire.id;
          pendingFire = null;
          opts.onActivate(id);
        }
      }
      if (!state.id) return;
      if (opts.isDown()) return cancel();
      for (let step = input.takeDanceStep(); step && state.id; step = input.takeDanceStep()) {
        const id: SkillWheelId = state.id;
        const steps: readonly DanceStep[] = T.skills[id].steps;
        if (step !== steps[state.done]) {
          // A wrong step ends the dance: control goes back to the hero at once, and the skill needs a new cast (Tab ring).
          const lost = state.done;
          leave();
          for (const l of listeners) l.onMiss?.(lost);
          for (const l of listeners) l.onCancel?.();
          return;
        }
        const index = state.done++;
        for (const l of listeners) l.onStep?.(step, index);
        if (state.done < steps.length) continue;
        leave();
        pendingFire = { id, left: T.visual.fireCollapseSec };
        for (const l of listeners) l.onComplete?.(id);
      }
    },
    state: () => state,
  };
}
