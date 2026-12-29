import { defaultEscortSpot, type RolePolicy } from './states';
import { pickIntercept } from './targets';

/** Fighter: escort, intercept threats on the hero or ranged friends, cover a downed hero, fall back hurt. */
export const FIGHTER_POLICY: RolePolicy = {
  role: 'fighter',
  pickTarget: (c) => pickIntercept(c.p, c.tune.stance[c.p.order].aggroM, c.tune.interceptM),
  escortSpot: defaultEscortSpot,
  cover: true,
  brace: true,
};
