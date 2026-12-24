#!/usr/bin/env node
/**
 * Headless screenshots of the berserk state on /arena.html (dev only).
 *
 * Starts Vite, opens the arena in headless Chromium over CDP, fills the meter through the DEV hook
 * window.__arenaBerserk.fill(), then presses Q for real (CDP key event, same path as the player).
 * Saves: armed, ready (meter full), planting, berserk (phase unarmed), two bare-hand attack frames, recalled. Files go to /tmp/berserk-shots/.
 * Exits 1 on a page exception or if phase 'unarmed' is never reached. Last line: SHOT-BERSERK ok | FAIL.
 *
 * Usage: node scripts/shot-berserk.mjs
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Cdp, connectPage, freePort, launchChrome, sleep, startVite, waitHttp } from './lib/cdp.mjs';

const GAME_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = '/tmp/berserk-shots';
const WIN_W = 1280;
const WIN_H = 800;
const VK_Q = 81;

const exceptions = [];
const shots = [];
let shotIndex = 0;
/** @type {Cdp} */
let cdp;

async function evalJs(expression, awaitPromise = false) {
  const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text ?? 'eval failed');
  return r.result.value;
}

const hook = (name) => evalJs(`window.__arenaBerserk.${name}()`);

async function settle() {
  await evalJs('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(1))))', true);
}

async function shot(label) {
  shotIndex += 1;
  const name = `${String(shotIndex).padStart(2, '0')}-${label}.png`;
  await settle();
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
  const path = join(OUT, name);
  writeFileSync(path, Buffer.from(data, 'base64'));
  shots.push(path);
  console.log(`shot ${label}: phase=${await hook('phase')} meter=${(await hook('meter')).toFixed(1)} -> ${path}`);
}

/** Real key press through the input stack (keydown/keyup with the code, not a direct call). */
async function pressKey(code, key, vk) {
  const base = { code, key, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk };
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', ...base });
  await sleep(90);
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
}
const pressQ = () => pressKey('KeyQ', 'q', VK_Q);
const VK_F = 70;

async function pollPhase(predicate, timeoutMs) {
  const t0 = Date.now();
  let phase = await hook('phase');
  while (Date.now() - t0 < timeoutMs) {
    phase = await hook('phase');
    if (predicate(phase)) return phase;
    await sleep(100);
  }
  return phase;
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });

  const viteHttp = await freePort();
  const chromeDebug = await freePort();
  const vite = startVite(GAME_DIR, viteHttp);
  const { proc: chrome, profile } = launchChrome({ port: chromeDebug, winW: WIN_W, winH: WIN_H });

  let message = 'SHOT-BERSERK FAIL: unknown';
  try {
    await waitHttp(`http://localhost:${viteHttp}/arena.html`, 90000, (t) => t.length > 0);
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
    await cdp.send('Page.navigate', { url: `http://localhost:${viteHttp}/arena.html` });

    // Boot finished when the DEV hook exists.
    const t0 = Date.now();
    while (Date.now() - t0 < 60000) {
      if (await evalJs('!!window.__arenaBerserk')) break;
      await sleep(500);
    }
    if (!(await evalJs('!!window.__arenaBerserk'))) throw new Error('window.__arenaBerserk missing (boot did not finish)');
    await sleep(2500);

    console.log(`drawCalls before berserk: ${await hook('drawCalls')}`);
    await shot('armed');

    await hook('fill');
    await sleep(200);
    await shot('ready');

    // Q while armed with a full meter starts the plant. Retry fill + Q if a hit cancels it.
    let unarmed = false;
    for (let attempt = 1; attempt <= 3 && !unarmed; attempt++) {
      await pressQ();
      const phase = await pollPhase((p) => p === 'planting' || p === 'unarmed', 3000);
      if (phase === 'planting') {
        const planting = pollPhase((p) => p === 'unarmed', 10000);
        await shot('planting');
        unarmed = (await planting) === 'unarmed';
      } else if (phase === 'unarmed') {
        unarmed = true;
      } else {
        console.log(`attempt ${attempt}: still ${phase}, refill and retry Q`);
        await hook('fill');
      }
    }
    if (!unarmed) throw new Error('phase never reached unarmed after Q');

    console.log(`drawCalls during berserk: ${await hook('drawCalls')}`);
    await sleep(400);
    await shot('berserk');

    // Bare-hand attack: two frames of an F strike (spirit arms should move with the hero).
    await pressKey('KeyF', 'f', VK_F);
    await sleep(160);
    await shot('attack-a');
    await sleep(260);
    await shot('attack-b');

    // Recall: Q while unarmed. Feasible while the hero is still near the planted saber.
    await pressQ();
    const recall = await pollPhase((p) => p === 'recalling' || p === 'armed', 3000);
    if (recall === 'recalling' || recall === 'armed') {
      await shot('recalled');
    } else {
      console.log(`recall not started (phase ${recall}); no recalled shot`);
    }
    message = 'SHOT-BERSERK ok';
  } catch (err) {
    message = `SHOT-BERSERK FAIL: ${err.message ?? err}`;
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

  console.log(`screenshots: ${OUT} (${shots.length} files)`);
  console.log(`uncaught exceptions (${exceptions.length}):`);
  for (const e of exceptions) console.log(`  - ${e}`);
  if (exceptions.length > 0 && message === 'SHOT-BERSERK ok') message = `SHOT-BERSERK FAIL: ${exceptions.length} uncaught page exception(s)`;
  console.log(message);
  process.exitCode = message === 'SHOT-BERSERK ok' ? 0 : 1;
}

main().catch((err) => {
  console.log(`SHOT-BERSERK FAIL: ${err.message ?? err}`);
  process.exitCode = 1;
});
