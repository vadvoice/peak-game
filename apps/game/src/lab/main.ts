import '../styles/main.css';
import { resolveLabScene } from './config';
import { bootDestructionLab } from './destruction/boot';
import { kenneyIcon } from '../ui/icons';

const app = document.querySelector<HTMLElement>('#app');
if (!app) throw new Error('#app missing');

const scene = resolveLabScene();

bootDestructionLab(app, scene).catch((err) => {
  console.error(err);
  app.replaceChildren(kenneyIcon('warning'), 'Lab failed to load — see console.');
});
