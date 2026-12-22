import '../styles/main.css';
import { resolveLabScene } from './config';
import { bootDestructionLab } from './destruction/boot';

const app = document.querySelector<HTMLElement>('#app');
if (!app) throw new Error('#app missing');

const scene = resolveLabScene();

bootDestructionLab(app, scene).catch((err) => {
  console.error(err);
  app.textContent = 'Lab failed to load — see console.';
});
