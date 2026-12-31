import './styles/main.css';
import { kenneyIcon } from './ui/icons';
import { bootStrip } from './strip/boot';
import { startFrameLoop } from './strip/frameLoop';

/** Entry: boot the strip, then start its frame loop. A boot failure is shown on the page. */
bootStrip()
  .then(startFrameLoop)
  .catch((err) => {
    console.error(err);
    const app = document.querySelector('#app');
    if (app) {
      app.replaceChildren(kenneyIcon('warning'), `Failed to start: ${err instanceof Error ? err.message : String(err)}`);
    }
  });
