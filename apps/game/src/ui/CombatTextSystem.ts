import * as THREE from 'three';
import { COMBAT_TUNING, type CombatTextType } from '@peak/game-config';

export type CombatTextSpawn = {
  /** World-space impact point. Copied, so callers may reuse the object. */
  position: { x: number; y: number; z: number };
  amount: number;
  type: CombatTextType;
  /** Word shown instead of the number (e.g. EXHAUSTED); `amount` is ignored then. */
  label?: string;
};

type Slot = {
  el: HTMLSpanElement;
  active: boolean;
  age: number;
  x: number;
  y: number;
  z: number;
  jitterX: number;
  scale: number;
  /** Mirrors what is written to the DOM; writes happen only on change. */
  shown: boolean;
  lastPx: number;
  lastPy: number;
  lastScale: number;
  lastOpacity: number;
};

const _world = new THREE.Vector3();

/** Overshoot scale-in: 0 → peak → 1 over `popSec`. */
export function popScale(age: number): number {
  const { popSec, popPeak } = COMBAT_TUNING.text;
  const u = age / popSec;
  if (u >= 1) return 1;
  // Most of the pop is the rise; the rest settles back.
  return u < 0.6
    ? (u / 0.6) * popPeak
    : popPeak + ((u - 0.6) / 0.4) * (1 - popPeak);
}

/** Pooled floating damage / heal numbers in a DOM layer over the canvas. */
export class CombatTextSystem {
  private readonly root = document.createElement('div');
  private readonly slots: Slot[] = [];
  private readonly reduced = window.matchMedia(
    '(prefers-reduced-motion: reduce)',
  ).matches;
  private side = 1;
  private width = window.innerWidth;
  private height = window.innerHeight;
  private readonly onResize = (): void => {
    this.width = window.innerWidth;
    this.height = window.innerHeight;
  };

  constructor(parent: HTMLElement) {
    this.root.id = 'combat-text';
    this.root.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < COMBAT_TUNING.text.pool; i += 1) {
      const el = document.createElement('span');
      this.root.appendChild(el);
      this.slots.push({
        el,
        active: false,
        age: 0,
        x: 0,
        y: 0,
        z: 0,
        jitterX: 0,
        scale: 1,
        shown: false,
        lastPx: NaN,
        lastPy: NaN,
        lastScale: NaN,
        lastOpacity: NaN,
      });
    }
    parent.appendChild(this.root);
    window.addEventListener('resize', this.onResize);
  }

  spawn({ position, amount, type, label }: CombatTextSpawn): void {
    if (label === undefined && !(amount > 0)) return;
    const cfg = COMBAT_TUNING.text;
    // A free slot, else the oldest number on screen.
    let slot = this.slots[0]!;
    for (const s of this.slots) {
      if (!s.active) {
        slot = s;
        break;
      }
      if (s.age > slot.age) slot = s;
    }
    const style = cfg.types[type];
    slot.active = true;
    slot.age = 0;
    slot.lastPx = slot.lastPy = slot.lastScale = slot.lastOpacity = NaN;
    slot.x = position.x;
    slot.y = position.y;
    slot.z = position.z;
    // Alternate sides, so back-to-back hits never land on each other.
    this.side = -this.side;
    slot.jitterX = this.side * (0.5 + Math.random() * 0.5) * cfg.jitterPx;
    slot.scale = style.scale;
    slot.el.textContent = label ?? String(Math.max(1, Math.round(amount)));
    slot.el.style.color = style.color;
  }

  /** Call after the camera has moved this frame. */
  update(dt: number, camera: THREE.Camera): void {
    const cfg = COMBAT_TUNING.text;
    let synced = false;
    for (const s of this.slots) {
      if (!s.active) continue;
      if (!synced) {
        // The renderer only refreshes the view matrix later, at draw time.
        camera.updateMatrixWorld();
        synced = true;
      }
      const style = s.el.style;
      s.age += dt;
      if (s.age >= cfg.lifeSec) {
        s.active = false;
        if (s.shown) {
          style.visibility = 'hidden';
          s.shown = false;
        }
        continue;
      }
      const left = 1 - s.age / cfg.lifeSec;
      const rise = this.reduced ? 0 : cfg.driftM * (1 - left * left * left);
      _world.set(s.x, s.y + rise, s.z);
      const dist = _world.distanceTo(camera.position);
      _world.project(camera);
      if (_world.z > 1 || Math.abs(_world.x) > 1 || Math.abs(_world.y) > 1) {
        if (s.shown) {
          style.visibility = 'hidden';
          s.shown = false;
        }
        continue;
      }
      const near = THREE.MathUtils.clamp(
        cfg.refDistanceM / Math.max(dist, 0.01),
        cfg.minDistanceScale,
        cfg.maxDistanceScale,
      );
      const px = (_world.x * 0.5 + 0.5) * this.width + s.jitterX;
      const py = (0.5 - _world.y * 0.5) * this.height;
      const scale = s.scale * near * (this.reduced ? 1 : popScale(s.age));
      // Sub-pixel and sub-milli-scale moves are invisible; skip the string build and style write.
      // Negated form so NaN (never written yet) counts as changed.
      if (
        !(
          Math.abs(px - s.lastPx) < 0.5 &&
          Math.abs(py - s.lastPy) < 0.5 &&
          Math.abs(scale - s.lastScale) < 0.001
        )
      ) {
        s.lastPx = px;
        s.lastPy = py;
        s.lastScale = scale;
        style.transform = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0) translate(-50%, -50%) scale(${scale.toFixed(3)})`;
      }
      const opacity = Math.round(Math.min(1, (cfg.lifeSec - s.age) / cfg.fadeSec) * 100) / 100;
      if (opacity !== s.lastOpacity) {
        s.lastOpacity = opacity;
        style.opacity = String(opacity);
      }
      if (!s.shown) {
        style.visibility = 'visible';
        s.shown = true;
      }
    }
  }

  dispose(): void {
    window.removeEventListener('resize', this.onResize);
    this.root.remove();
    this.slots.length = 0;
  }
}
