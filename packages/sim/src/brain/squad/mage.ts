import { behindSpot } from './stance';
import type { RolePolicy } from './states';
import { pickHurtAttacker } from './targets';

/** Mage: stays behind the fighters; goes for whoever is hurting the most wounded friend. */
export const MAGE_POLICY: RolePolicy = {
  role: 'mage',
  pickTarget: (c) => pickHurtAttacker(c.p, c.tune.stance[c.p.order].aggroM),
  escortSpot: (c) => behindSpot(c.p.hero, c.p.hero.yaw, c.tune.behindM),
  cover: false,
  brace: false,
};
