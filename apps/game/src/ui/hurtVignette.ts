import { CONFIG } from '@peak/game-config';

export type HurtVignette = {
  pulse: () => void;
  update: (dt: number) => void;
  root: HTMLElement;
};

export function createHurtVignette(parent: HTMLElement): HurtVignette {
  const root = document.createElement('div');
  root.id = 'hurt-vignette';
  parent.appendChild(root);

  let life = 0;
  const max = CONFIG.juice.vignetteMs / 1000;

  return {
    pulse() {
      life = max;
      root.classList.add('is-on');
    },
    update(dt) {
      if (life <= 0) return;
      life = Math.max(0, life - dt);
      root.style.opacity = String((life / max) * 0.85);
      if (life <= 0) {
        root.classList.remove('is-on');
        root.style.opacity = '0';
      }
    },
    root,
  };
}
