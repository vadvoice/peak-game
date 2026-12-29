import { CONFIG } from '@peak/game-config';
import { playBeaconLit, playOrderAck, playOrderBark } from '../audio/sfx';
import { kenneyIcon, type KenneyIconName } from '../ui/icons';
import type { HelpKind } from './helpRequests';
import './helpFeedback.css';

/** Placeholder copy in the Hetman voice. Swap for Ukrainian VO/text here only. */
export const HELP_STRINGS = {
  kindling: 'Kindling the fire…',
  raised: {
    fihury: 'Fihury! Beacon lit',
  },
  answered: 'Brother answers',
  toloka: 'Toloka! The squad stands together',
  expired: {
    fihury: 'The beacon burns out',
  },
} as const;

const FADE_MS = 280;

export type HelpFeedback = {
  kindling(): void;
  raised(kind: HelpKind): void;
  /** Only the first arrival gets a toast; later ones stay quiet to avoid spam. */
  answered(_kind: HelpKind, arrivedCount: number): void;
  tolokaStarted(): void;
  expired(kind: HelpKind): void;
  dispose(): void;
};

/** Toast + audio for help requests. Event-driven; the caller decides when each event happens. */
export function createHelpFeedback(app: HTMLElement): HelpFeedback {
  const root = document.createElement('div');
  root.className = 'help-toast';
  root.setAttribute('aria-live', 'polite');
  app.appendChild(root);

  let hideTimer = 0;
  let fadeTimer = 0;

  const show = (message: string, icon?: KenneyIconName): void => {
    window.clearTimeout(hideTimer);
    window.clearTimeout(fadeTimer);
    root.replaceChildren(...(icon ? [kenneyIcon(icon)] : []), message);
    root.classList.remove('is-fading');
    root.classList.add('is-visible');
    hideTimer = window.setTimeout(() => {
      root.classList.add('is-fading');
      fadeTimer = window.setTimeout(() => {
        root.classList.remove('is-visible', 'is-fading');
        root.textContent = '';
      }, FADE_MS);
    }, Math.max(0, CONFIG.orders.barkDurationMs - FADE_MS));
  };

  const kindling = (): void => {
    show(HELP_STRINGS.kindling);
    playOrderAck();
  };

  const raised = (kind: HelpKind): void => {
    show(HELP_STRINGS.raised[kind], 'signal');
    playOrderBark('follow');
    playBeaconLit();
  };

  const answered = (_kind: HelpKind, arrivedCount: number): void => {
    if (arrivedCount !== 1) return;
    show(HELP_STRINGS.answered, 'multiplayer');
  };

  const tolokaStarted = (): void => {
    show(HELP_STRINGS.toloka, 'massiveMultiplayer');
    playOrderBark('hold');
  };

  const expired = (kind: HelpKind): void => {
    show(HELP_STRINGS.expired[kind]);
  };

  const dispose = (): void => {
    window.clearTimeout(hideTimer);
    window.clearTimeout(fadeTimer);
    root.remove();
  };

  return { kindling, raised, answered, tolokaStarted, expired, dispose };
}
