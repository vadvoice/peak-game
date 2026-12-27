#!/usr/bin/env node
/**
 * Headless check of the lab cannon's breakable parts (dev only).
 *
 * Boots /lab.html and reads the first cannon's gun post through the `__labCannon` DEV hook. The post
 * takes a small hit and must stay up, then a lethal hit and must go down. Through `__labCannonHit` the
 * same takeHit as a sword blow is used. The carriage and its cannonballs are not destructible.
 * Last line: CHECK-CANNON-BREAK ok | FAIL.
 * Usage: node scripts/check-cannon-break.mjs
 */
import { rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Cdp, connectPage, freePort, launchChrome, sleep, startVite, waitHttp } from './lib/cdp.mjs';

const GAME_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');

const exceptions = [];
/** @type {Cdp} */
let cdp;

async function evalJs(expression) {
  const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text ?? 'eval failed');
  return r.result.value;
}
const postAlive = async () => (await evalJs('window.__labCannon()')).cannons[0].postAlive;
const hit = (damage) => evalJs(`window.__labCannonHit(0, ${damage})`);

async function main() {
  const viteHttp = await freePort();
  const chromeDebug = await freePort();
  const vite = startVite(GAME_DIR, viteHttp);
  const { proc: chrome, profile } = launchChrome({ port: chromeDebug, winW: 1280, winH: 800 });
  const failures = [];
  try {
    await waitHttp(`http://localhost:${viteHttp}/lab.html`, 90000, (t) => t.length > 0);
    cdp = await connectPage(chromeDebug);
    cdp.on((m) => {
      if (m.method === 'Runtime.exceptionThrown') {
        const d = m.params.exceptionDetails;
        exceptions.push(d.exception?.description ?? d.text ?? 'exception');
      }
    });
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');
    await cdp.send('Page.navigate', { url: `http://localhost:${viteHttp}/lab.html` });
    const t0 = Date.now();
    while (Date.now() - t0 < 60000) {
      if (await evalJs('!!window.__labCannonHit')) break;
      await sleep(500);
    }
    if (!(await evalJs('!!window.__labCannonHit'))) throw new Error('__labCannonHit missing (lab boot did not finish)');
    await sleep(1000);

    if ((await postAlive()) !== true) failures.push('post not alive at boot');
    if (!(await hit(1))) failures.push('post: a 1-damage hit did not land');
    if ((await postAlive()) !== true) failures.push('post: broke on a 1-damage hit');
    await hit(99999);
    if ((await postAlive()) !== false) failures.push('post: still alive after a lethal hit');
    // A broken post takes no further hits.
    if (await hit(99999)) failures.push('post: a dead post still took a hit');
  } catch (err) {
    failures.push(err.message ?? String(err));
  } finally {
    cdp?.close?.();
    chrome.kill('SIGTERM');
    vite.kill('SIGTERM');
    await sleep(500);
    try {
      rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
    } catch {
      // profile cleanup is best effort
    }
  }
  if (exceptions.length > 0) failures.push(`${exceptions.length} page exception(s): ${exceptions[0]}`);
  console.log(failures.length === 0 ? 'CHECK-CANNON-BREAK ok' : `CHECK-CANNON-BREAK FAIL: ${failures.join('; ')}`);
  process.exitCode = failures.length === 0 ? 0 : 1;
}

main().catch((err) => {
  console.log(`CHECK-CANNON-BREAK FAIL: ${err.message ?? err}`);
  process.exitCode = 1;
});
