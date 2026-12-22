import '../styles/main.css';
import { resolveArenaLayout } from './config';
import { bootHeroMeleeArena } from './heroMelee/boot';

const app = document.querySelector<HTMLElement>('#app');
if (!app) throw new Error('#app missing');

const layout = resolveArenaLayout();

bootHeroMeleeArena(app, layout).catch((err) => {
  console.error(err);
  app.textContent = 'Arena failed to load — see console.';
});
