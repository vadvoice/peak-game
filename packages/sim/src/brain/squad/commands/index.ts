import type { SquadCtx } from '../types';
import { followIntent } from './follow';
import { holdIntent } from './hold';
import { chargeIntent } from './charge';

/** Routes the current order to its command. True when the command handled the step. */
export function commandIntent(c: SquadCtx): boolean {
  switch (c.p.order) {
    case 'follow':
      return followIntent(c);
    case 'hold':
      return holdIntent(c);
    case 'charge':
      return chargeIntent(c);
    default:
      return false;
  }
}
