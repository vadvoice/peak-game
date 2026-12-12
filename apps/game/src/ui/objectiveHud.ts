export type ObjectiveHud = {
  set: (killed: number, total: number) => void;
  setVisible: (visible: boolean) => void;
  root: HTMLElement;
};

export function createObjectiveHud(parent: HTMLElement): ObjectiveHud {
  const root = document.createElement('div');
  root.id = 'objective-hud';
  root.textContent = 'Gate guard 0/0';
  parent.appendChild(root);

  return {
    set(killed, total) {
      root.textContent = `Gate guard ${killed}/${total}`;
    },
    setVisible(visible) {
      root.classList.toggle('is-hidden', !visible);
    },
    root,
  };
}
