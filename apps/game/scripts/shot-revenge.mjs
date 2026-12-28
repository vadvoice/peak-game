#!/usr/bin/env node
/**
 * Headless screenshots of the revenge state on /lab.html (dev only).
 *
 * Starts Vite, opens the lab in headless Chromium over CDP, fills the meter through the DEV hook
 * window.__labRevenge.ready(), then presses Q for real (CDP key event, same path as the player).
 * Saves: armed, ready (cooldown clear), planting, revenge (phase unarmed), two bare-hand attack frames, recalled. Files go to /tmp/revenge-shots/.
 * Exits 1 on a page exception or if phase 'unarmed' is never reached. Last line: SHOT-REVENGE ok | FAIL.
 *
 * Usage: node scripts/shot-revenge.mjs
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Cdp, connectPage, freePort, launchChrome, sleep, startVite, waitHttp } from './lib/cdp.mjs';
import { loadWheelTuning, makeWheelCaster } from './lib/wheel.mjs';

const GAME_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = '/tmp/revenge-shots';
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

const hook = (name) => evalJs(`window.__labRevenge.${name}()`);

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
  console.log(`shot ${label}: phase=${await hook('phase')} cooldown=${(await hook('cooldown')).toFixed(1)} -> ${path}`);
}

/** Real key press through the input stack (keydown/keyup with the code, not a direct call). */
async function pressKey(code, key, vk) {
  const base = { code, key, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk };
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', ...base });
  await sleep(90);
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
}
let caster;
/** Summon or recall: a real Tab-wheel cast (flick to the Spirit of Revenge slice, release, trace). */
const castRevenge = () => caster('revenge');
const pressQ = () => castRevenge();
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

  let message = 'SHOT-REVENGE FAIL: unknown';
  try {
    await waitHttp(`http://localhost:${viteHttp}/lab.html`, 90000, (t) => t.length > 0);
    cdp = await connectPage(chromeDebug);
    caster = makeWheelCaster({ cdp, evalJs, T: await loadWheelTuning(GAME_DIR), width: WIN_W, height: WIN_H });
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

    // Boot finished when the DEV hook exists.
    const t0 = Date.now();
    while (Date.now() - t0 < 60000) {
      if (await evalJs('!!window.__labRevenge')) break;
      await sleep(500);
    }
    if (!(await evalJs('!!window.__labRevenge'))) throw new Error('window.__labRevenge missing (boot did not finish)');
    await sleep(2500);

    console.log(`drawCalls before revenge: ${await hook('drawCalls')}`);
    await shot('armed');

    await hook('ready');
    await sleep(200);
    await shot('ready');

    // Summon: a real wheel cast starts the ritual (summonSec, then plantSec). Lab hostiles can hit the hero
    // mid-summon, which cancels it by design, so retry (healed each time).
    let unarmed = false;
    for (let attempt = 1; attempt <= 5 && !unarmed; attempt++) {
      // Lab hostiles can hit the hero, and a hit cancels the summon by design: heal to full first.
      await evalJs('window.__labRevenge.heal && window.__labRevenge.heal()');
      await sleep(100);
      console.log(`attempt ${attempt}: hp before cast ${await hook('hp')}`);
      await pressQ();
      // Timeline of the first second after the cast: shows whether a hit or the cast itself drops the summon.
      const t0 = Date.now();
      let last = '';
      while (Date.now() - t0 < 1200) {
        const p = await hook('phase');
        if (p !== last) console.log(`attempt ${attempt}: +${Date.now() - t0} ms phase ${p}`);
        last = p;
        await sleep(50);
      }
      const phase = await pollPhase((p) => p === 'unarmed', 7000);
      if (phase === 'unarmed') {
        unarmed = true;
      } else {
        console.log(`attempt ${attempt}: ended in ${phase}`);
        await hook('ready');
      }
    }
    if (!unarmed) throw new Error('phase never reached unarmed after Q');

    console.log(`drawCalls during revenge: ${await hook('drawCalls')}`);
    await sleep(400);
    await shot('revenge');

    // Bare-hand attack: two frames of an F strike (spirit arms should move with the hero).
    await pressKey('KeyF', 'f', VK_F);
    await sleep(160);
    await shot('attack-a');
    await sleep(260);
    await shot('attack-b');

    // Recall: Q while unarmed. Feasible while the hero is still near the planted saber.
    await pressQ();
    const recall = await pollPhase((p) => p === 'returning' || p === 'armed', 3000);
    if (recall === 'returning' || recall === 'armed') {
      await shot('recalled');
    } else {
      console.log(`recall not started (phase ${recall}); no recalled shot`);
    }

    // Cooldown: once the return ends the spirit is armed with a cooldown; a cast during it must be refused.
    const afterReturn = await pollPhase((p) => p === 'armed', 6000);
    const cd = await hook('cooldown');
    console.log(`after return: phase=${afterReturn} cooldown=${cd.toFixed(1)}s`);
    if (afterReturn !== 'armed' || !(cd > 1)) throw new Error('cooldown did not start after the return');
    await pressQ();
    await sleep(1200);
    const during = await hook('phase');
    console.log(`cast during cooldown: phase=${during} cooldown=${(await hook('cooldown')).toFixed(1)}s`);
    if (during !== 'armed') throw new Error(`summon not refused during cooldown (phase ${during})`);
    message = 'SHOT-REVENGE ok';
  } catch (err) {
    message = `SHOT-REVENGE FAIL: ${err.message ?? err}`;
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
  if (exceptions.length > 0 && message === 'SHOT-REVENGE ok') message = `SHOT-REVENGE FAIL: ${exceptions.length} uncaught page exception(s)`;
  console.log(message);
  process.exitCode = message === 'SHOT-REVENGE ok' ? 0 : 1;
}

main().catch((err) => {
  console.log(`SHOT-REVENGE FAIL: ${err.message ?? err}`);
  process.exitCode = 1;
});
