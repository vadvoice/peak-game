import type { ComboMoveId } from '@peak/game-config';

/**
 * Pure pose graph for the berserk spirit: rise (taunt scrubbed by presence) -> idle (loop) ->
 * swing (one-shot per hero move) -> idle. The return sinks it: any pose -> rise, and presence falls
 * through the same taunt in reverse. No three, no DOM, so `check-berserk` can assert it.
 * berserkSpirit.ts owns the clips and calls `stepSpiritPose` once per frame.
 */

export type SpiritPose = 'rise' | 'idle' | 'swing';
export type SpiritGraph = { pose: SpiritPose; swing: ComboMoveId | null };

export type SpiritPoseEvent = {
  downed: boolean;
  /** The hero is returning to the body: the spirit sinks (rise pose, presence falls). */
  returning: boolean;
  /** 0..1 presence (rise/fade). */
  presence: number;
  /** The hero move that started this frame, or null. */
  newMove: ComboMoveId | null;
  /** The hero's live move this frame, or null when it cleared. */
  heroMove: ComboMoveId | null;
};

export const SPIRIT_IDLE: SpiritGraph = { pose: 'idle', swing: null };
export const SPIRIT_RISE: SpiritGraph = { pose: 'rise', swing: null };

export function stepSpiritPose(g: SpiritGraph, ev: SpiritPoseEvent): SpiritGraph {
  // Down: hidden and held on idle; the next summon restarts from the rise.
  if (ev.downed) return SPIRIT_IDLE;
  // Return: the taunt runs back down, so a live swing is dropped and no new one starts.
  if (ev.returning) return g.pose === 'rise' ? g : SPIRIT_RISE;
  // A second F during a live swing is dropped: the swing runs to its end.
  if (g.pose === 'swing' && ev.heroMove) return g;
  if (ev.newMove) return { pose: 'swing', swing: ev.newMove };
  if (g.pose === 'swing') return SPIRIT_IDLE;
  // Hidden: the next summon starts from the taunt pose at its first frame.
  if (ev.presence <= 0) return SPIRIT_RISE;
  if (g.pose === 'rise' && ev.presence >= 1) return SPIRIT_IDLE;
  return g;
}

/**
 * Crossfade bookkeeping: the clip to fade out, or null. Re-entering the clip that is already the
 * current one must not fade it out, or the repeat fades back to zero weight.
 */
export function fadeOutTarget<T>(current: T | null, next: T): T | null {
  return current === next ? null : current;
}

/**
 * Follow spring kick for a hero impulse move: velocity opposite the lunge (the spirit lags, then
 * settles back), like the hero's mesh spring. Returns zero for non-impulse moves.
 */
export function impulseKick(
  impulse: boolean,
  lungeM: number,
  dampPerSec: number,
  gain: number,
  yaw: number,
): { x: number; z: number } {
  if (!impulse) return { x: 0, z: 0 };
  const v = lungeM * dampPerSec * gain;
  return { x: -Math.sin(yaw) * v, z: -Math.cos(yaw) * v };
}
