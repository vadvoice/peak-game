#!/usr/bin/env node
/**
 * Headless check of the lab cannon's breakable parts (dev only).
 *
 * Boots /lab.html and reads the first cannon's gun post parts through the `__labCannon` DEV hook. The post is
 * six pieces: 0-3 flank walls, 4-5 rear corner stones. Every piece is its own part: a small hit on the
 * rear-left flank (part 0) must not break it; a lethal hit must break that flank only (part 1 stays up); a
 * lethal hit on the rear-left corner stone (part 4) must break that stone only.
 * Through `__labCannonHit(cannon, part, damage)` the same takeHit as a sword blow is used. The modelled
 * cannon body is breakable too: a lethal `__labCannonBodyHit(cannon, damage)` wrecks it (cannon.wrecked),
 * a wrecked body takes no hit, and the Backspace reset restores body, posts and firing. The loaded cannonball
 * is not destructible.
 * Last line: CHECK-CANNON-BREAK ok | FAIL.
 * Usage: node scripts/check-cannon-break.mjs
 */
import { rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Cdp, connectPage, freePort, launchChrome, sleep, startVite, waitHttp } from './lib/cdp.mjs';

const GAME_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');

const exceptions = [];
/** Asset load errors: a missing texture or GLTF fails silently in the scene, so the page log is watched too. */
const assetErrors = [];
const ASSET_ERR = /GLTF|colormap|texture|Failed to load|404/i;
/** @type {Cdp} */
let cdp;

async function evalJs(expression) {
  const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text ?? 'eval failed');
  return r.result.value;
}
const STONE = 4;
const postsAlive = async () => (await evalJs('window.__labCannon()')).cannons[0].postsAlive;
const hitPart = (part, damage) => evalJs(`window.__labCannonHit(0, ${part}, ${damage})`);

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
      if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
        const text = m.params.args.map((a) => a.value ?? a.description ?? '').join(' ');
        if (ASSET_ERR.test(text)) assetErrors.push(text);
      }
      if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') {
        if (ASSET_ERR.test(m.params.entry.text)) assetErrors.push(m.params.entry.text);
      }
    });
    await cdp.send('Runtime.enable');
    await cdp.send('Log.enable');
    await cdp.send('Page.enable');
    await cdp.send('Page.navigate', { url: `http://localhost:${viteHttp}/lab.html` });
    const t0 = Date.now();
    while (Date.now() - t0 < 60000) {
      if (await evalJs('!!window.__labCannonHit')) break;
      await sleep(500);
    }
    if (!(await evalJs('!!window.__labCannonHit'))) throw new Error('__labCannonHit missing (lab boot did not finish)');
    await sleep(1000);

    const up = await postsAlive();
    if (!Array.isArray(up) || up.length !== 6 || !up.every(Boolean)) failures.push('posts not all alive at boot');
    if (!(await hitPart(0, 1))) failures.push('wall: a 1-damage hit did not land');
    if ((await postsAlive())[0] !== true) failures.push('wall: broke on a 1-damage hit');
    await hitPart(0, 99999);
    const afterWall = await postsAlive();
    if (afterWall[0] !== false) failures.push('wall: still alive after a lethal hit');
    if (afterWall[1] !== true) failures.push('wall: the neighbouring flank broke with it');
    // A broken part takes no further hits.
    if (await hitPart(0, 99999)) failures.push('wall: a dead part still took a hit');
    await hitPart(STONE, 99999);
    const afterStone = await postsAlive();
    if (afterStone[STONE] !== false) failures.push('stone: still alive after a lethal hit');
    if (afterStone[1] !== true || afterStone[5] !== true) failures.push('stone: a separate element broke with it');
    // Cannon body: a 1-damage hit lands and does not wreck; a lethal hit wrecks; a wrecked body takes no hit.
    const wrecked = async () => (await evalJs('window.__labCannon()')).cannons[0].wrecked;
    if (await wrecked()) failures.push('body: wrecked before any body hit');
    if (!(await evalJs('window.__labCannonBodyHit(0, 1)'))) failures.push('body: a 1-damage hit did not land');
    if (await wrecked()) failures.push('body: wrecked by a 1-damage hit');
    await evalJs('window.__labCannonBodyHit(0, 99999)');
    await sleep(300);
    if (!(await wrecked())) failures.push('body: a lethal hit did not wreck the cannon');
    if (await evalJs('window.__labCannonBodyHit(0, 1)')) failures.push('body: a wrecked cannon took a hit');
    // Reset (Backspace) restores the cannon whole: body, posts, and a hit lands again.
    await evalJs("window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Backspace' }))");
    await sleep(500);
    if (await wrecked()) failures.push('reset: the cannon stayed wrecked');
    if ((await postsAlive()).some((a) => !a)) failures.push('reset: a gun post stayed broken');
    if (!(await evalJs('window.__labCannonBodyHit(0, 1)'))) failures.push('reset: the cannon body does not take hits');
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
  if (assetErrors.length > 0) failures.push(`${assetErrors.length} asset load error(s): ${assetErrors[0]}`);
  console.log(failures.length === 0 ? 'CHECK-CANNON-BREAK ok' : `CHECK-CANNON-BREAK FAIL: ${failures.join('; ')}`);
  process.exitCode = failures.length === 0 ? 0 : 1;
}

main().catch((err) => {
  console.log(`CHECK-CANNON-BREAK FAIL: ${err.message ?? err}`);
  process.exitCode = 1;
});
