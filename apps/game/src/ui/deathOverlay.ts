import { CONFIG } from '@peak/game-config';

export type DeathOverlay = {
  show: () => void;
  hide: () => void;
  /** True once Space may rise the MainCharacter. */
  canRespawn: () => boolean;
  root: HTMLElement;
};

export function createDeathOverlay(parent: HTMLElement): DeathOverlay {
  const root = document.createElement('div');
  root.id = 'death-overlay';
  root.setAttribute('aria-live', 'assertive');

  const title = document.createElement('div');
  title.className = 'death-title';
  title.textContent = 'THE HETMAN HAS FALLEN';

  const hint = document.createElement('div');
  hint.className = 'death-hint ui-parchment';
  hint.textContent = 'Press Space to rise';

  root.append(title, hint);
  parent.appendChild(root);

  let visible = false;
  let readyAt = 0;

  return {
    show() {
      visible = true;
      readyAt = performance.now() + CONFIG.hp.respawnInputDelaySec * 1000;
      root.classList.add('is-visible');
    },
    hide() {
      visible = false;
      root.classList.remove('is-visible');
    },
    canRespawn() {
      return visible && performance.now() >= readyAt;
    },
    root,
  };
}
