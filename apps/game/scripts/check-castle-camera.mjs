#!/usr/bin/env node
/**
 * Headless check of the lab camera around the citadel (`node scripts/check-castle-camera.mjs` from apps/game).
 *
 * Places the hero inside the keep and outside it, lets the follow camera settle, and compares the camera's
 * distance from the hero. Inside, the camera must come in closer than outside, and must not end up past
 * the keep's outer wall. Saves screenshots to /tmp/castle-camera/. Uses the DEV hook `__labHero.place`.
 * Last line: CHECK-CASTLE-CAMERA ok | FAIL.
 */
import assert from 'node:assert/strict';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Cdp, connectPage, freePort, killChrome, killVite, launchChrome, sleep, startVite, waitHttp } from './lib/cdp.mjs';

const GAME_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = '/tmp/castle-camera';
const WIN_W = 1280;
const WIN_H = 800;
// Citadel origin in the destruction lab (citadels point) and its outer half-size.
const CITADEL = { x: 3, z: -150 };
const OUTER_M = 4.0;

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
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
      source: 'window.__THREE_DEVTOOLS__ = { dispatchEvent(e) { const o = e.detail; if (o && o.isScene && !window.__scene) window.__scene = o; } };',
    });
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: WIN_W, height: WIN_H, deviceScaleFactor: 1, mobile: false });
    await cdp.send('Page.navigate', { url });

    const evalJs = async (expression, awaitPromise = false) => {
      const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.text ?? 'eval failed');
      return r.result.value;
    };
    const ready = '!!window.__labHero && !!window.__scene';
    const t0 = Date.now();
    while (Date.now() - t0 < 60000 && !(await evalJs(ready))) await sleep(500);
    if (!(await evalJs(ready))) throw new Error(`lab did not boot${problems.length ? `: ${problems[0]}` : ''}`);

    // Warm-up: headless frames start late, so wait until the follow camera has moved at all (bounded).
    const cam0 = await evalJs('window.__labHero.cam()');
    const tw = Date.now();
    for (;;) {
      await sleep(500);
      const c = await evalJs('window.__labHero.cam()');
      if (Math.hypot(c.x - cam0.x, c.y - cam0.y, c.z - cam0.z) > 0.05) break;
      if (Date.now() - tw > 30000) throw new Error('render loop did not advance (camera never moved)');
    }
    const shot = async (label) => {
      const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
      writeFileSync(join(OUT, `${label}.png`), Buffer.from(data, 'base64'));
    };
    const measure = async (label, hero) => {
      await evalJs(`window.__labHero.place(${hero.x}, ${hero.y}, ${hero.z})`);
      // Headless frames are slow, so wait for the follow camera to stop moving (bounded), not for a fixed time.
      let cam = await evalJs('window.__labHero.cam()');
      const t1 = Date.now();
      for (;;) {
        await sleep(1000);
        const next = await evalJs('window.__labHero.cam()');
        const still = Math.hypot(next.x - cam.x, next.y - cam.y, next.z - cam.z) < 0.02;
        cam = next;
        if ((still && Date.now() - t1 > 6000) || Date.now() - t1 > 40000) break;
      }
      const pos = await evalJs('window.__labHero.pos()');
      // Horizontal distance: the 3D one also counts the feet-to-look-point height, which is not the camera setting.
      const d = Math.hypot(cam.x - pos.x, cam.z - pos.z);
      results[label] = { distance: d, cam, pos };
      console.log(`${label}: hero ${JSON.stringify(pos)} cam ${JSON.stringify(cam)} horizontal ${d.toFixed(2)}`);
      await shot(label);
      return { d, cam };
    };

    const inside = await measure('inside', { x: CITADEL.x, y: 1.6, z: CITADEL.z });
    // Far enough off the keep that its walls cannot pull the camera in.
    const outside = await measure('outside', { x: CITADEL.x, y: 1.6, z: CITADEL.z + OUTER_M + 20 });

    assert.ok(inside.d < outside.d - 3, `inside ${inside.d.toFixed(2)} m should be well closer than outside ${outside.d.toFixed(2)} m`);
    const dx = Math.abs(inside.cam.x - CITADEL.x);
    const dz = Math.abs(inside.cam.z - CITADEL.z);
    assert.ok(dx <= OUTER_M + 0.2 && dz <= OUTER_M + 0.2, `inside camera past the outer wall at (${inside.cam.x.toFixed(2)}, ${inside.cam.z.toFixed(2)})`);
    assert.equal(problems.length, 0, `exceptions: ${problems.slice(0, 3).join(' | ')}`);
    writeFileSync(join(OUT, 'results.json'), JSON.stringify(results, null, 2));
    console.log(`horizontal camera distance: inside ${inside.d.toFixed(2)} m, outside ${outside.d.toFixed(2)} m; shots in ${OUT}`);
    console.log('CHECK-CASTLE-CAMERA ok');
  } catch (err) {
    console.error(err.message ?? err);
    console.log(`CHECK-CASTLE-CAMERA FAIL: ${err.message ?? err}`);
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
      /* browser still flushing the profile */
    }
  }
}

main();
