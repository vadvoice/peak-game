import { createBrain, type Brain, type BrainDef } from '../machine';

export { stepBrain, switchState } from '../machine';
import { ARCHER_POLICY } from './archer';
import { FIGHTER_POLICY } from './fighter';
import { MAGE_POLICY } from './mage';
import { buildSquadDef } from './states';
import type { SquadCtx, SquadRole, SquadTuning } from './types';

export type { SquadCtx, SquadIntent, SquadPercept, SquadRole, SquadTuning, SquadOrder, SquadThreat, SquadFriend, SquadMemory, SquadPt, SquadStance, SquadSelf } from './types';

/** One shared def per role; the brain runner (../machine) steps it. */
export const SQUAD_DEFS: Record<SquadRole, BrainDef<SquadCtx>> = {
  fighter: buildSquadDef(FIGHTER_POLICY),
  archer: buildSquadDef(ARCHER_POLICY),
  mage: buildSquadDef(MAGE_POLICY),
};

export function createSquadCtx(tune: SquadTuning, role: SquadRole): SquadCtx {
  return {
    tune,
    role,
    p: {
      self: { id: 0, x: 0, z: 0, yaw: 0, hpFrac: 1, ranged: role !== 'fighter', speedScale: 1, fightRange: 1, orbitAngle: 0, orbitR: 1 },
      hero: { x: 0, z: 0, yaw: 0, down: false },
      order: 'none',
      anchor: { x: 0, z: 0 },
      faceYaw: 0,
      hornMove: 1,
      threats: [],
      friends: [],
    },
    mem: { reactLeft: 0, ackLeft: 0, phaseT: 0, focusId: -1, retargetCd: 0 },
    out: { go: null, speed: 0, yaw: null, focusId: -1, allowMelee: false, brace: false, jog: false },
  };
}

/** A unit's brain plus the ctx it steps against (the runner does not keep ctx). */
export type SquadAgent = { brain: Brain<SquadCtx>; ctx: SquadCtx };

export function createSquadAgent(tune: SquadTuning, role: SquadRole): SquadAgent {
  const ctx = createSquadCtx(tune, role);
  return { brain: createBrain(SQUAD_DEFS[role], ctx), ctx };
}
