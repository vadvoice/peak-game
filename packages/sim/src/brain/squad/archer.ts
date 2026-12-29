import { dist } from './stance';
import { defaultEscortSpot, stanceState, type RolePolicy } from './states';
import { nearestThreat } from './targets';
import type { BrainState } from '../machine';
import type { SquadCtx } from './types';

/** Archer: holds range, backs off a close attacker, shoots over the front line. */
const kite: BrainState<SquadCtx> = {
  tick: (c) => {
    const s = c.p.self;
    const near = nearestThreat(s, c.p.threats, c.tune.kiteM);
    if (!near) return c.p.order === 'charge' ? 'jog' : stanceState(c);
    c.out.focusId = near.id;
    c.out.allowMelee = true;
    c.out.yaw = Math.atan2(near.x - s.x, near.z - s.z);
    const d = Math.max(dist(s, near), 1e-4);
    c.out.go = {
      x: s.x - ((near.x - s.x) / d) * c.tune.kiteStepM,
      z: s.z - ((near.z - s.z) / d) * c.tune.kiteStepM,
    };
    c.out.speed = c.tune.walkSpeed * s.speedScale;
    c.out.jog = false;
  },
};

export const ARCHER_POLICY: RolePolicy = {
  role: 'archer',
  pickTarget: (c) => nearestThreat(c.p.self, c.p.threats, c.tune.stance[c.p.order].aggroM)?.id ?? -1,
  escortSpot: defaultEscortSpot,
  cover: false,
  brace: false,
  override: (c) => (nearestThreat(c.p.self, c.p.threats, c.tune.kiteM) ? 'kite' : null),
  extraStates: { kite },
};
