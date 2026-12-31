export type CoinHud = {
  /** Writes the count only when it changed; a short bump plays on each change. */
  sync: (coins: number) => void;
  /** Brief shake: a hire the wallet could not pay for. */
  deny: () => void;
  root: HTMLElement;
};

/** Run coin count, centred just above the action bar (the HUD placement rule). */
export function createCoinHud(parent: HTMLElement): CoinHud {
  const root = document.createElement('div');
  root.id = 'coin-hud';
  root.setAttribute('aria-live', 'polite');
  const label = document.createElement('span');
  label.textContent = '0';
  root.append('Coins ', label);
  parent.appendChild(root);

  let last = NaN;
  root.addEventListener('animationend', () => root.classList.remove('is-bump', 'is-deny'));
  return {
    sync(coins) {
      if (coins === last) return;
      last = coins;
      label.textContent = String(coins);
      root.classList.remove('is-bump');
      void root.offsetWidth;
      root.classList.add('is-bump');
    },
    deny() {
      root.classList.remove('is-deny');
      void root.offsetWidth;
      root.classList.add('is-deny');
    },
    root,
  };
}
