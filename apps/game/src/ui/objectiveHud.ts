import { kenneyIcon } from './icons';
import { hudState } from './hudState';

export type ObjectiveHud = {
  /** Writes the label and visibility when hudState.objective changed. Call once per frame. */
  sync: () => void;
  root: HTMLElement;
};

export function createObjectiveHud(parent: HTMLElement): ObjectiveHud {
  const root = document.createElement('div');
  root.id = 'objective-hud';
  // Inline icon needs a leading space in the text node; the label is a span so sync() keeps the icon.
  const label = document.createElement('span');
  label.textContent = 'Gate guard 0/0';
  root.append(kenneyIcon('target'), ' ', label);
  parent.appendChild(root);

  // NaN sentinels: the first sync always writes.
  let lastKilled = NaN;
  let lastTotal = NaN;
  let lastVisible: boolean | null = null;
  return {
    sync() {
      const o = hudState.objective;
      if (o.killed !== lastKilled || o.total !== lastTotal) {
        lastKilled = o.killed;
        lastTotal = o.total;
        label.textContent = `Gate guard ${o.killed}/${o.total}`;
      }
      if (o.visible !== lastVisible) {
        lastVisible = o.visible;
        root.classList.toggle('is-hidden', !o.visible);
      }
    },
    root,
  };
}
