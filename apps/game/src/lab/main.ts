import '../styles/main.css';
import { resolveLabScene } from './config';
import { bootLab } from './boot';
import { kenneyIcon } from '../ui/icons';

const app = document.querySelector<HTMLElement>('#app');
if (!app) throw new Error('#app missing');

const scene = resolveLabScene();

bootLab(app, scene).catch((err) => {
  console.error(err);
  app.replaceChildren(kenneyIcon('warning'), 'Lab failed to load — see console.');
});
