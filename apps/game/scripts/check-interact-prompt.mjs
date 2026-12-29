#!/usr/bin/env node
/**
 * Geometry check for the world E chip and its hold outline (lab page).
 *
 * Starts Vite on a free port, opens /lab.html in the cached headless Chromium, builds a prompt with
 * the real createInteractWorldPrompt and a real PerspectiveCamera, and measures the chip, the outline
 * SVG and its track in px. Saves a 4x crop per state to /tmp/interact-prompt-shots.
 *
 * Gated states: the outline must sit on the border's centre line (within 0.5 px) while shown.
 * Reported only: dissolve, which scales the ring 1.12x by design (docs: grows and fades).
 *
 * Usage: node scripts/check-interact-prompt.mjs
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Cdp, connectPage, freePort, killChrome, launchChrome, sleep, startVite, waitHttp } from './lib/cdp.mjs';

const GAME_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = '/tmp/interact-prompt-shots';
const TOL_PX = 0.5;
/** Half the chip's 2px border: the outline runs along the border's centre line. */
const BORDER_HALF = 1;
const STATES = ['idle', 'hold', 'wide', 'dissolve'];

let cdp;
const evalJs = async (expression, awaitPromise = false) => {
  const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
};

/** Anchors a prompt at screen centre in the given state and returns its measured boxes (px). */
function measure(state) {
  return evalJs(
    `(async () => {
      const state = ${JSON.stringify(state)};
      const THREE = await import('/node_modules/.vite/deps/three.js');
      const { createInteractWorldPrompt } = await import('/src/ui/interactWorldPrompt.ts');
      const app = document.getElementById('app') ?? document.body;
      window.__checkPrompt ??= createInteractWorldPrompt(app);
      const prompt = window.__checkPrompt;
      // The prompt this check owns is the last one in the DOM; the lab's own prompt shares its class.
      const root = [...document.querySelectorAll('.interact-world-prompt')].pop();
      const key = root.querySelector('.interact-world-prompt-key');
      const canvas = app.querySelector('canvas');
      const cam = new THREE.PerspectiveCamera(50, canvas.clientWidth / canvas.clientHeight, 0.1, 100);
      cam.position.set(0, 1.5, 6);
      cam.lookAt(0, 1.5, 0);

      key.textContent = state === 'wide' ? 'WWWW' : 'E';
      prompt.setAnchor(0, 1.5, 0);
      prompt.setHold(state !== 'idle');
      prompt.setProgress(state === 'hold' ? 0.4 : state === 'dissolve' ? 1 : null);
      if (state === 'dissolve') prompt.complete();
      prompt.layout(cam, canvas);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
      // Dissolve runs 0.5 s; read it mid-way, while the ring is still visible.
      if (state === 'dissolve') await new Promise((r) => setTimeout(r, 180));

      const bar = root.querySelector('.interact-world-prompt-bar');
      const track = root.querySelector('.interact-world-prompt-bar-track');
      const box = (el) => {
        const b = el.getBoundingClientRect();
        return { x: b.left, y: b.top, w: b.width, h: b.height };
      };
      const chip = box(root);
      return {
        chip,
        track: box(track),
        shown: !bar.hasAttribute('hidden'),
        clip: { x: chip.x - 8, y: chip.y - 8, width: chip.w + 16, height: chip.h + 16 },
      };
    })()`,
    true,
  );
}

/** Track box minus the chip's border centre line, per edge (px). Positive = further right or down. */
function edgeOffsets({ chip, track }) {
  const x0 = chip.x + BORDER_HALF;
  const y0 = chip.y + BORDER_HALF;
  const x1 = chip.x + chip.w - BORDER_HALF;
  const y1 = chip.y + chip.h - BORDER_HALF;
  return {
    left: track.x - x0,
    top: track.y - y0,
    right: track.x + track.w - x1,
    bottom: track.y + track.h - y1,
  };
}

async function shot(state, clip) {
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', clip: { ...clip, scale: 4 } });
  const path = join(OUT, `${state}.png`);
  writeFileSync(path, Buffer.from(data, 'base64'));
  return path;
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const viteHttp = await freePort();
  const chromeDebug = await freePort();
  const vite = startVite(GAME_DIR, viteHttp);
  const { proc: chrome, profile } = launchChrome({ port: chromeDebug, winW: 1280, winH: 800 });
  const url = `http://localhost:${viteHttp}/lab.html`;
  let failed = false;
  try {
    await waitHttp(url, 90000, (t) => t.length > 0);
    cdp = await connectPage(chromeDebug);
    await cdp.send('Page.enable');
    await cdp.send('Page.navigate', { url });
    const deadline = Date.now() + 120000;
    while (Date.now() < deadline && !(await evalJs("!!document.getElementById('app')?.querySelector('canvas')"))) {
      await sleep(500);
    }
    await sleep(1500);

    let completed = 0;
    for (const state of STATES) {
      const m = await measure(state);
      const off = edgeOffsets(m);
      const worst = Math.max(...Object.values(off).map(Math.abs));
      const gated = state !== 'dissolve';
      const verdict = !m.shown ? 'no outline shown' : worst <= TOL_PX ? 'aligned' : 'MISALIGNED';
      if (gated && m.shown && worst > TOL_PX) failed = true;
      console.log(`[${state}] ${verdict}`);
      console.log(`  chip ${m.chip.w.toFixed(2)}x${m.chip.h.toFixed(2)} @ ${m.chip.x.toFixed(2)},${m.chip.y.toFixed(2)}`);
      if (m.shown) {
        const o = Object.entries(off).map(([k, v]) => `${k} ${v.toFixed(2)}`).join(', ');
        console.log(`  track minus border centre: ${o}`);
      }
      console.log(`  shot ${await shot(state, m.clip)}`);
      completed += 1;
    }
    // A CDP call that never resolves ends the event loop quietly; a short run must not pass.
    if (completed !== STATES.length) throw new Error(`only ${completed}/${STATES.length} states measured`);
  } finally {
    try {
      cdp?.ws.close();
    } catch {
      /* ignore */
    }
    killChrome(chrome);
    vite.kill('SIGTERM');
    await sleep(1000);
    try {
      rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
    } catch {
      /* leftover tmp profile is harmless */
    }
  }
  if (failed) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
