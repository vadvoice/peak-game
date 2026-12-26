import { kenneyIcon } from './icons';

export type ObjectiveHud = {
  set: (killed: number, total: number) => void;
  setVisible: (visible: boolean) => void;
  root: HTMLElement;
};

export function createObjectiveHud(parent: HTMLElement): ObjectiveHud {
  const root = document.createElement('div');
  root.id = 'objective-hud';
  // Inline icon needs a leading space in the text node; the label is a span so set() keeps the icon.
  const label = document.createElement('span');
  label.textContent = 'Gate guard 0/0';
  root.append(kenneyIcon('target'), ' ', label);
  parent.appendChild(root);

  return {
    set(killed, total) {
      label.textContent = `Gate guard ${killed}/${total}`;
    },
    setVisible(visible) {
      root.classList.toggle('is-hidden', !visible);
    },
    root,
  };
}
