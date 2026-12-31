import { CONFIG } from '@peak/game-config';
import { playBeaconLit, playOrderAck, playOrderBark } from '../audio/sfx';
import { kenneyIcon, type KenneyIconName } from '../ui/icons';
import { hudState } from '../ui/hudState';
import { ribbon } from '../ui/kit';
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
  const root = ribbon('', 'help-toast');
  root.setAttribute('aria-live', 'polite');
  app.appendChild(root);

  // Render hudState.help: the content when `seq` moves, the classes when `phase` moves.
  let lastSeq = -1;
  let lastPhase: string | null = null;
  const sync = (): void => {
    const h = hudState.help;
    if (h.seq !== lastSeq) {
      lastSeq = h.seq;
      root.replaceChildren(...(h.icon ? [kenneyIcon(h.icon)] : []), h.text);
    }
    if (h.phase !== lastPhase) {
      lastPhase = h.phase;
      root.classList.toggle('is-visible', h.phase !== 'hidden');
      root.classList.toggle('is-fading', h.phase === 'fading');
      if (h.phase === 'hidden') root.textContent = '';
    }
  };

  let hideTimer = 0;
  let fadeTimer = 0;

  const show = (message: string, icon?: KenneyIconName): void => {
    window.clearTimeout(hideTimer);
    window.clearTimeout(fadeTimer);
    Object.assign(hudState.help, { text: message, icon: icon ?? '', phase: 'visible' as const, seq: hudState.help.seq + 1 });
    sync();
    hideTimer = window.setTimeout(() => {
      hudState.help.phase = 'fading';
      sync();
      fadeTimer = window.setTimeout(() => {
        hudState.help.phase = 'hidden';
        sync();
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
    hudState.help.phase = 'hidden';
    root.remove();
  };

  return { kindling, raised, answered, tolokaStarted, expired, dispose };
}
