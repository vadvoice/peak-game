import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import type { Enemy } from '../units/enemy';

export type ThreatKind = 'warning' | 'danger';

/**
 * Indicator for one hostile. Alarm (alert) or charge set → yellow `!`; windup → red flash.
 * Strike, recover and stagger are the fight itself, so they show nothing.
 */
export function threatKindOf(e: Pick<Enemy, 'alive' | 'brain'>): ThreatKind | null {
  if (!e.alive) return null;
  if (e.brain.phase === 'alert' || e.brain.chargeSetSec > 0) return 'warning';
  if (e.brain.phase === 'windup') return 'danger';
  return null;
}

export type ThreatTooltips = {
  /** Call once a frame after the enemies update. Tips go on the nearest marked hostiles to the hero. */
  update: (
    camera: THREE.Camera,
    canvas: HTMLCanvasElement,
    enemies: readonly Enemy[],
    hero: { x: number; z: number },
  ) => void;
};

export function createThreatTooltips(parent: HTMLElement): ThreatTooltips {
  const { headM, maxShown } = CONFIG.enemy.threatTip;
  const feetOff = CONFIG.enemy.capsuleHalfHeight + CONFIG.enemy.capsuleRadius;
  const chips: HTMLDivElement[] = [];
  for (let i = 0; i < maxShown; i++) {
    const chip = document.createElement('div');
    chip.className = 'threat-tip';
    chip.textContent = '!';
    chip.setAttribute('aria-hidden', 'true');
    chip.hidden = true;
    parent.appendChild(chip);
    chips.push(chip);
  }
  const marked: { kind: ThreatKind; d: number; p: { x: number; y: number; z: number } }[] = [];
  const world = new THREE.Vector3();
  const ndc = new THREE.Vector3();

  return {
    update(camera, canvas, enemies, hero) {
      marked.length = 0;
      for (const e of enemies) {
        const kind = threatKindOf(e);
        if (!kind) continue;
        const p = e.position();
        marked.push({ kind, d: Math.hypot(p.x - hero.x, p.z - hero.z), p });
      }
      marked.sort((a, b) => a.d - b.d);

      const rect = canvas.getBoundingClientRect();
      camera.updateMatrixWorld();
      for (let i = 0; i < chips.length; i++) {
        const chip = chips[i]!;
        const m = marked[i];
        if (!m) {
          chip.hidden = true;
          continue;
        }
        const p = m.p;
        world.set(p.x, p.y + feetOff + headM, p.z);
        ndc.copy(world).project(camera);
        const onScreen = ndc.z >= -1 && ndc.z <= 1 && Math.abs(ndc.x) <= 1 && Math.abs(ndc.y) <= 1;
        if (!onScreen) {
          chip.hidden = true;
          continue;
        }
        chip.hidden = false;
        // Only the danger flash has a style; the class toggles on a re-shown chip, so it restarts each windup.
        chip.classList.toggle('is-danger', m.kind === 'danger');
        chip.style.left = `${rect.left + ((ndc.x + 1) / 2) * rect.width}px`;
        chip.style.top = `${rect.top + ((1 - ndc.y) / 2) * rect.height}px`;
      }
    },
  };
}
