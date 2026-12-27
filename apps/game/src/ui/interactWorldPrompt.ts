import * as THREE from 'three';

/** World-space Y offsets above interactable roots (m). */
export const INTERACT_ANCHOR_PICKUP_Y = 0.35;
export const INTERACT_ANCHOR_CHEST_Y = 0.85;
export const INTERACT_ANCHOR_VILLAGER_Y = 1.65;

const EDGE_PAD = 0.08;

export type InteractWorldPrompt = {
  setAnchor: (x: number, y: number, z: number) => void;
  clearAnchor: () => void;
  /** Project anchor to screen; call after camera move each frame. */
  layout: (camera: THREE.Camera, canvas: HTMLCanvasElement) => void;
  pulse: () => void;
  /** Replace the chip text (default 'E'). */
  setText: (text: string) => void;
  /** Hold bar 0..1 under the chip; null hides it. */
  setProgress: (v: number | null) => void;
};

export function createInteractWorldPrompt(parent: HTMLElement): InteractWorldPrompt {
  const root = document.createElement('div');
  root.id = 'interact-world-prompt';
  root.className = 'interact-world-prompt';
  root.setAttribute('role', 'img');
  root.setAttribute('aria-label', 'Press E to interact');
  root.hidden = true;

  const key = document.createElement('span');
  key.className = 'interact-world-prompt-key';
  key.textContent = 'E';
  const bar = document.createElement('span');
  bar.className = 'interact-world-prompt-bar';
  bar.hidden = true;
  const fill = document.createElement('span');
  fill.className = 'interact-world-prompt-bar-fill';
  bar.append(fill);
  root.append(key, bar);
  parent.appendChild(root);

  const world = new THREE.Vector3();
  const ndc = new THREE.Vector3();
  let hasAnchor = false;
  let lastLeft = NaN;
  let lastTop = NaN;
  let shown = false; // root starts hidden
  const setHidden = (hidden: boolean): void => {
    if (hidden === !shown) return;
    shown = !hidden;
    root.hidden = hidden;
  };
  // Canvas rect is cached: reading getBoundingClientRect every frame forces layout.
  let rectCanvas: HTMLCanvasElement | null = null;
  let rect: DOMRect | null = null;
  const invalidateRect = (): void => {
    rect = null;
  };
  window.addEventListener('resize', invalidateRect, { passive: true });
  window.addEventListener('scroll', invalidateRect, { passive: true });

  const setAnchor = (x: number, y: number, z: number): void => {
    world.set(x, y, z);
    hasAnchor = true;
  };

  const clearAnchor = (): void => {
    hasAnchor = false;
    setHidden(true);
  };

  const layout = (camera: THREE.Camera, canvas: HTMLCanvasElement): void => {
    if (!hasAnchor) {
      setHidden(true);
      return;
    }

    camera.updateMatrixWorld();
    ndc.copy(world).project(camera);
    if (ndc.z > 1 || ndc.z < -1) {
      setHidden(true);
      return;
    }

    if (rect === null || rectCanvas !== canvas) {
      rectCanvas = canvas;
      rect = canvas.getBoundingClientRect();
    }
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
      setHidden(true);
      return;
    }

    setHidden(false);
    // Position changes are sub-pixel most frames; skip the style write unless the pixel moved.
    const left = Math.round(px * 2) / 2;
    const top = Math.round(py * 2) / 2;
    if (left !== lastLeft) {
      lastLeft = left;
      root.style.left = `${left}px`;
    }
    if (top !== lastTop) {
      lastTop = top;
      root.style.top = `${top}px`;
    }
  };

  const pulse = (): void => {
    root.classList.remove('is-pulse');
    void root.offsetWidth;
    root.classList.add('is-pulse');
  };

  const setText = (text: string): void => {
    key.textContent = text;
  };

  let progress: number | null = null;
  const setProgress = (v: number | null): void => {
    if (v === progress) return;
    progress = v;
    bar.hidden = v === null;
    if (v !== null) fill.style.transform = `scaleX(${v})`;
  };

  return { setAnchor, clearAnchor, layout, pulse, setText, setProgress };
}