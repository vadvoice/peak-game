#!/usr/bin/env node
/**
 * Headless check of the lab house's wall lantern (dev only).
 *
 * Boots /lab.html, switches to night with the real N key, and reads the lantern bulb through the
 * `__labLantern` DEV hook. Two modes:
 *   hit   a sword-sized hit on the lantern piece: its bulb must go out (hidden at night).
 *   door  a hit that destroys the door piece the lantern rests on: the lantern must drop with physics,
 *         and its bulb must fall with it and keep burning.
 *
 * Also checks the bulb sits at door height at boot (between 1.6 and 2.3 m).
 *   shot [angle|front|side]  saves /tmp/lantern-shots/<view>.png from a fixed camera (no assertions).
 * Last line: CHECK-LANTERN-HOUSE ok | FAIL.
 * Usage: node scripts/check-lantern-house.mjs hit|door|shot [view]
 */
import { rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Cdp, connectPage, freePort, launchChrome, sleep, startVite, waitHttp } from './lib/cdp.mjs';

const GAME_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const MODE = process.argv[2] ?? 'hit';
const VK_N = 78;

const exceptions = [];
/** @type {Cdp} */
let cdp;

async function evalJs(expression, awaitPromise = false) {
  const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text ?? 'eval failed');
  return r.result.value;
}
const readout = () => evalJs('window.__labLantern.readout()');
const hit = (id) => evalJs(`window.__labLantern.hit(${JSON.stringify(id)})`);

async function pressN() {
  const base = { code: 'KeyN', key: 'n', windowsVirtualKeyCode: VK_N, nativeVirtualKeyCode: VK_N };
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', ...base });
  await sleep(90);
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
}

async function main() {
  const viteHttp = await freePort();
  const chromeDebug = await freePort();
  const vite = startVite(GAME_DIR, viteHttp);
  const { proc: chrome, profile } = launchChrome({ port: chromeDebug, winW: 1280, winH: 800 });
  /** @type {string | null} */
  let message = null;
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
      if (await evalJs('!!window.__labLantern')) break;
      await sleep(500);
    }
    if (!(await evalJs('!!window.__labLantern'))) throw new Error('window.__labLantern missing (lab boot did not finish)');
    await sleep(1500);
    // N toggles to night; retry if the press landed before the lab applied it (bulb still hidden).
    for (let i = 0; i < 3; i++) {
      await pressN();
      await sleep(900);
      if ((await readout())[0]?.visible) break;
    }

    const boot = await readout();
    console.log(`boot bulbs: ${JSON.stringify(boot)}`);
    if (boot.length !== 1) failures.push(`expected 1 lantern bulb in the lab house, got ${boot.length}`);
    const b0 = boot[0];
    if (b0) {
      if (!b0.inScene) failures.push('bulb is not in the scene at boot');
      if (!b0.visible) failures.push('bulb hidden at night at boot');
      if (!(b0.y >= 1.6 && b0.y <= 2.3)) failures.push(`bulb height ${b0.y.toFixed(2)} m is outside door height 1.6..2.3 m`);
    }

    if (MODE === 'shot') {
      // Calibration markers: cage top (green) and bottom (red) on the cage axis, and the cap (magenta).
      // View preset: 'angle' (default), 'front' (straight on from the street), 'side' (along the wall).
      const view = process.argv[3] ?? 'angle';
      const eyeAt = { angle: [[1.6, 2.4, 6.2], [-0.1, 2.0, 3.6]], front: [[-0.1, 1.9, 7.0], [-0.1, 1.9, 3.56]], side: [[4.5, 1.9, 3.56], [-0.1, 1.9, 3.56]] }[view];
      await evalJs(`window.__labLantern.focus(${JSON.stringify(eyeAt[0])}, ${JSON.stringify(eyeAt[1])})`);
      await sleep(800);
      await evalJs('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(1))))', true);
      const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
      const { writeFileSync, mkdirSync } = await import('node:fs');
      mkdirSync('/tmp/lantern-shots', { recursive: true });
      writeFileSync(`/tmp/lantern-shots/${view}.png`, Buffer.from(data, 'base64'));
      console.log(`shot -> /tmp/lantern-shots/${view}.png`);
    } else if (MODE === 'hit') {
      const ok = await hit('lantern_front');
      console.log(`hit lantern_front: ${ok}`);
      if (!ok) failures.push('hit on lantern_front did not land');
      await sleep(400);
      const after = (await readout())[0];
      console.log(`after hit: ${JSON.stringify(after)}`);
      if (after && after.visible) failures.push('bulb still visible at night after the lantern was destroyed');
      if (after && after.lit) failures.push('lantern still marked lit after being destroyed');
    } else if (MODE === 'door') {
      const ok = await hit('front_door');
      console.log(`hit front_door (wall it rests on): ${ok}`);
      if (!ok) failures.push('hit on front_door did not land');
      const samples = [];
      for (let i = 0; i < 16; i++) {
        await sleep(200);
        const r = (await readout())[0];
        if (r) samples.push(r);
      }
      const first = samples[0];
      // Flight = samples before the lantern settles into rubble (the bulb leaves the scene at that point).
      const settleAt = samples.findIndex((s) => !s.inScene);
      const flight = settleAt < 0 ? samples : samples.slice(0, settleAt);
      const falling = flight.filter((s) => first && s.y < first.y - 0.3);
      console.log(`bulb y over time: ${samples.map((s) => s.y.toFixed(2)).join(' ')}`);
      if (!first || !samples.length) failures.push('lantern bulb disappeared after its wall was destroyed');
      else {
        const lowest = Math.min(...samples.map((s) => s.y));
        if (lowest > first.y - 0.8) failures.push(`bulb fell only ${(first.y - lowest).toFixed(2)} m; expected a real drop`);
        if (falling.length === 0) failures.push('no sample caught the bulb while it was falling');
        if (flight.some((s) => !s.lit || !s.inScene)) failures.push('bulb went out or left the scene while falling');
        // Informational: once the lantern settles, the debris pool turns it into rubble and the bulb leaves the scene.
        const settled = samples.at(-1);
        console.log(`settled: inScene=${settled.inScene} lit=${settled.lit} y=${settled.y.toFixed(2)}`);
      }
    } else if (MODE !== 'shot') {
      failures.push(`unknown mode ${MODE}`);
    }
  } catch (err) {
    failures.push(err.message ?? String(err));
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
  console.log(`uncaught exceptions (${exceptions.length}):`);
  for (const e of exceptions) console.log(`  - ${e}`);
  if (exceptions.length > 0) failures.push(`${exceptions.length} uncaught page exception(s)`);
  message = failures.length === 0
    ? `CHECK-LANTERN-HOUSE ok (${MODE})`
    : `CHECK-LANTERN-HOUSE FAIL (${MODE}): ${failures.join('; ')}`;
  console.log(message);
  process.exitCode = failures.length === 0 ? 0 : 1;
}

main().catch((err) => {
  console.log(`CHECK-LANTERN-HOUSE FAIL: ${err.message ?? err}`);
  process.exitCode = 1;
});
