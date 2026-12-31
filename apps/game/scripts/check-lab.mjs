#!/usr/bin/env node
/**
 * Headless smoke check of the fresh lab (dev only): `node scripts/check-lab.mjs`.
 *
 * Boots /lab.html, waits for the DEV hook `window.__labPack`, then checks: the three pad guards
 * and the three town guards (six foes) are alive, the hero stands with HP, and no uncaught exception was thrown.
 * Hits the house door piece, a watchtower base wedge and a lumbermill wall and checks the live target count drops.
 * Checks the cannon sits 15 m from the walk-in house with its muzzle on it.
 * Writes a screenshot to /tmp/lab-check/lab.png for a visual pass.
 * Last line: CHECK-LAB ok | FAIL.
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Cdp, connectPage, freePort, launchChrome, sleep, startVite, waitHttp } from './lib/cdp.mjs';

const GAME_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = '/tmp/lab-check';
const WIN_W = 1280;
const WIN_H = 800;
const EXPECT_FOES = 37; // default lab: three pad guards, three town guards and the castle garrison (31)

const exceptions = [];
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

  let message = 'CHECK-LAB FAIL: unknown';
  let exitCode = 1;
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
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: WIN_W, height: WIN_H, deviceScaleFactor: 1, mobile: false });
    await cdp.send('Page.navigate', { url: `http://localhost:${viteHttp}/lab.html` });

    const t0 = Date.now();
    while (Date.now() - t0 < 60000) {
      if (await evalJs('!!window.__labPack')) break;
      await sleep(500);
    }
    if (!(await evalJs('!!window.__labPack'))) {
      throw new Error(`lab boot did not finish (no __labPack)${exceptions.length ? `: ${exceptions.slice(0, 3).join(' | ')}` : ''}`);
    }
    await sleep(2500);

    const foes = await evalJs('window.__labPack.foes().length');
    const hp = await evalJs('window.__labPack.hero().hp');
    if (foes !== EXPECT_FOES) throw new Error(`expected ${EXPECT_FOES} foes alive, got ${foes}`);
    if (!(hp > 0)) throw new Error(`hero hp ${hp}`);
    // Feel check: a sword-sized hit on a house door must land and take the piece out of the live count.
    const before = await evalJs('window.__labProps.alive()');
    const landed = await evalJs("window.__labLantern.hit('front_door')");
    await sleep(600);
    const after = await evalJs('window.__labProps.alive()');
    if (!landed) throw new Error('house front_door hit did not land');
    if (!(after < before)) throw new Error(`house hit did not break a piece (live ${before} -> ${after})`);
    // Tower wedge hit: the same blow path takes a watchtower base wedge out of the live count.
    const towerBefore = await evalJs('window.__labProps.alive()');
    const towerLanded = await evalJs("window.__labLantern.hit('tower_b_0')");
    await sleep(600);
    const towerAfter = await evalJs('window.__labProps.alive()');
    if (!towerLanded) throw new Error('tower tower_b_0 hit did not land');
    if (!(towerAfter < towerBefore)) throw new Error(`tower hit did not break a wedge (live ${towerBefore} -> ${towerAfter})`);
    // Lumbermill wall hit: the same blow path takes a mill wall out of the live count.
    const millBefore = await evalJs('window.__labProps.alive()');
    const millLanded = await evalJs("window.__labLantern.hit('mill_wall_front')");
    await sleep(600);
    const millAfter = await evalJs('window.__labProps.alive()');
    if (!millLanded) throw new Error('lumbermill mill_wall_front hit did not land');
    if (!(millAfter < millBefore)) throw new Error(`mill hit did not break a piece (live ${millBefore} -> ${millAfter})`);
    // Cannon geometry: 15 m from the walk-in house, muzzle pointing straight at it.
    const cannon = (await evalJs('window.__labCannon()')).cannons[0];
    const dist = Math.hypot(0 - cannon.x, 0 - cannon.z);
    const muzzle = { x: Math.sin(cannon.yaw), z: Math.cos(cannon.yaw) };
    const toHouse = { x: (0 - cannon.x) / dist, z: (0 - cannon.z) / dist };
    const aim = muzzle.x * toHouse.x + muzzle.z * toHouse.z;
    if (Math.abs(dist - 15) > 0.25) throw new Error(`cannon is ${dist.toFixed(2)} m from the house, want 15`);
    if (!(aim > 0.99)) throw new Error(`muzzle is off the house (cos ${aim.toFixed(3)})`);
    const pile = cannon.pile;
    const pileDist = Math.hypot(0 - pile.x, 0 - pile.z);
    if (Math.abs(pileDist - 15) > 0.25) throw new Error(`ball pile is ${pileDist.toFixed(2)} m from the house, want 15`);
    if (exceptions.length > 0) throw new Error(`uncaught: ${exceptions.slice(0, 3).join(' | ')}`);

    await evalJs('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(1))))', true);
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(OUT, 'lab.png'), Buffer.from(data, 'base64'));
    console.log(`foes=${foes} hero.hp=${hp} live ${before} -> ${after} after house hit; cannon ${dist.toFixed(2)} m, aim ${aim.toFixed(3)}, pile ${pileDist.toFixed(2)} m; screenshot=${join(OUT, 'lab.png')}`);
    message = 'CHECK-LAB ok';
    exitCode = 0;
  } catch (err) {
    message = `CHECK-LAB FAIL: ${err.message ?? err}`;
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
  console.log(message);
  process.exit(exitCode);
}

main();
