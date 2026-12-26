import type { CombatEvent } from '../combat/events';
import type { Enemy } from '../units/enemy';
import type { GateBanner } from '../world/banner';
import type { ObjectiveHud } from '../ui/objectiveHud';
import type { OrderToast } from '../ui/orderToast';
import { playVictory } from '../audio/sfx';

export type Encounter = {
  hostiles: Enemy[];
  kills: number;
  falls: number;
  won: boolean;
  elapsed: number;
  total: number;
  /** Call when a hostile dies. */
  onKill: () => void;
  /** Soft-fail: surviving guards heal + return home; kills persist. */
  onMainCharacterDown: () => void;
  /** Full restart (Enter). */
  restart: () => void;
  update: (dt: number) => void;
  /** Drain helper for combat kill events against hostiles. */
  handleCombatEvent: (ev: CombatEvent) => void;
};

export function createEncounter(opts: {
  hostiles: Enemy[];
  banner: GateBanner;
  objective: ObjectiveHud;
  toast: OrderToast;
}): Encounter {
  const { hostiles, banner, objective, toast } = opts;
  const total = hostiles.length;
  let kills = 0;
  let falls = 0;
  let won = false;
  let elapsed = 0;
  let winToastAt = 0;

  const refreshHud = (): void => {
    objective.set(kills, total);
  };

  refreshHud();

  const checkWin = (): void => {
    if (won) return;
    if (kills < total) return;
    won = true;
    banner.setCaptured(true);
    playVictory();
    toast.show('THE GATE IS OURS', undefined, 'star');
    winToastAt = 1.4;
  };

  return {
    hostiles,
    get kills() {
      return kills;
    },
    get falls() {
      return falls;
    },
    get won() {
      return won;
    },
    get elapsed() {
      return elapsed;
    },
    total,
    onKill() {
      kills = Math.min(total, kills + 1);
      refreshHud();
      checkWin();
    },
    onMainCharacterDown() {
      falls += 1;
      for (const e of hostiles) e.resetAliveHome();
    },
    restart() {
      kills = 0;
      falls = 0;
      won = false;
      elapsed = 0;
      winToastAt = 0;
      banner.reset();
      for (const e of hostiles) e.respawnHome();
      refreshHud();
      toast.show('Again!', undefined, 'return');
    },
    update(dt) {
      if (!won) elapsed += dt;
      banner.update(dt);
      if (winToastAt > 0) {
        winToastAt -= dt;
        if (winToastAt <= 0) {
          const secs = Math.round(elapsed);
          toast.show(`${secs}s · ${falls} fall${falls === 1 ? '' : 's'}`);
        }
      }
    },
    handleCombatEvent(ev) {
      if (ev.kind === 'kill' && ev.target.team === 'hostile') {
        // Count only once — Enemy.takeHit already flipped alive.
        kills = hostiles.filter((h) => !h.alive).length;
        refreshHud();
        checkWin();
      }
    },
  };
}
