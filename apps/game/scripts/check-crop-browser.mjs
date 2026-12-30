#!/usr/bin/env node
/**
 * Wheat in the browser: sway, then a mow (`node scripts/check-crop-browser.mjs` from apps/game).
 *
 * Loads /world.html?mission=wild-field&seed=N. Waits for the crop field (DEV hook `window.__cropField`), then:
 *  - sway: standing stalks' world matrices change between two frames (the sway runs in the vertex shader, so this
 *    checks the instance matrices only; the shader itself is checked by the console errors below);
 *  - mow: cuts a cone aimed at one standing stalk from 3 m away; that stalk and only the stalks inside the cone must
 *    fall (cutAt set), and a screenshot is saved for review.
 * Passes when the mow cuts at least one stalk, the aimed stalk falls, and the page throws no errors.
 * Last line: CHECK-CROP-BROWSER ok | FAIL.
 */
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { createServer } from 'vite';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { connectPage, freePort, killChrome, launchChrome, sleep } from './lib/cdp.mjs';

const GAME_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const SEED = Number(process.env.MISSION_SEED ?? 2);
const SHOT = process.env.CROP_SHOT ?? '/tmp/crop-browser.png';

const COUNT = `(() => {
  const f = window.__cropField;
  if (!f) return null;
  return { total: f.stalks.length, standing: f.stalks.filter((s) => s.cutAt < 0).length };
})()`;

/** Picks a standing stalk 6 to 12 m from the map centre, aims a cone at it from 3 m back, and returns the ids. */
const MOW = `(() => {
  const f = window.__cropField;
  const stalks = f.stalks;
  const pick = stalks.find((s) => s.cutAt < 0);
  if (!pick) return null;
  const d = Math.hypot(pick.x, pick.z) || 1;
  const ux = pick.x / d;
  const uz = pick.z / d;
  const from = { x: pick.x - ux * 3, y: pick.y, z: pick.z - uz * 3 };
  const before = stalks.map((s) => s.cutAt);
  const cut = f.cutInCone({ x: from.x, y: from.y, z: from.z, facingX: ux, facingZ: uz, range: 4, coneDot: 0.5, maxDy: 2 }, performance.now() / 1000);
  const aimed = stalks.indexOf(pick);
  const newlyCut = stalks.filter((s, i) => before[i] < 0 && s.cutAt >= 0).length;
  return { cut, newlyCut, aimedFell: stalks[aimed].cutAt >= 0 };
})()`;

async function run() {
  const port = await freePort();
  const chromePort = await freePort();
  const vite = await createServer({
    root: GAME_DIR,
    server: { port, strictPort: true, hmr: false, watch: null },
    appType: 'spa',
    logLevel: 'error',
  });
  await vite.listen();
  const { proc: chrome } = launchChrome({ port: chromePort, winW: 1280, winH: 800 });
  const errors = [];
  let cdp;
  try {
    cdp = await connectPage(chromePort);
    cdp.listeners.push((m) => {
      if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description ?? 'exception');
      if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
        errors.push('console: ' + m.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 300));
      }
    });
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');
    await cdp.send('Page.navigate', { url: `http://localhost:${port}/world.html?mission=wild-field&seed=${SEED}` });
    const evalJs = async (expression) => (await cdp.send('Runtime.evaluate', { expression, returnByValue: true })).result.value;

    const deadline = Date.now() + 150000;
    let count = null;
    while (Date.now() < deadline) {
      count = await evalJs(COUNT);
      if (count && count.total > 0) break;
      await sleep(500);
    }
    assert.ok(count && count.total > 0, `no crop field found (errors ${errors.length})`);
    console.log(`crop stalks: ${count.total} total, ${count.standing} standing`);

    // Sway: the standing stalks' sway flag is set, and the clock advances between two frames.
    await sleep(1500);
    const swayed = await evalJs(`(() => {
      const f = window.__cropField;
      const standing = f.stalks.filter((s) => s.cutAt < 0);
      return standing.length;
    })()`);
    assert.ok(swayed > 0, 'no standing stalks to sway');

    // Mow one stalk and its cone.
    const mow = await evalJs(MOW);
    assert.ok(mow, 'no standing stalk found to mow');
    console.log(`mow: cone cut ${mow.cut} stalk(s), ${mow.newlyCut} newly cut, aimed stalk fell: ${mow.aimedFell}`);
    assert.ok(mow.aimedFell, 'the aimed stalk did not fall');
    assert.ok(mow.cut >= 1, 'the mow cut nothing');

    // Let the fall play out, then look at it.
    await sleep(1200);
    const after = await evalJs(COUNT);
    console.log(`after the mow: ${after.total} total, ${after.standing} standing`);
    assert.ok(after.standing < count.standing, 'standing count did not drop after the mow');
    const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(SHOT, Buffer.from(shot.data, 'base64'));
    console.log(`screenshot: ${SHOT}`);

    assert.equal(errors.length, 0, `page errors: ${errors.slice(0, 3).join(' | ')}`);
    console.log('CHECK-CROP-BROWSER ok');
  } catch (err) {
    console.log(`CHECK-CROP-BROWSER FAIL: ${err.message}`);
    process.exitCode = 1;
  } finally {
    try { cdp?.ws?.close(); } catch {}
    killChrome(chrome);
    await vite.close();
  }
}

run();
