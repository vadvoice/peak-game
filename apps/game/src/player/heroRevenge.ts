import { COMBAT_TUNING } from '@peak/game-config';
import type { HeroState } from './heroState';
import type { HeroRig } from './heroRig';
import type { RevengeView } from './mainCharacterTypes';
import {
  canPlant,
  canRecall,
  damageMul,
  isRevenge,
  speedMul,
  startPlant,
  startReturn,
} from './revengeState';

/** Revenge handle the hero update and the HUD read: the view, plus the wheel's plant and recall requests. */
export type RevengeHandle = {
  view: RevengeView;
  requestPlant: () => boolean;
  requestRecall: () => boolean;
};

export function makeRevenge(state: HeroState, rig: HeroRig): RevengeHandle {
  const { body, controller, jump, command, dash, combat, heroBlend, facing } = rig;
  /** Summon guard shared by the wheel edge and `revenge.requestPlant`. */
  const busyForPlant = (): boolean =>
    dash.active() ||
    jump.blocksMove() ||
    command.active() ||
    combat.active() ||
    state.hitstun > 0;
  const distToPlanted = (): number | null => {
    if (!state.plantedAt) return null;
    const t = body.translation();
    return Math.hypot(t.x - state.plantedAt.x, t.z - state.plantedAt.z);
  };
  const requestPlant = (): boolean => {
    if (!canPlant(state.revengeState, controller.computedGrounded(), busyForPlant())) {
      return false;
    }
    state.revengeState = startPlant(state.revengeState);
    heroBlend.enterTaunt();
    const t = body.translation();
    const f = facing();
    const d = COMBAT_TUNING.revenge.plantForwardM;
    state.plantedAt = { x: t.x + f.x * d, z: t.z + f.z * d };
    return true;
  };
  const requestRecall = (): boolean => {
    if (!canRecall(state.revengeState, distToPlanted())) return false;
    state.revengeState = startReturn(state.revengeState);
    return true;
  };
  const revengeView: RevengeView = {
    get phase() {
      return state.revengeState.phase;
    },
    get cooldown() {
      return state.revengeState.cooldown;
    },
    active: () => isRevenge(state.revengeState),
    damageMul: () => damageMul(state.revengeState),
    speedMul: () => speedMul(state.revengeState),
    plantedAt: () => state.plantedAt,
    setPlantedAt(p) {
      state.plantedAt = p ? { x: p.x, z: p.z } : null;
    },
    canPlant: () => canPlant(state.revengeState, controller.computedGrounded(), busyForPlant()),
    busy: () => busyForPlant(),
    requestPlant,
    requestRecall,
    devReady() {
      state.revengeState = { ...state.revengeState, cooldown: 0 };
    },
  };
  return { view: revengeView, requestPlant, requestRecall };
}
