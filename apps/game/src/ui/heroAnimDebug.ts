import * as THREE from 'three';
import type { AnimClipDebug } from '../units/characterAnimator';

const EDGE_PAD = 0.08;

export type HeroAnimDebug = {
  setVisible: (on: boolean) => void;
  visible: () => boolean;
  setAnchor: (x: number, y: number, z: number) => void;
  setState: (state: AnimClipDebug) => void;
  layout: (camera: THREE.Camera, canvas: HTMLCanvasElement) => void;
};

/** Compact chip text: loco alone, otherwise each live layer plus clip time. */
export function formatHeroAnimDebug(state: AnimClipDebug): string {
  const lines: string[] = [];
  if (state.full) {
    lines.push(`full  ${state.full}  ${state.fullTime.toFixed(2)}`);
  }
  if (state.upper) {
    lines.push(`upper  ${state.upper}  ${state.upperTime.toFixed(2)}`);
  }
  if (state.full || state.upper) {
    lines.push(`loco  ${state.loco}`);
  } else {
    lines.push(state.loco);
  }
  return lines.join('\n');
}

function assertHeroAnimDebugFormat(): void {
  const idle = formatHeroAnimDebug({
    loco: 'Idle_A',
    locoTime: 0,
    upper: null,
    upperTime: 0,
    full: null,
    fullTime: 0,
  });
  if (idle !== 'Idle_A') {
    throw new Error(`loco-only anim label was ${idle}`);
  }
  const swing = formatHeroAnimDebug({
    loco: 'Walking_B',
    locoTime: 0.1,
    upper: null,
    upperTime: 0,
    full: 'Melee_1H_Attack_Chop',
    fullTime: 0.42,
  });
  if (
    swing !== 'full  Melee_1H_Attack_Chop  0.42\nloco  Walking_B'
  ) {
    throw new Error(`swing anim label was ${swing}`);
  }
}

export function createHeroAnimDebug(parent: HTMLElement): HeroAnimDebug {
  assertHeroAnimDebugFormat();
  const root = document.createElement('div');
  root.id = 'hero-anim-debug';
  root.className = 'interact-world-prompt hero-anim-debug';
  root.setAttribute('role', 'status');
  root.setAttribute('aria-label', 'Hero animation');
  root.hidden = true;
  parent.appendChild(root);

  const world = new THREE.Vector3();
  const ndc = new THREE.Vector3();
  let on = false;
  let hasAnchor = false;

  return {
    visible: () => on,
    setVisible(next) {
      on = next;
      if (!on) {
        hasAnchor = false;
        root.hidden = true;
      }
    },
    setAnchor(x, y, z) {
      world.set(x, y, z);
      hasAnchor = true;
    },
    setState(state) {
      root.textContent = formatHeroAnimDebug(state);
    },
    layout(camera, canvas) {
      if (!on || !hasAnchor) {
        root.hidden = true;
        return;
      }

      camera.updateMatrixWorld();
      ndc.copy(world).project(camera);
      if (ndc.z > 1 || ndc.z < -1) {
        root.hidden = true;
        return;
      }

      const rect = canvas.getBoundingClientRect();
      const px = rect.left + ((ndc.x + 1) / 2) * rect.width;
      const py = rect.top + ((1 - ndc.y) / 2) * rect.height;

      const padX = rect.width * EDGE_PAD;
      const padY = rect.height * EDGE_PAD;
      if (
        px < rect.left + padX ||
        px > rect.right - padX ||
        py < rect.top + padY ||
        py > rect.bottom - padY
      ) {
        root.hidden = true;
        return;
      }

      root.hidden = false;
      root.style.left = `${px}px`;
      root.style.top = `${py}px`;
    },
  };
}
