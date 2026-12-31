import * as THREE from 'three';

const EDGE_PAD = 0.08;
const SVG_NS = 'http://www.w3.org/2000/svg';
/** Corner radius of the outline (px), matching the chip's rounded corners. */
const CORNER = 6;
/** Half the chip's border (px): the outline runs along the border's centre line. */
const INSET = 1;
/** Tooltip outline in a w x h box from the top centre, clockwise (SVG y is down, so the top edge going right is clockwise). */
function outlineD(w: number, h: number): string {
  const r = CORNER;
  const x0 = INSET;
  const y0 = INSET;
  const x1 = w - INSET;
  const y1 = h - INSET;
  const cx = w / 2;
  return [
    `M ${cx} ${y0} H ${x1 - r}`,
    `A ${r} ${r} 0 0 1 ${x1} ${y0 + r} V ${y1 - r}`,
    `A ${r} ${r} 0 0 1 ${x1 - r} ${y1} H ${x0 + r}`,
    `A ${r} ${r} 0 0 1 ${x0} ${y1 - r} V ${y0 + r}`,
    `A ${r} ${r} 0 0 1 ${x0 + r} ${y0} H ${cx}`,
  ].join(' ');
}

export type InteractWorldPrompt = {
  setAnchor: (x: number, y: number, z: number) => void;
  clearAnchor: () => void;
  /** Project anchor to screen; call after camera move each frame. */
  layout: (camera: THREE.Camera, canvas: HTMLCanvasElement) => void;
  pulse: () => void;
  /** Hold action on or off. On: the empty outline shows before any press, so the hold is visible up front. */
  setHold: (on: boolean) => void;
  /** Hold progress 0..1: presses the key and fills the outline; null releases it (the outline stays only while a hold is on). */
  setProgress: (v: number | null) => void;
  /** Hold finished: the outline dissolves outward and fades. */
  complete: () => void;
  /** Cost pips under the chip (coins); null hides them. Dim when the wallet cannot pay. */
  setCost: (n: number | null, affordable: boolean) => void;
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
  // Hold outline traced around the tooltip box; it fills clockwise from the top centre while E is held.
  const bar = document.createElementNS(SVG_NS, 'svg');
  bar.setAttribute('class', 'interact-world-prompt-bar');
  bar.setAttribute('aria-hidden', 'true');
  bar.setAttribute('hidden', '');
  const track = document.createElementNS(SVG_NS, 'path');
  track.setAttribute('pathLength', '100');
  track.setAttribute('class', 'interact-world-prompt-bar-track');
  const fill = document.createElementNS(SVG_NS, 'path');
  fill.setAttribute('pathLength', '100');
  fill.setAttribute('class', 'interact-world-prompt-bar-fill');
  fill.setAttribute('stroke-dasharray', '100');
  fill.setAttribute('stroke-dashoffset', '100');
  bar.append(track, fill);
  // Cost pips: one dot per coin, under the chip. Visual only, so the chip stays E-only.
  const cost = document.createElement('div');
  cost.className = 'interact-world-prompt-cost';
  cost.hidden = true;
  root.append(key, bar, cost);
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

  // Outline box = the chip's border box. Observed, so a later size change (font load, text) never leaves it stale.
  const sizeBar = (): void => {
    const w = root.offsetWidth;
    const h = root.offsetHeight;
    bar.setAttribute('viewBox', `0 0 ${w} ${h}`);
    bar.setAttribute('width', String(w));
    bar.setAttribute('height', String(h));
    const d = outlineD(w, h);
    track.setAttribute('d', d);
    fill.setAttribute('d', d);
  };
  new ResizeObserver(sizeBar).observe(root);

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

  let holdOn = false;
  let progress: number | null = null;
  let dissolving = false;
  // The outline shows while a hold is on (the empty track is the affordance), while E is pressed, or while it dissolves.
  const syncBar = (): void => {
    const on = holdOn || progress !== null || dissolving;
    if (on) bar.removeAttribute('hidden');
    else bar.setAttribute('hidden', '');
    // The outline replaces the chip's amber border while it shows, so the track and fill read against it.
    root.classList.toggle('has-outline', on);
  };
  const setFill = (v: number): void => {
    fill.setAttribute('stroke-dashoffset', String(100 * (1 - v)));
  };
  const onDissolved = (): void => {
    dissolving = false;
    bar.classList.remove('is-dissolve');
    setFill(0);
    syncBar();
  };

  const setHold = (on: boolean): void => {
    if (on === holdOn) return;
    holdOn = on;
    syncBar();
  };

  const setProgress = (v: number | null): void => {
    if (v === progress) return;
    progress = v;
    root.classList.toggle('is-held', v !== null);
    // A new press or a release cancels a dissolve still running.
    dissolving = false;
    bar.classList.remove('is-dissolve');
    bar.removeEventListener('animationend', onDissolved);
    setFill(v ?? 0);
    syncBar();
  };

  const complete = (): void => {
    progress = null;
    root.classList.remove('is-held');
    // Off screen nothing animates, so go straight to the idle state rather than leave a stale outline.
    if (root.hidden) {
      setFill(0);
      syncBar();
      return;
    }
    dissolving = true;
    setFill(1);
    bar.removeAttribute('hidden');
    void bar.getBoundingClientRect(); // restart the CSS animation on a repeat hold
    bar.classList.add('is-dissolve');
    bar.addEventListener('animationend', onDissolved, { once: true });
  };

  let costN: number | null = null;
  const setCost = (n: number | null, affordable: boolean): void => {
    root.classList.toggle('is-unaffordable', n !== null && !affordable);
    if (n === costN) return;
    costN = n;
    cost.hidden = n === null;
    if (n === null) {
      cost.replaceChildren();
      return;
    }
    const pips: HTMLElement[] = [];
    for (let i = 0; i < n; i++) {
      const pip = document.createElement('i');
      pip.className = 'interact-world-prompt-pip';
      pips.push(pip);
    }
    cost.replaceChildren(...pips);
  };

  return { setAnchor, clearAnchor, layout, pulse, setHold, setProgress, complete, setCost };
}
