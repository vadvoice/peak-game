import * as THREE from 'three';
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
  /** The hero struck this unit; its overhead bar stays up for a while. */
  noteHeroHit: (target: Damageable) => void;
  /** Call once per rendered frame: advances bar timers. */
  update: (dt: number, hostiles: readonly HudHostile[]) => void;
  /** Call after the camera has moved this frame: projects bars to screen. */
  render: (camera: THREE.Camera) => void;
};

type Bar = {
  hostile: HudHostile;
  el: HTMLDivElement;
  fill: HTMLDivElement;
  /** Seconds left; the bar fades over the last fadeSec. */
  timer: number;
  shown: boolean;
  shownHp: number;
  /** Last values written to the DOM; writes happen only on change. */
  lastPx: number;
  lastPy: number;
  lastOpacity: number;
};

const _anchor = new THREE.Vector3();

function fighting(h: HudHostile): boolean {
  const phase = h.brain.phase;
  return !h.isDead && phase !== 'duty' && phase !== 'alert';
}

/**
 * Hero HP bar plus a thin world-anchored HP bar over each hostile that is
 * fighting or was recently struck. Bars are pooled per hostile (the lab's
 * hostile set is fixed), so nothing is allocated per frame.
 */
export function createCombatHud(parent: HTMLElement): CombatHud {
  const hpHud = createHpHud(parent);

  const layer = document.createElement('div');
  layer.id = 'enemy-hp-layer';
  layer.setAttribute('aria-hidden', 'true');
  parent.appendChild(layer);

  const bars = new Map<Damageable, Bar>();
  const cfg = COMBAT_TUNING.hud;

  const barFor = (h: HudHostile): Bar => {
    let bar = bars.get(h);
    if (!bar) {
      const el = document.createElement('div');
      el.className = 'enemy-hp';
      el.style.width = `${cfg.archetypeWidthPx[h.archetype]}px`;
      el.style.height = `${cfg.barHeightPx}px`;
      const fill = document.createElement('div');
      fill.className = 'enemy-hp-fill';
      fill.style.background = cfg.barColor;
      el.appendChild(fill);
      layer.appendChild(el);
      bar = {
        hostile: h,
        el,
        fill,
        timer: 0,
        shown: false,
        shownHp: -1,
        lastPx: NaN,
        lastPy: NaN,
        lastOpacity: NaN,
      };
      bars.set(h, bar);
    }
    return bar;
  };

  return {
    ...hpHud,
    noteHeroHit(target) {
      if (target.team !== 'hostile') return;
      // Shortcut: a killing blow sets no timer, so the bar disappears on death
      // instead of lingering. Upgrade to a short death fade if playtests want it.
      barFor(target as HudHostile).timer = target.alive ? cfg.holdSec : 0;
    },
    update(dt, hostiles) {
      for (const h of hostiles) {
        const bar = barFor(h);
        if (h.isDead) {
          bar.timer = 0;
        } else if (fighting(h)) {
          // Fighting keeps the bar at full opacity; it only starts to age on leaving.
          bar.timer = cfg.holdSec;
        } else {
          bar.timer = Math.max(0, bar.timer - dt);
        }
      }
    },
    render(camera) {
      let synced = false;
      for (const bar of bars.values()) {
        const h = bar.hostile;
        if (bar.timer <= 0) {
          if (bar.shown) {
            bar.el.style.visibility = 'hidden';
            bar.shown = false;
          }
          continue;
        }
        if (!synced) {
          // The renderer refreshes the view matrix only at draw time.
          camera.updateMatrixWorld();
          synced = true;
        }
        const p = h.position();
        _anchor.set(p.x, p.y + cfg.anchorOffsetM, p.z).project(camera);
        if (_anchor.z > 1 || Math.abs(_anchor.x) > 1 || Math.abs(_anchor.y) > 1) {
          if (bar.shown) bar.el.style.visibility = 'hidden';
          bar.shown = false;
          continue;
        }
        const px = (_anchor.x * 0.5 + 0.5) * window.innerWidth;
        const py = (0.5 - _anchor.y * 0.5) * window.innerHeight;
        if (h.hp !== bar.shownHp) {
          bar.shownHp = h.hp;
          bar.fill.style.width = `${(h.hp / h.maxHp) * 100}%`;
        }
        if (Math.abs(px - bar.lastPx) >= 0.5 || Math.abs(py - bar.lastPy) >= 0.5) {
          bar.lastPx = px;
          bar.lastPy = py;
          bar.el.style.transform = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0) translate(-50%, -50%)`;
        }
        const opacity = Math.round(Math.min(1, bar.timer / cfg.fadeSec) * 100) / 100;
        if (opacity !== bar.lastOpacity) {
          bar.lastOpacity = opacity;
          bar.el.style.opacity = String(opacity);
        }
        if (!bar.shown) bar.el.style.visibility = 'visible';
        bar.shown = true;
      }
    },
  };
}
