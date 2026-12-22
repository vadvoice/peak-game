import {
  COMBAT_TUNING,
  type CombatHealth,
  type HostileArchetype,
} from '@peak/game-config';
import type { EnemyPhase } from '../ai/enemyBrain';
import type { Damageable } from '../combat/melee';
import { createHpHud, type HpHud } from './hpHud';

export type HudHostile = Damageable &
  CombatHealth & {
    archetype: HostileArchetype;
    brain: { phase: EnemyPhase };
  };

export type CombatHud = HpHud & {
  /** The hero struck this unit; hostiles take over the target bar. */
  noteHeroHit: (target: Damageable) => void;
  /** Call once per rendered frame. */
  update: (
    dt: number,
    hero: { x: number; z: number },
    hostiles: readonly HudHostile[],
  ) => void;
};

const NAMES: Record<HostileArchetype, string> = {
  shieldGuard: 'Shield Guard',
  twoHandBrute: 'Brute',
  lightRaider: 'Raider',
};

function fighting(h: HudHostile): boolean {
  const phase = h.brain.phase;
  return !h.isDead && phase !== 'duty' && phase !== 'alert';
}

/** Hero HP bar plus an auto-hiding bar for the hostile being fought. */
export function createCombatHud(parent: HTMLElement): CombatHud {
  const hpHud = createHpHud(parent);

  const root = document.createElement('div');
  root.id = 'target-hud';
  const name = document.createElement('div');
  name.className = 'hp-accent';
  const track = document.createElement('div');
  track.className = 'hp-bar-track';
  const fill = document.createElement('div');
  fill.className = 'hp-bar-fill';
  track.appendChild(fill);
  root.append(name, track);
  parent.appendChild(root);

  let struck: Damageable | null = null;
  let holdLeft = 0;
  let shown: HudHostile | null = null;
  let shownHp = -1;

  const nearest = (
    hero: { x: number; z: number },
    hostiles: readonly HudHostile[],
  ): HudHostile | null => {
    let best: HudHostile | null = null;
    let bestDist: number = COMBAT_TUNING.hud.engageRadiusM;
    for (const h of hostiles) {
      if (!fighting(h)) continue;
      const p = h.position();
      const dist = Math.hypot(p.x - hero.x, p.z - hero.z);
      if (dist <= bestDist) {
        bestDist = dist;
        best = h;
      }
    }
    return best;
  };

  return {
    ...hpHud,
    noteHeroHit(target) {
      if (target.team !== 'hostile') return;
      struck = target;
      holdLeft = target.alive
        ? COMBAT_TUNING.hud.holdSec
        : COMBAT_TUNING.hud.killLingerSec;
    },
    update(dt, hero, hostiles) {
      holdLeft = Math.max(0, holdLeft - dt);
      const held =
        holdLeft > 0
          ? hostiles.find((h) => h === struck && (h.isDead || fighting(h)))
          : undefined;
      const target = held ?? nearest(hero, hostiles);
      if (target !== shown) {
        shown = target;
        shownHp = -1;
        root.classList.toggle('is-visible', !!target);
        if (target) name.textContent = NAMES[target.archetype];
      }
      if (target && target.hp !== shownHp) {
        shownHp = target.hp;
        fill.style.width = `${(shownHp / target.maxHp) * 100}%`;
      }
    },
  };
}
