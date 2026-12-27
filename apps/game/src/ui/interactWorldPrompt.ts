import * as THREE from 'three';

const EDGE_PAD = 0.08;
const SVG_NS = 'http://www.w3.org/2000/svg';
const RING_R = 16;
const RING_LEN = 2 * Math.PI * RING_R;

export type InteractWorldPrompt = {
  setAnchor: (x: number, y: number, z: number) => void;
  clearAnchor: () => void;
  /** Project anchor to screen; call after camera move each frame. */
  layout: (camera: THREE.Camera, canvas: HTMLCanvasElement) => void;
  pulse: () => void;
  /** Replace the key text (default 'E'). */
  setText: (text: string) => void;
  /** Hold ring 0..1 around the key; null hides it. */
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
  // Circular hold ring around the key; it fills clockwise while E is held.
  const ring = document.createElementNS(SVG_NS, 'svg');
  ring.setAttribute('class', 'interact-world-prompt-ring');
  ring.setAttribute('viewBox', '0 0 40 40');
  ring.setAttribute('aria-hidden', 'true');
  ring.setAttribute('hidden', '');
  const track = document.createElementNS(SVG_NS, 'circle');
  track.setAttribute('cx', '20');
  track.setAttribute('cy', '20');
  track.setAttribute('r', String(RING_R));
  track.setAttribute('class', 'interact-world-prompt-ring-track');
  const arc = document.createElementNS(SVG_NS, 'circle');
  arc.setAttribute('cx', '20');
  arc.setAttribute('cy', '20');
  arc.setAttribute('r', String(RING_R));
  arc.setAttribute('class', 'interact-world-prompt-ring-fill');
  arc.setAttribute('stroke-dasharray', String(RING_LEN));
  arc.setAttribute('stroke-dashoffset', String(RING_LEN));
  ring.append(track, arc);
  key.append(ring);
  root.append(key);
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
    if (key.firstChild!.textContent !== text) key.firstChild!.textContent = text;
  };

  let progress: number | null = null;
  const setProgress = (v: number | null): void => {
    if (v === progress) return;
    progress = v;
    if (v === null) ring.setAttribute('hidden', '');
    else ring.removeAttribute('hidden');
    if (v !== null) arc.setAttribute('stroke-dashoffset', String(RING_LEN * (1 - v)));
  };

  return { setAnchor, clearAnchor, layout, pulse, setText, setProgress };
}
