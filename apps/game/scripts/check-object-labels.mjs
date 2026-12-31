#!/usr/bin/env node
/**
 * Headless check of the Shift+Backquote name tags (dev only): `node scripts/check-object-labels.mjs`.
 *
 * Boots /lab.html, turns the physics view on with Shift+Backquote, reads the visible tags and checks that
 * placed objects read `owner › part · level · shape`, with a level from the library. Writes /tmp/lab-check/labels.png.
 * Last line: CHECK-OBJECT-LABELS ok | FAIL.
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Cdp, connectPage, freePort, launchChrome, sleep, startVite, waitHttp, killChrome, killVite } from './lib/cdp.mjs';

const GAME_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = '/tmp/lab-check';
const WIN_W = 1280;
const WIN_H = 800;

/** @type {Cdp} */
let cdp;

async function evalJs(expression, awaitPromise = false) {
  const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text ?? 'eval failed');
  return r.result.value;
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const viteHttp = await freePort();
  const chromeDebug = await freePort();
  const vite = startVite(GAME_DIR, viteHttp);
  const { proc: chrome, profile } = launchChrome({ port: chromeDebug, winW: WIN_W, winH: WIN_H });

  let message = 'CHECK-OBJECT-LABELS FAIL: unknown';
  let exitCode = 1;
  try {
    await waitHttp(`http://localhost:${viteHttp}/lab.html`, 90000, (t) => t.length > 0);
    cdp = await connectPage(chromeDebug);
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: WIN_W, height: WIN_H, deviceScaleFactor: 1, mobile: false });
    await cdp.send('Page.navigate', { url: `http://localhost:${viteHttp}/lab.html` });

    const t0 = Date.now();
    while (Date.now() - t0 < 60000) {
      if (await evalJs('!!window.__labPack')) break;
      await sleep(500);
    }
    // Shift+Backquote: the physics view toggle.
    const key = { key: '`', code: 'Backquote', windowsVirtualKeyCode: 192, modifiers: 8 };
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', ...key });
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...key });
    await evalJs('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(1))))', true);

    const labels = await evalJs(
      "[...document.querySelectorAll('.physics-debug-label')].filter((el) => !el.hidden).map((el) => el.textContent)",
    );
    const owned = labels.filter((t) => t.includes(' › '));
    const leveled = labels.filter((t) => /· (molecule|organism) ·/.test(t));
    console.log(`tags=${labels.length} owned=${owned.length} leveled=${leveled.length}`);
    console.log(labels.slice(0, 12).join('\n'));
    if (labels.length === 0) throw new Error('no name tags shown (physics view did not toggle or nothing is in range)');
    if (owned.length === 0) throw new Error('no tag is owner-named (expected `owner › part · level · shape`)');
    if (!owned.some((t) => t.includes(' · organism ·') || t.includes(' · molecule ·'))) throw new Error('owner-named tags show no level');

    const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(OUT, 'labels.png'), Buffer.from(data, 'base64'));
    message = 'CHECK-OBJECT-LABELS ok';
    exitCode = 0;
  } catch (err) {
    message = `CHECK-OBJECT-LABELS FAIL: ${err.message ?? err}`;
  } finally {
    try {
      cdp?.ws.close();
    } catch {
      /* ignore */
    }
    killChrome(chrome);
    killVite(vite);
    await sleep(1000);
    try {
      rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
    } catch {
      /* browser still flushing the profile */
    }
  }
  console.log(message);
  process.exit(exitCode);
}

main();
