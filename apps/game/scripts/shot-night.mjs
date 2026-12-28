#!/usr/bin/env node
/**
 * Headless night screenshot of the lab (dev only): loads /lab.html, switches to night with the real N
 * key, waits for the frame to settle, and saves one PNG. Reports uncaught page exceptions.
 *
 * Saves to /tmp/night-shots/. Last line: SHOT-NIGHT ok | FAIL.
 * Usage: node scripts/shot-night.mjs   (PAGE=strip.html for the strip, index.html for the overworld)
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
/** Page to shoot: lab.html (default), strip.html for the strip (campfire), index.html for the overworld. */
const PAGE = process.env.PAGE ?? 'lab.html';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Cdp, connectPage, freePort, launchChrome, sleep, startVite, waitHttp } from './lib/cdp.mjs';

const GAME_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = '/tmp/night-shots';
const WIN_W = 1280;
const WIN_H = 800;
const VK_N = 78;

const exceptions = [];
/** @type {Cdp} */
let cdp;

async function evalJs(expression, awaitPromise = false) {
  const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text ?? 'eval failed');
  return r.result.value;
}

async function pressKey(code, key, vk) {
  const base = { code, key, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk };
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', ...base });
  await sleep(90);
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
}

async function main() {
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  const viteHttp = await freePort();
  const chromeDebug = await freePort();
  const vite = startVite(GAME_DIR, viteHttp);
  const { proc: chrome, profile } = launchChrome({ port: chromeDebug, winW: WIN_W, winH: WIN_H });

  let message = 'SHOT-NIGHT FAIL: unknown';
  let exitCode = 1;
  try {
    await waitHttp(`http://localhost:${viteHttp}/${PAGE}`, 90000, (t) => t.length > 0);
    cdp = await connectPage(chromeDebug);
    cdp.on((m) => {
      if (m.method === 'Runtime.exceptionThrown') {
        const d = m.params.exceptionDetails;
        exceptions.push(d.exception?.description ?? d.text ?? 'exception');
      }
    });
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: WIN_W, height: WIN_H, deviceScaleFactor: 1, mobile: false });
    await cdp.send('Page.navigate', { url: `http://localhost:${viteHttp}/${PAGE}` });
    if (PAGE === 'lab.html') {
      const t0 = Date.now();
      while (Date.now() - t0 < 60000) {
        if (await evalJs('!!window.__labCannon')) break;
        await sleep(500);
      }
      if (!(await evalJs('!!window.__labCannon'))) throw new Error('lab boot did not finish');
    }
    await sleep(PAGE === 'lab.html' ? 2000 : 12000);
    if (PAGE !== 'lab.html') {
      // Strip starts on the title card; press Play so the campfire is in view.
      await evalJs("[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Play')?.click(), 1");
      await sleep(4000);
    }
    if (process.env.NIGHT !== '0') await pressKey('KeyN', 'n', VK_N);
    await sleep(3000);
    await evalJs('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(1))))', true);
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
    const path = join(OUT, `${PAGE === 'lab.html' ? 'lab' : 'strip'}-${process.env.NIGHT === '0' ? 'day' : 'night'}.png`);
    writeFileSync(path, Buffer.from(data, 'base64'));
    console.log(`shot -> ${path}`);
    message = 'SHOT-NIGHT ok';
    exitCode = 0;
  } catch (err) {
    message = `SHOT-NIGHT FAIL: ${err.message ?? err}`;
  } finally {
    try {
      cdp?.ws.close();
    } catch {
      /* ignore */
    }
    chrome.kill('SIGTERM');
    vite.kill('SIGTERM');
    await sleep(1000);
    try {
      rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
    } catch {
      /* browser still flushing the profile */
    }
  }
  console.log(`uncaught exceptions (${exceptions.length}):`);
  for (const e of exceptions) console.log(`  - ${e}`);
  if (exitCode === 0 && exceptions.length > 0) {
    message = `SHOT-NIGHT FAIL: ${exceptions.length} uncaught page exception(s)`;
    exitCode = 1;
  }
  console.log(message);
  process.exitCode = exitCode;
}

main().catch((err) => {
  console.log(`SHOT-NIGHT FAIL: ${err.message ?? err}`);
  process.exitCode = 1;
});
