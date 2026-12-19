export type BootPhaseId =
  | 'shell'
  | 'engine'
  | 'criticalWorld'
  | 'criticalActors'
  | 'audioCore'
  | 'ready'
  | 'background';

const PHASE_LABEL: Record<BootPhaseId, string> = {
  shell: 'Opening the Sich…',
  engine: 'Lighting the forge…',
  criticalWorld: 'Raising the khutir…',
  criticalActors: 'Mustering the host…',
  audioCore: 'Tuning the horns…',
  ready: 'Ready',
  background: 'Dressing the steppe…',
};

/** Honest stage weights — sum = 1 for the critical path before Play. */
const PHASE_WEIGHT: Record<BootPhaseId, number> = {
  shell: 0.02,
  engine: 0.18,
  criticalWorld: 0.4,
  criticalActors: 0.35,
  audioCore: 0.05,
  ready: 0,
  background: 0,
};

import { bindTitleArtAnchor } from './titleArtAnchor';

export type GameShell = {
  root: HTMLElement;
  setPhase: (phase: BootPhaseId, localProgress?: number) => void;
  setReady: () => void;
  waitForPlay: () => Promise<void>;
  enterPlaying: () => void;
  isPlaying: () => boolean;
};

/**
 * DOM title / start shell. Mount before heavy awaits so brand paints early.
 * Play stays disabled until `setReady`; click unlocks enter.
 */
export function createGameShell(parent: HTMLElement): GameShell {
  const root = document.createElement('div');
  root.id = 'game-shell';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', 'Volya title');

  const art = document.createElement('div');
  art.className = 'title-art';
  art.setAttribute('aria-hidden', 'true');

  const plate = document.createElement('div');
  plate.className = 'title-art-plate';
  art.appendChild(plate);

  const hearth = document.createElement('div');
  hearth.className = 'title-hearth';
  hearth.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < 7; i++) {
    const ember = document.createElement('span');
    ember.className = 'title-ember';
    hearth.appendChild(ember);
  }
  plate.appendChild(hearth);

  const veil = document.createElement('div');
  veil.className = 'title-veil';

  const panel = document.createElement('div');
  panel.className = 'title-panel';

  const brand = document.createElement('h1');
  brand.className = 'title-brand';
  brand.textContent = 'Volya';

  const tagline = document.createElement('p');
  tagline.className = 'title-tagline';
  tagline.textContent = 'Muster the brotherhood. Seek the reason. Deliver justice.';

  const playBtn = document.createElement('button');
  playBtn.type = 'button';
  playBtn.className = 'title-play';
  playBtn.textContent = 'Play';
  playBtn.disabled = true;

  const status = document.createElement('p');
  status.className = 'title-status';
  status.textContent = PHASE_LABEL.shell;

  const track = document.createElement('div');
  track.className = 'title-progress-track';
  track.setAttribute('role', 'progressbar');
  track.setAttribute('aria-valuemin', '0');
  track.setAttribute('aria-valuemax', '100');
  track.setAttribute('aria-valuenow', '0');

  const fill = document.createElement('div');
  fill.className = 'title-progress-fill';
  track.appendChild(fill);

  panel.append(brand, tagline, playBtn, status, track);
  root.append(art, veil, panel);
  parent.appendChild(root);

  const stopTitleAnchor = bindTitleArtAnchor({
    plate,
    hearth,
    shell: root,
    veil,
  });

  let playing = false;
  let ready = false;
  let completedWeight = 0;
  let resolvePlay: (() => void) | null = null;

  const paintProgress = (fraction: number): void => {
    const pct = Math.round(Math.min(1, Math.max(0, fraction)) * 100);
    fill.style.width = `${pct}%`;
    track.setAttribute('aria-valuenow', String(pct));
  };

  const setPhase = (phase: BootPhaseId, localProgress = 1): void => {
    if (playing && phase !== 'background') return;
    status.textContent = PHASE_LABEL[phase];

    if (phase === 'background') {
      // Soft post-enter bar; do not rewrite critical totals.
      paintProgress(0.92 + 0.08 * Math.min(1, Math.max(0, localProgress)));
      return;
    }
    if (phase === 'ready') {
      paintProgress(1);
      return;
    }

    const order: BootPhaseId[] = [
      'shell',
      'engine',
      'criticalWorld',
      'criticalActors',
      'audioCore',
    ];
    const idx = order.indexOf(phase);
    if (idx < 0) return;
    let done = 0;
    for (let i = 0; i < idx; i++) {
      done += PHASE_WEIGHT[order[i]!];
    }
    const local = Math.min(1, Math.max(0, localProgress));
    done += PHASE_WEIGHT[phase] * local;
    completedWeight = Math.max(completedWeight, done);
    paintProgress(completedWeight);
  };

  setPhase('shell', 1);

  const setReady = (): void => {
    ready = true;
    setPhase('ready', 1);
    paintProgress(1);
    playBtn.disabled = false;
    playBtn.focus();
  };

  const waitForPlay = (): Promise<void> => {
    if (playing) return Promise.resolve();
    return new Promise((resolve) => {
      resolvePlay = resolve;
      if (ready && document.activeElement !== playBtn) playBtn.focus();
    });
  };

  const enterPlaying = (): void => {
    if (playing) return;
    playing = true;
    stopTitleAnchor();
    root.classList.add('is-playing');
    root.setAttribute('aria-hidden', 'true');
    playBtn.disabled = true;
    resolvePlay?.();
    resolvePlay = null;
  };

  playBtn.addEventListener('click', () => {
    if (!ready || playing) return;
    enterPlaying();
  });

  // Title eats keyboard until Play so WASD does not leak into a half-booted scene.
  const blockKeys = (e: KeyboardEvent): void => {
    if (playing) return;
    if (e.key === 'Enter' || e.key === ' ') {
      if (ready) {
        e.preventDefault();
        enterPlaying();
      }
      return;
    }
    e.preventDefault();
    e.stopPropagation();
  };
  window.addEventListener('keydown', blockKeys, true);

  return {
    root,
    setPhase,
    setReady,
    waitForPlay,
    enterPlaying,
    isPlaying: () => playing,
  };
}
