#!/usr/bin/env node
/**
 * Headless screenshot of the strip (dev only): boots /strip.html?mission=odesa and saves one frame after it settles.
 * Saves /tmp/strip-shots/{strip,cannon,chairs}.png. Exits 1 on a page exception. Last line: SHOT-STRIP ok | FAIL.
 * Usage: node scripts/shot-strip.mjs
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Cdp, connectPage, freePort, killChrome, killVite, launchChrome, sleep, startVite, waitHttp } from './lib/cdp.mjs';

const GAME_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = '/tmp/strip-shots';
const exceptions = [];
/** @type {Cdp} */
let cdp;

async function evalJs(expression) {
  const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text ?? 'eval failed');
  return r.result.value;
}

async function main() {
  const viteHttp = await freePort();
  const chromeDebug = await freePort();
  const vite = startVite(GAME_DIR, viteHttp);
  const { proc: chrome, profile } = launchChrome({ port: chromeDebug, winW: 1280, winH: 800 });
  try {
    await waitHttp(`http://localhost:${viteHttp}/strip.html`, 90000, (t) => t.length > 0);
    cdp = await connectPage(chromeDebug);
    cdp.on((m) => {
      if (m.method === 'Runtime.exceptionThrown') {
        const d = m.params.exceptionDetails;
        exceptions.push(d.exception?.description ?? d.text ?? 'exception');
      }
    });
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');
    await cdp.send('Page.navigate', { url: `http://localhost:${viteHttp}/strip.html?mission=odesa` });
    const t0 = Date.now();
    while (Date.now() - t0 < 90000) {
      if (await evalJs('!!window.__breakableHouses && window.__breakableHouses.length > 0')) break;
      await sleep(500);
    }
    await sleep(4000);
    rmSync(OUT, { recursive: true, force: true });
    mkdirSync(OUT, { recursive: true });
    // The camp at spawn, then the hub cannon and the hub chairs (hero placed by the DEV hook).
    const views = [
      ['strip', null],
      ['cannon', [9, 29, Math.PI]],
      ['chairs', [4.5, 62, Math.PI]],
    ];
    for (const [name, at] of views) {
      if (at) {
        await evalJs(`window.__stripPlace(${at[0]}, ${at[1]}, ${at[2]})`);
        await sleep(2500);
      }
      const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
      writeFileSync(join(OUT, `${name}.png`), Buffer.from(data, 'base64'));
    }
    if (exceptions.length) {
      console.log(`page exceptions: ${exceptions.slice(0, 3).join(' | ')}`);
      console.log('SHOT-STRIP FAIL');
      process.exitCode = 1;
    } else {
      console.log(`screenshots: ${OUT} (strip, cannon, chairs)`);
      console.log('SHOT-STRIP ok');
    }
  } finally {
    killChrome(chrome);
    killVite(vite);
    rmSync(profile, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  console.log('SHOT-STRIP FAIL');
  process.exitCode = 1;
});
