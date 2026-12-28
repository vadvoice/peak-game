export type BootPhaseId =
  | 'engine'
  | 'criticalWorld'
  | 'criticalActors'
  | 'audioCore'
  | 'ready'
  | 'background';

const PHASE_LABEL: Record<BootPhaseId, string> = {
  engine: 'Lighting the forge…',
  criticalWorld: 'Raising the khutir…',
  criticalActors: 'Mustering the host…',
  audioCore: 'Tuning the horns…',
  ready: 'Ready',
  background: 'Dressing the steppe…',
};

/** Honest stage weights — sum = 1 for the critical path before entry. */
const PHASE_WEIGHT: Record<BootPhaseId, number> = {
  engine: 0.2,
  criticalWorld: 0.4,
  criticalActors: 0.35,
  audioCore: 0.05,
  ready: 0,
  background: 0,
};

const ORDER: BootPhaseId[] = ['engine', 'criticalWorld', 'criticalActors', 'audioCore'];

export type BootLoader = {
  setPhase: (phase: BootPhaseId, localProgress?: number) => void;
  /** Critical path done: the loader fades out and the scene starts. */
  setReady: () => void;
  /** Resolves when `setReady` has run. There is no Play gate: the battle starts at once. */
  waitForPlay: () => Promise<void>;
};

/** Boot progress overlay for the battle scene. Removed from the DOM after entry. */
export function createBootLoader(parent: HTMLElement, missionName?: string): BootLoader {
  const root = document.createElement('div');
  root.id = 'boot-loader';
  root.setAttribute('role', 'status');
  root.setAttribute('aria-live', 'polite');

  const status = document.createElement('p');
  status.className = 'boot-status';
  status.textContent = missionName ? `Answering the signal at ${missionName}…` : 'Opening the Sich…';

  const track = document.createElement('div');
  track.className = 'boot-track';
  const fill = document.createElement('div');
  fill.className = 'boot-fill';
  track.appendChild(fill);
  root.append(status, track);
  parent.appendChild(root);

  let completed = 0;
  let entered = false;
  let resolveReady: (() => void) | null = null;
  const ready = new Promise<void>((resolve) => (resolveReady = resolve));

  const paint = (fraction: number): void => {
    fill.style.width = `${Math.round(Math.min(1, Math.max(0, fraction)) * 100)}%`;
  };

  const setPhase = (phase: BootPhaseId, localProgress = 1): void => {
    if (entered) return;
    status.textContent = PHASE_LABEL[phase];
    if (phase === 'background' || phase === 'ready') return;
    const idx = ORDER.indexOf(phase);
    if (idx < 0) return;
    let done = 0;
    for (let i = 0; i < idx; i++) done += PHASE_WEIGHT[ORDER[i]!];
    done += PHASE_WEIGHT[phase] * Math.min(1, Math.max(0, localProgress));
    completed = Math.max(completed, done);
    paint(completed);
  };

  const setReady = (): void => {
    if (entered) return;
    entered = true;
    status.textContent = PHASE_LABEL.ready;
    paint(1);
    root.classList.add('is-done');
    root.addEventListener('transitionend', () => root.remove(), { once: true });
    setTimeout(() => root.remove(), 600);
    resolveReady?.();
  };

  return { setPhase, setReady, waitForPlay: () => ready };
}
