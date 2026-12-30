import type { WheelOrderId } from '@peak/game-config';
import { kenneyIconUrl } from './icons';

/**
 * One definition of the squad orders for the command bar and the skill wheel, so both show the same
 * label, icon and key. Order keys are 1, 2, 3 on the bar; the wheel's digit keys follow the same order.
 */
export type OrderSlot = {
  id: WheelOrderId;
  key: string;
  label: string;
  icon: string;
};

export const ORDER_SLOTS: readonly OrderSlot[] = [
  { id: 'follow', key: '1', label: 'Form Up', icon: '/ui/icons/follow.svg' },
  { id: 'hold', key: '2', label: 'Hold', icon: kenneyIconUrl('stop') },
  { id: 'charge', key: '3', label: 'Charge', icon: kenneyIconUrl('next') },
];

/** Ready fraction for a timed slice: 1 when ready, rising toward it as the cooldown runs down. Shared by both scenes. */
export function readiness(remainingSec: number, maxSec: number): number {
  if (remainingSec <= 0 || maxSec <= 0) return 1;
  return 1 - Math.min(1, remainingSec / maxSec);
}

/** Why a wheel pick was refused: still cooling down, or not available right now (no squad, not armed, airborne). */
export type RefuseReason = 'cooling' | 'unavailable';

/** Toast text for a refused wheel pick. Shared by both scenes. */
export function refuseText(id: string, reason: RefuseReason): string {
  if (reason === 'cooling') {
    if (id === 'horn') return 'HORN IS ON COOLDOWN.';
    if (id === 'revenge') return 'SPIRIT OF REVENGE IS ON COOLDOWN.';
    return 'NOT READY.';
  }
  if (id === 'follow' || id === 'hold' || id === 'charge') return 'NO SQUAD TO COMMAND.';
  if (id === 'revenge') return 'SPIRIT OF REVENGE IS NOT READY NOW.';
  return 'NOT READY NOW.';
}
