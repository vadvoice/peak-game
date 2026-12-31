#!/usr/bin/env node
/**
 * Headless check: the strip's houses (hub + fort) are breakable lab houses, not solid meshes (dev only).
 *
 * Boots /strip.html?mission=odesa, reads the breakable houses through the `__breakableHouses` DEV hook, and
 * checks: one house per hub house and fort house, each with combat pieces; a 1-damage hit on a piece's target
 * lands and does not kill it; a lethal hit kills it.
 * Last line: CHECK-STRIP-HOUSES ok | FAIL.
 * Usage: node scripts/check-strip-houses.mjs
 */
import { rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Cdp, connectPage, freePort, killChrome, killVite, launchChrome, sleep, startVite, waitHttp } from './lib/cdp.mjs';

const GAME_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const EXPECTED_HOUSES = 'hub.houses + fort house buildings';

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
  const failures = [];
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
    await sleep(1000);

    const count = await evalJs('window.__breakableHouses?.length ?? 0');
    if (count < 2) failures.push(`only ${count} breakable houses placed (expected ${EXPECTED_HOUSES})`);

    // Each house contributes combat pieces; one piece takes a small hit, then a lethal one.
    const probe = await evalJs(`(() => {
      const houses = window.__breakableHouses;
      const targets = [];
      houses.forEach((h) => h.pushCombatTargets(targets));
      if (targets.length === 0) return { pieces: 0 };
      const t = targets[0];
      const small = t.takeHit({ damage: 1, dirX: 1, dirZ: 0, impulse: 4, stagger: true }).hit;
      const aliveAfterSmall = t.alive;
      const lethal = t.takeHit({ damage: 99999, dirX: 1, dirZ: 0, impulse: 4, stagger: true }).hit;
      return { pieces: targets.length, small, aliveAfterSmall, lethal, aliveAfterLethal: t.alive };
    })()`);
    if (!probe.pieces) failures.push('no combat pieces from any breakable house');
    else {
      if (!probe.small) failures.push('a 1-damage hit on a house piece did not land');
      if (!probe.aliveAfterSmall) failures.push('a house piece died on a 1-damage hit');
      if (!probe.lethal) failures.push('a lethal hit on a house piece did not land');
      if (probe.aliveAfterLethal) failures.push('a house piece survived a lethal hit');
    }
    if (exceptions.length) failures.push(`page exceptions: ${exceptions.slice(0, 3).join(' | ')}`);
    console.log(`houses=${count} pieces=${probe.pieces}`);
  } finally {
    killChrome(chrome);
    killVite(vite);
    rmSync(profile, { recursive: true, force: true });
  }
  if (failures.length) {
    console.log(`CHECK-STRIP-HOUSES FAIL\n - ${failures.join('\n - ')}`);
    process.exitCode = 1;
  } else {
    console.log('CHECK-STRIP-HOUSES ok');
  }
}

main().catch((err) => {
  console.error(err);
  console.log('CHECK-STRIP-HOUSES FAIL');
  process.exitCode = 1;
});
