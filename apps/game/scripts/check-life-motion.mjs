#!/usr/bin/env node
/**
 * Are the mission's travellers and wildlife moving on screen? (`node scripts/check-life-motion.mjs` from apps/game)
 *
 * Loads /world.html?mission=wild-field&seed=N with no hero input, samples every piece under `generatedLife` (its
 * holder's world position), waits, samples again. Passes when enough pieces get >= MOVED_M away from spawn within the window, and the page throws no errors.
 * Last line: CHECK-LIFE-MOTION ok | FAIL.
 */
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { connectPage, freePort, killChrome, launchChrome, sleep } from './lib/cdp.mjs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const GAME_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const SEED = Number(process.env.MISSION_SEED ?? 2);
// Each piece idles for up to ~16 s before its first walk, so the window must be longer than one idle.
const WAIT_MS = Number(process.env.LIFE_WAIT_MS ?? 25000);
const SAMPLE_MS = 1000;
/** Metres a piece must travel to count as moving. */
const MOVED_M = 0.3;
/** Share of pieces that must move; wander idles, so not every piece is walking at one instant. */
const MIN_SHARE = 0.5;

// Reads holder world positions from the DEV scene hook the lab exposes (`window.__sceneBudget`).
const SAMPLE = `(() => {
  const scene = window.__sceneBudget && window.__sceneBudget.scene;
  const life = scene && scene.getObjectByName('generatedLife');
  if (!life) return null;
  return life.children.map((h) => [h.matrixWorld.elements[12], h.matrixWorld.elements[14]]);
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
  const { proc: chrome, profile } = launchChrome({ port: chromePort, winW: 1280, winH: 800 });
  const errors = [];
  let cdp;
  try {
    cdp = await connectPage(chromePort);
    cdp.listeners.push((m) => {
      if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description ?? 'exception');
    });
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');
    await cdp.send('Page.navigate', { url: `http://localhost:${port}/world.html?mission=wild-field&seed=${SEED}` });

    const evalJs = async (expression) => (await cdp.send('Runtime.evaluate', { expression, returnByValue: true })).result.value;
    // The boot hook appears first (lab scene set up), then the mission's life pieces once the ground is dressed.
    const hookDeadline = Date.now() + 90000;
    while (Date.now() < hookDeadline && !(await evalJs('!!window.__sceneBudget'))) await sleep(500);
    let first = null;
    const deadline = Date.now() + 120000;
    while (Date.now() < deadline) {
      await sleep(500);
      first = await evalJs(SAMPLE);
      if (first && first.length > 0) break;
    }
    if (!(first && first.length > 0)) {
      const text = await evalJs(`document.getElementById('app')?.textContent?.slice(0, 200) ?? ''`);
      throw new Error(`no generatedLife pieces found (boot hook ${await evalJs('!!window.__sceneBudget')}, errors ${errors.length}, app text "${text}")`);
    }
    // Track each piece's farthest distance from where it first appeared, over the whole window.
    const reach = first.map(() => 0);
    const end = Date.now() + WAIT_MS;
    while (Date.now() < end) {
      await sleep(SAMPLE_MS);
      const now = await evalJs(SAMPLE);
      assert.equal(now.length, first.length, 'piece count changed between samples');
      now.forEach((p, i) => { reach[i] = Math.max(reach[i], Math.hypot(p[0] - first[i][0], p[1] - first[i][1])); });
    }
    const moved = reach.filter((d) => d >= MOVED_M).length;
    const share = moved / first.length;
    console.log(`pieces ${first.length}, reached >= ${MOVED_M} m from spawn within ${WAIT_MS} ms: ${moved} (${(share * 100).toFixed(0)}%)`);
    assert.equal(errors.length, 0, `page errors: ${errors.slice(0, 3).join(' | ')}`);
    assert.ok(share >= MIN_SHARE, `only ${(share * 100).toFixed(0)}% of pieces moved (need ${MIN_SHARE * 100}%)`);
    console.log('CHECK-LIFE-MOTION ok');
  } catch (err) {
    console.log(`CHECK-LIFE-MOTION FAIL: ${err.message}`);
    process.exitCode = 1;
  } finally {
    try { cdp?.ws?.close(); } catch {}
    killChrome(chrome);
    await vite.close();
    void profile;
  }
}

run();
