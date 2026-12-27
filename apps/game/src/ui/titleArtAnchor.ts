/** Matches `.title-art-plate` background — keep in sync with main.css */
export const TITLE_KEY_ART_URL = '/ui/title/campfire-hetman.webp';

/** Normalized campfire center on `campfire-hetman.webp` (tune if art swaps). */
const FIRE_U = 0.42;
const FIRE_V = 0.7;

/** Same as `background-position: center 35%` on the plate. */
const BG_ALIGN_X = 0.5;
const BG_ALIGN_Y = 0.35;

let imageSize: { w: number; h: number } | null = null;
let imagePromise: Promise<{ w: number; h: number }> | null = null;

function loadTitleImageSize(): Promise<{ w: number; h: number }> {
  if (imageSize) return Promise.resolve(imageSize);
  if (!imagePromise) {
    imagePromise = new Promise((resolve, reject) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        imageSize = {
          w: img.naturalWidth || 1,
          h: img.naturalHeight || 1,
        };
        resolve(imageSize);
      };
      img.onerror = () => reject(new Error(`title art failed: ${TITLE_KEY_ART_URL}`));
      img.src = TITLE_KEY_ART_URL;
    });
  }
  return imagePromise;
}

/** Map image UV to a point in `cover` + percent-aligned box (plate or art). */
function coverPointPx(
  boxW: number,
  boxH: number,
  iw: number,
  ih: number,
  u: number,
  v: number,
): { x: number; y: number; scale: number } {
  const scale = Math.max(boxW / iw, boxH / ih);
  const rw = iw * scale;
  const rh = ih * scale;
  const left = BG_ALIGN_X * boxW - BG_ALIGN_X * rw;
  const top = BG_ALIGN_Y * boxH - BG_ALIGN_Y * rh;
  return {
    x: left + u * rw,
    y: top + v * rh,
    scale,
  };
}

export type TitleArtAnchorTargets = {
  /** Ken Burns layer — hearth lives here. */
  plate: HTMLElement;
  hearth: HTMLElement;
  /** Full-bleed shell coords for veil soft spot (optional). */
  shell?: HTMLElement;
  veil?: HTMLElement;
};

/**
 * Pin hearth to the painted campfire for any viewport + `background-size: cover`.
 * Re-run on resize; hearth is `%` inside the plate so Ken Burns keeps lock.
 */
export function bindTitleArtAnchor(targets: TitleArtAnchorTargets): () => void {
  const { plate, shell, veil } = targets;

  let iw = 1;
  let ih = 1;
  let fireLocal = { x: 0, y: 0, scale: 1 };
  let hearthSpan = 96;

  const syncPlate = (): void => {
    const pw = plate.clientWidth;
    const ph = plate.clientHeight;
    if (pw < 1 || ph < 1) return;

    fireLocal = coverPointPx(pw, ph, iw, ih, FIRE_U, FIRE_V);
    hearthSpan = Math.max(56, Math.min(220, fireLocal.scale * ih * 0.16));

    const xPct = (fireLocal.x / pw) * 100;
    const yPct = (fireLocal.y / ph) * 100;

    plate.style.setProperty('--hearth-x', `${xPct}%`);
    plate.style.setProperty('--hearth-y', `${yPct}%`);
    plate.style.setProperty('--hearth-w', `${hearthSpan}px`);
    plate.style.setProperty('--hearth-h', `${hearthSpan * 0.62}px`);
    plate.style.transformOrigin = `${xPct}% ${yPct}%`;
  };

  const syncVeil = (): void => {
    if (!shell || !veil) return;
    const pw = plate.clientWidth;
    const ph = plate.clientHeight;
    if (pw < 1 || ph < 1) return;

    const shellRect = shell.getBoundingClientRect();
    const plateRect = plate.getBoundingClientRect();
    const fx = plateRect.left + (fireLocal.x / pw) * plateRect.width;
    const fy = plateRect.top + (fireLocal.y / ph) * plateRect.height;
    const shellX = ((fx - shellRect.left) / shellRect.width) * 100;
    const shellY = ((fy - shellRect.top) / shellRect.height) * 100;
    veil.style.setProperty('--title-fire-x', `${shellX}%`);
    veil.style.setProperty('--title-fire-y', `${shellY}%`);
    const rx = Math.max(8, Math.min(22, (hearthSpan / shellRect.width) * 100 * 0.85));
    veil.style.setProperty('--title-fire-rx', `${rx}%`);
    veil.style.setProperty('--title-fire-ry', `${rx * 0.75}%`);
  };

  const applyLayout = async (): Promise<void> => {
    try {
      const size = await loadTitleImageSize();
      iw = size.w;
      ih = size.h;
    } catch {
      return;
    }
    syncPlate();
    syncVeil();
  };

  // The plate's Ken Burns drift is slow (55 s), so the veil needs a few syncs
  // a second, and none while the title is hidden.
  const VEIL_SYNC_MS = 250;
  let veilTimer = 0;
  const startVeilSync = (): void => {
    if (!veilTimer) veilTimer = window.setInterval(syncVeil, VEIL_SYNC_MS);
  };
  const stopVeilSync = (): void => {
    window.clearInterval(veilTimer);
    veilTimer = 0;
  };
  const titleShown = (): boolean =>
    !shell || getComputedStyle(shell).visibility !== 'hidden';
  const onShellTransition = (e: TransitionEvent): void => {
    if (e.target !== shell || !veil) return;
    if (titleShown()) {
      syncVeil();
      startVeilSync();
    } else {
      stopVeilSync();
    }
  };

  const ro = new ResizeObserver(() => {
    syncPlate();
    syncVeil();
  });
  ro.observe(plate);
  if (shell) ro.observe(shell);
  shell?.addEventListener('transitionend', onShellTransition);
  if (shell && veil && titleShown()) startVeilSync();

  void applyLayout();

  return () => {
    stopVeilSync();
    shell?.removeEventListener('transitionend', onShellTransition);
    ro.disconnect();
  };
}