import { z } from 'zod';

/**
 * Hero actions that replicate. The wire carries the index; 0 = none. Append only: an index is
 * part of the wire format. Combo moves use their `COMBO_MOVES` ids (game-config); the client
 * fails to compile if one is missing here.
 */
export const COOP_ACTIONS = [
  'none',
  'hopakKick',
  'hopakSweep',
  'spinKick',
  'butterflyKick',
  'saberSlice',
  'saberSpin',
  'saberChop',
  'axeSlice',
  'axeSpin',
  'axeChop',
  'launcher',
  'airKick',
  'airSpinKick',
  'airSlam',
  'vault',
  'spiritSlash',
  'spiritSlam',
  'dash',
  'sit',
] as const;

export type CoopActionName = (typeof COOP_ACTIONS)[number];

export function coopActionId(name: CoopActionName): number {
  return COOP_ACTIONS.indexOf(name);
}

/** Wire id to id: anything that is not a known index is 0 (none). */
export const CoopActionIdSchema = z
  .number()
  .int()
  .min(0)
  .max(COOP_ACTIONS.length - 1)
  .catch(0);

/** Wire start time (server ms): anything not finite is 0, which reads as stale. */
export const CoopActionTickSchema = z.number().finite().catch(0);

/**
 * Ms into the action at `nowMs`, or null when there is none or it has run past `durationMs`.
 * A start after `nowMs` (clock noise) counts as 0.
 */
export function coopActionElapsedMs(
  id: number,
  startMs: number,
  nowMs: number,
  durationMs: number,
): number | null {
  if (id <= 0 || id >= COOP_ACTIONS.length) return null;
  const elapsed = Math.max(0, nowMs - startMs);
  return elapsed < durationMs ? elapsed : null;
}
