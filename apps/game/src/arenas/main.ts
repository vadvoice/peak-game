import '../styles/main.css';
import { resolveArenaLayout } from './config';
import { bootHeroMeleeArena } from './heroMelee/boot';
import { kenneyIcon } from '../ui/icons';

const app = document.querySelector<HTMLElement>('#app');
if (!app) throw new Error('#app missing');

const layout = resolveArenaLayout();

bootHeroMeleeArena(app, layout).catch((err) => {
  console.error(err);
  app.replaceChildren(kenneyIcon('warning'), 'Arena failed to load — see console.');
});
