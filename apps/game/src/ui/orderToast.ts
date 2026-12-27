import { CONFIG } from '@peak/game-config';
import { kenneyIcon, type KenneyIconName } from './icons';

export type OrderToast = {
  show: (message: string, durationMs?: number, icon?: KenneyIconName) => void;
  root: HTMLElement;
};

export function createOrderToast(parent: HTMLElement): OrderToast {
  const root = document.createElement('div');
  root.id = 'order-toast';
  root.setAttribute('aria-live', 'polite');
  parent.appendChild(root);

  let hideTimer = 0;
  // Pulse class is removed when its CSS animation ends; no timer, no per-frame writes.
  root.addEventListener('animationend', () => root.classList.remove('is-pulse'));

  const show = (
    message: string,
    durationMs: number = CONFIG.orders.barkDurationMs,
    icon?: KenneyIconName,
  ): void => {
    window.clearTimeout(hideTimer);
    root.replaceChildren(...(icon ? [kenneyIcon(icon), ' '] : []), message);
    root.classList.remove('is-fading');
    root.classList.add('is-visible');
    // Restart the pulse on every show (reflow in between so the animation replays).
    root.classList.remove('is-pulse');
    void root.offsetWidth;
    root.classList.add('is-pulse');
    root.style.setProperty('--pulse-ms', `${CONFIG.visualSquad.toastPulseMs}ms`);
    // Stagger: hold then fade (§1.6 UIToast)
    hideTimer = window.setTimeout(() => {
      root.classList.add('is-fading');
      hideTimer = window.setTimeout(() => {
        root.classList.remove('is-visible', 'is-fading');
        root.textContent = '';
      }, 280);
    }, Math.max(0, durationMs - 280));
  };

  return { show, root };
}
