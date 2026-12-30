#!/usr/bin/env node
/**
 * Headless win check for the generated mission (`node scripts/check-mission-win.mjs` from apps/game).
 *
 * Loads /world.html?mission=ford-ambush&seed=MISSION_SEED (default 1), kills the fort garrison through the DEV hook
 * `__labProps.hitHostile` (one blow each, by hostile index), and asserts the win line
 * appears only after the last fort hostile falls. Non-fort hostiles are left alone.
 * Last line: CHECK-FORD-AMBUSH-WIN ok | FAIL.
 */
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { Cdp, connectPage, freePort, killChrome, killVite, launchChrome, sleep, startVite, waitHttp } from './lib/cdp.mjs';

const GAME_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const WIN_W = 1280;
const WIN_H = 800;
const TEMPLATE = 'ford-ambush';
const SEED = Number(process.env.MISSION_SEED ?? 1);
const WIN_TEXT = 'Signal answered';

/** Fort garrison hostile indexes (lab list order), from the same spec the page generates. */
async function fortTargets() {
  const vite = await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom', logLevel: 'error' });
  try {
    const { generateMapSpec } = await vite.ssrLoadModule('@peak/scenarios');
    const { fortGarrisonIndexes } = await vite.ssrLoadModule('/src/mission/objectives/holdGate.ts');
    const { toLabScene } = await vite.ssrLoadModule('/src/mission/build/toLabScene.ts');
    const spec = generateMapSpec(TEMPLATE, SEED, () => {});
    const scene = toLabScene(spec);
    return fortGarrisonIndexes(spec);
  } finally {
    await vite.close();
  }
}

async function run(targets) {
  const viteHttp = await freePort();
  const chromeDebug = await freePort();
  const vite = startVite(GAME_DIR, viteHttp);
  const { proc: chrome, profile } = launchChrome({ port: chromeDebug, winW: WIN_W, winH: WIN_H });
  const problems = [];
  /** @type {Cdp | undefined} */
  let cdp;
  try {
    const url = `http://localhost:${viteHttp}/world.html?mission=${TEMPLATE}&seed=${SEED}`;
    await waitHttp(url, 90000, (t) => t.length > 0);
    cdp = await connectPage(chromeDebug);
    cdp.on((m) => {
      if (m.method === 'Runtime.exceptionThrown') {
        const d = m.params.exceptionDetails;
        problems.push(d.exception?.description ?? d.text ?? 'exception');
      }
      if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
        problems.push(`console.error: ${m.params.args?.[0]?.value ?? m.params.args?.[0]?.description ?? ''}`);
      }
    });
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: WIN_W, height: WIN_H, deviceScaleFactor: 1, mobile: false });
    await cdp.send('Page.navigate', { url });
    const evalJs = async (expression) => {
      const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: false });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.text ?? 'eval failed');
      return r.result.value;
    };
    const hasWin = () => evalJs(`document.body.innerText.includes(${JSON.stringify(WIN_TEXT)})`);

    const t0 = Date.now();
    while (Date.now() - t0 < 60000 && !(await evalJs('!!window.__labProps'))) await sleep(500);
    if (!(await evalJs('!!window.__labProps'))) throw new Error(`mission did not boot (no __labProps): ${problems.slice(0, 3).join(' | ')}`);
    await sleep(2000);

    // Kill all but the last fort hostile: the win line must stay away.
    for (const t of targets.slice(0, -1)) {
      const hit = await evalJs(`window.__labProps.hitHostile(${t}, 9999)`);
      assert.ok(hit && hit.hit && hit.killed, `hit at (${t.x},${t.z}) ${JSON.stringify(hit)}`);
      await sleep(300);
    }
    await sleep(500);
    assert.equal(await hasWin(), false, 'win line showed before the last fort hostile fell');

    // The last one: the win line must appear.
    const last = targets.at(-1);
    const aliveBefore = await evalJs('window.__labProps.alive()');
    const hit = await evalJs(`window.__labProps.hitHostile(${last}, 9999)`);
    assert.ok(hit && hit.hit && hit.killed, `last hit ${JSON.stringify(hit)}`);
    let won = false;
    const t1 = Date.now();
    while (Date.now() - t1 < 5000 && !won) {
      won = await hasWin();
      if (!won) await sleep(250);
    }
    const aliveAfter = await evalJs('window.__labProps.alive()');
    assert.ok(won, `win line did not appear after the last fort hostile fell (alive ${aliveBefore} -> ${aliveAfter}, hit ${JSON.stringify(hit)})`);
    console.log(`headless: ${targets.length} fort hostiles down, win line shown, ${problems.length} console problems`);
  } finally {
    try {
      cdp?.ws.close();
    } catch {
      /* already closed */
    }
    killChrome(chrome);
    killVite(vite);
    await sleep(800);
    try {
      rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
    } catch {
      /* browser still flushing the profile */
    }
  }
  return problems;
}

async function main() {
  const targets = await fortTargets();
  assert.ok(targets.length >= 1, 'no fort garrison');
  const problems = await run(targets);
  if (problems.length) {
    console.error(`  - console/exceptions: ${problems.slice(0, 5).join(' | ')}`);
    console.log('CHECK-FORD-AMBUSH-WIN FAIL');
    process.exit(1);
  }
  console.log('CHECK-FORD-AMBUSH-WIN ok');
  process.exit(0);
}
main().catch((err) => {
  console.error(err);
  console.log(`CHECK-FORD-AMBUSH-WIN FAIL: ${err.message ?? err}`);
  process.exit(1);
});
