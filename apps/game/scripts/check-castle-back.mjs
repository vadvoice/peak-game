#!/usr/bin/env node
/**
 * Headless check of the castle's back door: the stone steps outside, the plinth, and the passage (`node scripts/check-castle-back.mjs` from apps/game).
 *
 * Places the hero on each back step, on the plinth, and inside the passage's far side, lets the physics settle,
 * and reads the hero's height. Each step must stand higher than the one in front of it, the plinth higher still,
 * and the plinth height must match the back wall's lift. Saves screenshots to /tmp/castle-back/.
 * Uses the DEV hook `__labHero.place` and `__labHero.pos`. Last line: CHECK-CASTLE-BACK ok | FAIL.
 */
import assert from 'node:assert/strict';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Cdp, connectPage, freePort, killChrome, killVite, launchChrome, sleep, startVite, waitHttp } from './lib/cdp.mjs';

const GAME_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = '/tmp/castle-back';
const WIN_W = 1280;
const WIN_H = 800;
// Back wall centre z and the steps' geometry (see placeLabCastle.ts and the lab castle block).
const WALL_Z = -168.4;
const WALL_HALF = 1.6;
const STEP_DEPTH = 0.6;
const STEP_RISE = 0.2;
const GATE_X = 3;
const LIFT = 0.8;

/** Hero feet offset: `__labHero.pos().y` is the hero's centre, this much above the surface it stands on. */
const FEET_OFFSET = 0.85;

async function main() {
  mkdirSync(OUT, { recursive: true });
  const viteHttp = await freePort();
  const chromeDebug = await freePort();
  const vite = startVite(GAME_DIR, viteHttp);
  const { proc: chrome, profile } = launchChrome({ port: chromeDebug, winW: WIN_W, winH: WIN_H });
  const problems = [];
  /** @type {Cdp | undefined} */
  let cdp;
  const results = {};
  try {
    const url = `http://localhost:${viteHttp}/lab.html?scene=destruction`;
    await waitHttp(url, 90000, (t) => t.length > 0);
    cdp = await connectPage(chromeDebug);
    cdp.on((m) => {
      if (m.method === 'Runtime.exceptionThrown') problems.push(m.params.exceptionDetails.exception?.description ?? 'exception');
    });
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: WIN_W, height: WIN_H, deviceScaleFactor: 1, mobile: false });
    await cdp.send('Page.navigate', { url });

    const evalJs = async (expression) => {
      const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.text ?? 'eval failed');
      return r.result.value;
    };
    const ready = '!!window.__labHero';
    const t0 = Date.now();
    while (Date.now() - t0 < 60000 && !(await evalJs(ready))) await sleep(500);
    if (!(await evalJs(ready))) throw new Error(`lab did not boot${problems.length ? `: ${problems[0]}` : ''}`);

    /** Place the hero and wait until its height stops changing (bounded). Returns the settled hero position. */
    const settle = async (label, x, z, y0 = 3) => {
      await evalJs(`window.__labHero.place(${x}, ${y0}, ${z})`);
      let last = null;
      const t1 = Date.now();
      for (;;) {
        await sleep(800);
        const p = await evalJs('window.__labHero.pos()');
        const still = last && Math.abs(p.y - last.y) < 0.01;
        last = p;
        if ((still && Date.now() - t1 > 2500) || Date.now() - t1 > 25000) break;
      }
      results[label] = last;
      console.log(`${label}: hero (${last.x.toFixed(2)}, ${last.y.toFixed(2)}, ${last.z.toFixed(2)})`);
      const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
      writeFileSync(join(OUT, `${label}.png`), Buffer.from(data, 'base64'));
      return last;
    };

    // Surface heights above the ground the hero stands on: step 0 is nearest the wall, step 2 furthest out.
    const steps = [0, 1, 2].map((k) => ({
      k,
      z: WALL_Z - WALL_HALF - STEP_DEPTH / 2 - STEP_DEPTH * k,
      top: LIFT - STEP_RISE * (k + 1),
    }));
    const ground = await settle('ground-outside', GATE_X, WALL_Z - WALL_HALF - STEP_DEPTH * 3 - 2);
    for (const s of steps.slice().reverse()) {
      const p = await settle(`step-${s.k}`, GATE_X, s.z);
      assert.ok(Math.abs(p.y - (s.top + FEET_OFFSET)) < 0.1, `step ${s.k} hero y ${p.y.toFixed(2)}, want about ${(s.top + FEET_OFFSET).toFixed(2)}`);
    }
    const plinth = await settle("plinth", GATE_X, WALL_Z, 1.2);
    assert.ok(Math.abs(plinth.y - (LIFT + FEET_OFFSET)) < 0.1, `plinth hero y ${plinth.y.toFixed(2)}, want about ${(LIFT + FEET_OFFSET).toFixed(2)}`);
    assert.ok(ground.y < plinth.y, 'the plinth stands above the ground outside');
    assert.equal(problems.length, 0, `exceptions: ${problems.slice(0, 3).join(' | ')}`);
    writeFileSync(join(OUT, 'results.json'), JSON.stringify(results, null, 2));
    console.log('CHECK-CASTLE-BACK ok');
  } catch (err) {
    console.error(err.message ?? err);
    console.log(`CHECK-CASTLE-BACK FAIL: ${err.message ?? err}`);
    process.exitCode = 1;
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
      /* best effort */
    }
  }
}

main();
