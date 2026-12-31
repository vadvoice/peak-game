import type { InputActions } from '../input/actions';
import type { createActionBar } from './actionBar';
import type { createCombatHud } from './CombatHud';
import { hudState } from './hudState';

export interface HudBindingDeps {
  hpHud: ReturnType<typeof createCombatHud>;
  actionBar: ReturnType<typeof createActionBar>;
  input: InputActions;
  downed: () => boolean;
  dashCooldownRemaining: () => number;
  dashCdMax: number;
  hornCdMax: number;
}

/** Per-frame HUD sync for the strip: regen tick, dash/horn cooldowns, pointer-lock hint. */
export function createHudBinding(d: HudBindingDeps) {
  let prevDashCd = 0;
  return {
    sync(regenerating: boolean, hornCooldown: number): void {
      d.hpHud.setRegenVisible(regenerating);

      const dashCd = d.dashCooldownRemaining();
      if (dashCd > prevDashCd + 0.05) d.actionBar.flash('dash');
      prevDashCd = dashCd;
      hudState.cooldowns.dash.remaining = dashCd; hudState.cooldowns.dash.duration = d.dashCdMax;
      hudState.cooldowns.horn.remaining = hornCooldown; hudState.cooldowns.horn.duration = d.hornCdMax;
      d.actionBar.setPointerLockHint(!d.input.pointerLockedActive);
      if (d.downed()) {
        d.actionBar.setInteractAvailable(false);
      }
    },
  };
}
