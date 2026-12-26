#!/usr/bin/env node
/**
 * Headless check that the berserk sword swing breaks props in the destruction lab (dev only).
 *
 * Starts Vite, opens /lab.html in headless Chromium over CDP, and drives the game with real CDP key
 * presses (same input path as the player). Needs two DEV hooks that the lab does NOT expose yet:
 *   window.__labBerserk = { fill(), phase(), meter() }   same shape as the arena's __arenaBerserk
 *   window.__labProps   = { alive(), aimAtCluster() }    alive(): count of live breakable props;
 *                                                        aimAtCluster(): turns/places the hero to face
 *                                                        the densest prop cluster
 * Without them the script still boots the lab, takes a baseline shot, presses F once as a smoke test,
 * reports exceptions, and exits 2 with SHOT-BERSERK-LAB BLOCKED (no fake numbers).
 *
 * Saves screenshots to /tmp/berserk-lab-shots/. Last line: SHOT-BERSERK-LAB ok | FAIL | BLOCKED.
 * Usage: node scripts/shot-berserk-lab.mjs
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Cdp, connectPage, freePort, launchChrome, sleep, startVite, waitHttp } from './lib/cdp.mjs';

const GAME_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = '/tmp/berserk-lab-shots';
const WIN_W = 1280;
const WIN_H = 800;
const VK_Q = 81;
const VK_F = 70;
const SWINGS = 4; // F presses while berserk is on: alternates spiritSlash / spiritSlam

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

const hook = (name) => evalJs(`window.__labBerserk.${name}()`);
const propsHook = (name) => evalJs(`window.__labProps.${name}()`);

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
  console.log(`shot ${label} -> ${path}`);
  return path;
}

/** Real key press through the input stack (keydown/keyup with the code, not a direct call). */
async function pressKey(code, key, vk) {
  const base = { code, key, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk };
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', ...base });
  await sleep(90);
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
}
const pressQ = () => pressKey('KeyQ', 'q', VK_Q);
const pressF = () => pressKey('KeyF', 'f', VK_F);

async function pollBerserk(predicate, timeoutMs) {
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
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });

  const viteHttp = await freePort();
  const chromeDebug = await freePort();
  const vite = startVite(GAME_DIR, viteHttp);
  const { proc: chrome, profile } = launchChrome({ port: chromeDebug, winW: WIN_W, winH: WIN_H });

  let message = 'SHOT-BERSERK-LAB FAIL: unknown';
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

    // __labCannon is the lab's existing DEV read-out; it appears once boot has finished.
    const t0 = Date.now();
    while (Date.now() - t0 < 60000) {
      if (await evalJs('!!window.__labCannon')) break;
      await sleep(500);
    }
    if (!(await evalJs('!!window.__labCannon'))) throw new Error('window.__labCannon missing (lab boot did not finish)');
    await sleep(2500);
    await shot('lab-loaded');

    const hasBerserk = await evalJs('!!window.__labBerserk');
    const hasProps = await evalJs('!!window.__labProps');
    if (!hasBerserk || !hasProps) {
      // Smoke test only: plain hero melee, no berserk and no prop count.
      await pressF();
      await sleep(400);
      await shot('melee-smoke');
      const missing = [!hasBerserk && '__labBerserk', !hasProps && '__labProps'].filter(Boolean).join(', ');
      message = `SHOT-BERSERK-LAB BLOCKED: missing DEV hook(s) ${missing}; cannot fill meter or count props`;
      exitCode = 2;
    } else {
      const before = await propsHook('alive');
      console.log(`props alive before swing: ${before}`);
      const aim = await propsHook('aimAtCluster');
      console.log(`aim at prop cluster: ${JSON.stringify(aim)}`);
      await sleep(300);

      // Fill the meter, then Q starts the plant. Retry fill + Q if a hit cancels it.
      let unarmed = false;
      for (let attempt = 1; attempt <= 3 && !unarmed; attempt++) {
        await hook('fill');
        await sleep(150);
        await pressQ();
        const phase = await pollBerserk((p) => p === 'planting' || p === 'unarmed', 3000);
        if (phase === 'planting') {
          unarmed = (await pollBerserk((p) => p === 'unarmed', 10000)) === 'unarmed';
        } else if (phase === 'unarmed') {
          unarmed = true;
        } else {
          console.log(`attempt ${attempt}: still ${phase}, refill and retry Q`);
        }
      }
      if (!unarmed) throw new Error('berserk phase never reached unarmed after Q');
      await sleep(400);
      await shot('berserk-ready');

      // Alternating heavy swings: capture a frame during each swing.
      for (let i = 0; i < SWINGS; i++) {
        await pressF();
        await sleep(180);
        await shot(`swing-${i + 1}a`);
        await sleep(320);
        await shot(`swing-${i + 1}b`);
        await sleep(700);
      }

      const after = await propsHook('alive');
      const broke = before - after;
      console.log(`props alive after swings: ${after} (broke ${broke} of ${before})`);
      message = broke > 0 ? `SHOT-BERSERK-LAB ok: ${broke} prop(s) broke` : 'SHOT-BERSERK-LAB FAIL: no props broke';
      exitCode = broke > 0 ? 0 : 1;
    }
  } catch (err) {
    message = `SHOT-BERSERK-LAB FAIL: ${err.message ?? err}`;
    exitCode = 1;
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
  if (exceptions.length > 0 && exitCode === 0) {
    message = `SHOT-BERSERK-LAB FAIL: ${exceptions.length} uncaught page exception(s)`;
    exitCode = 1;
  }
  console.log(message);
  process.exitCode = exitCode;
}

main().catch((err) => {
  console.log(`SHOT-BERSERK-LAB FAIL: ${err.message ?? err}`);
  process.exitCode = 1;
});
