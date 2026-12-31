#!/usr/bin/env node
/**
 * Headless check: the strip's hub cannon takes hits like the lab's gun post (dev only).
 *
 * Boots /strip.html?mission=odesa, reads the cannon's gun post through `__stripCannon`, then a 1-damage hit
 * on post 0 must land and not break it; a lethal hit must break post 0 only (post 1 stays up).
 * Last line: CHECK-STRIP-CANNON ok | FAIL.
 * Usage: node scripts/check-strip-cannon.mjs
 */
import { rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Cdp, connectPage, freePort, killChrome, killVite, launchChrome, sleep, startVite, waitHttp } from './lib/cdp.mjs';

const GAME_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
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
  const failures = [];
  try {
    await waitHttp(`http://localhost:${viteHttp}/strip.html`, 90000, (t) => t.length > 0);
    cdp = await connectPage(chromeDebug);
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');
    await cdp.send('Page.navigate', { url: `http://localhost:${viteHttp}/strip.html?mission=odesa` });
    const t0 = Date.now();
    while (Date.now() - t0 < 120000) {
      if (await evalJs('!!window.__stripCannonHit')) break;
      await sleep(500);
    }
    if (!(await evalJs('!!window.__stripCannonHit'))) throw new Error('__stripCannonHit missing (strip boot did not finish)');
    await sleep(1000);
    const postsAlive = async () => (await evalJs('window.__stripCannon()')).cannons[0].postsAlive;
    const up = await postsAlive();
    if (!Array.isArray(up) || up.length !== 6 || !up.every(Boolean)) failures.push('posts not all alive at boot');
    if (!(await evalJs('window.__stripCannonHit(0, 1)'))) failures.push('a 1-damage hit did not land');
    if ((await postsAlive())[0] !== true) failures.push('broke on a 1-damage hit');
    await evalJs('window.__stripCannonHit(0, 99999)');
    const after = await postsAlive();
    if (after[0] !== false) failures.push('post 0 still up after a lethal hit');
    if (after[1] !== true) failures.push('post 1 broke with post 0');
  } finally {
    killChrome(chrome);
    killVite(vite);
    rmSync(profile, { recursive: true, force: true });
  }
  if (failures.length) {
    console.log(`CHECK-STRIP-CANNON FAIL\n - ${failures.join('\n - ')}`);
    process.exitCode = 1;
  } else {
    console.log('CHECK-STRIP-CANNON ok');
  }
}

main().catch((err) => {
  console.error(err);
  console.log('CHECK-STRIP-CANNON FAIL');
  process.exitCode = 1;
});
