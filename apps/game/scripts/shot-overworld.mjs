#!/usr/bin/env node
/**
 * One screenshot of the overworld landing at 1280x800 (dev only). Waits for the map to load
 * (`.ow-loading` hidden), optionally places the hero at `x,z`, then saves a PNG.
 * Usage: node scripts/shot-overworld.mjs [out.png] [x,z] [top]
 * Default output: /tmp/overworld.png. `top` takes the straight-down view. Last line: SHOT-OVERWORLD ok <path> | FAIL <reason>.
 */
import { writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Cdp, connectPage, freePort, killChrome, launchChrome, sleep, startVite, waitHttp } from './lib/cdp.mjs';

const GAME_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = resolve(process.argv[2] ?? '/tmp/overworld.png');
const PLACE = process.argv[3]?.split(',').map(Number);
if (PLACE && (PLACE.length !== 2 || PLACE.some(Number.isNaN))) throw new Error(`bad x,z: ${process.argv[3]}`);
const TOP_ARG = process.argv[4];
if (TOP_ARG !== undefined && TOP_ARG !== 'top') throw new Error(`unknown option "${TOP_ARG}", expected "top"`);
const TOP = TOP_ARG === 'top';

/** @type {Cdp | undefined} */
let cdp;
let chrome;
let vite;
let cleaned = false;

/** Stops the browser tree and Vite. Idempotent: safe from finally, SIGINT and exit. */
function cleanup() {
  if (cleaned) return;
  cleaned = true;
  try {
    cdp?.ws.close();
  } catch {
    /* ignore */
  }
  if (chrome) killChrome(chrome);
  vite?.kill('SIGTERM');
}

process.on('SIGINT', () => {
  cleanup();
  process.exit(130);
});

/** Bounded wait on a page condition. */
async function waitFor(expression, timeoutMs, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? 'eval failed');
    if (r.result.value) return;
    await sleep(250);
  }
  throw new Error(`timed out waiting for ${label}`);
}

async function main() {
  const viteHttp = await freePort();
  const chromeDebug = await freePort();
  vite = startVite(GAME_DIR, viteHttp);
  ({ proc: chrome } = launchChrome({ port: chromeDebug, winW: 1280, winH: 800 }));
  const base = `http://localhost:${viteHttp}`;
  let message = 'SHOT-OVERWORLD FAIL: unknown';
  let exitCode = 1;
  try {
    await waitHttp(`${base}/`, 90000, (t) => t.length > 0);
    cdp = await connectPage(chromeDebug);
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
    await cdp.send('Page.navigate', { url: `${base}/` });

    // Loaded when the loader is absent or hidden; then give the first frames time to draw.
    await waitFor("document.querySelector('.ow-loading')?.hidden !== false", 90000, 'the overworld to load');
    if (PLACE || TOP) {
      await waitFor('!!window.__overworld', 30000, 'the overworld dev hook');
    }
    if (PLACE) {
      const p = await cdp.send('Runtime.evaluate', { expression: `window.__overworld.place(${PLACE[0]}, ${PLACE[1]})`, returnByValue: true });
      if (p.exceptionDetails) throw new Error(p.exceptionDetails.exception?.description ?? 'place failed');
    }
    if (TOP) {
      await cdp.send('Runtime.evaluate', { expression: 'window.__overworld.top(true)', returnByValue: true });
    }
    await sleep(3000);

    const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(OUT, Buffer.from(data, 'base64'));
    if (TOP) {
      // A second frame a few seconds later, to see whether the map moves.
      await sleep(3000);
      const again = await cdp.send('Page.captureScreenshot', { format: 'png' });
      writeFileSync(OUT.replace(/\.png$/, '-later.png'), Buffer.from(again.data, 'base64'));
    }
    message = `SHOT-OVERWORLD ok ${OUT}`;
    exitCode = 0;
  } catch (err) {
    message = `SHOT-OVERWORLD FAIL: ${err.message ?? err}`;
  } finally {
    cleanup();
    await sleep(500);
  }
  console.log(message);
  process.exitCode = exitCode;
}

main().catch((err) => {
  cleanup();
  console.log(`SHOT-OVERWORLD FAIL: ${err.message ?? err}`);
  process.exitCode = 1;
});
