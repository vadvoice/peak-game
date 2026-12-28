#!/usr/bin/env node
/**
 * Headless runtime check that every revenge sound cue fires in the lab (dev only).
 *
 * Patches AudioContext's oscillator and buffer-source factories before the page loads, then drives the
 * hero with real CDP key presses through the lab's DEV hook (`window.__labRevenge`). Between steps it
 * reads the counters and reports which actions created audio nodes. It does not judge how the sound
 * sounds: headless Chromium produces no audible output, so this proves the cues run, not that they
 * are good. Counts can also rise from other sounds (hero footsteps, hits), so each step's delta is
 * a lower bound for its own cue, not an exact attribution.
 *
 * Steps: chime (meter full), summon (Q), emerge (blood lands), slam (plant ends), swing (F, x2),
 * recall (Q while unarmed). Expects every step to add audio nodes and no uncaught exceptions.
 *
 * Last line: CHECK-SPIRIT-SOUND ok | FAIL | BLOCKED.
 * Usage: node scripts/check-spirit-sound.mjs
 */
import { rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Cdp, connectPage, freePort, launchChrome, sleep, startVite, waitHttp } from './lib/cdp.mjs';
import { loadWheelTuning, makeWheelCaster } from './lib/wheel.mjs';

const GAME_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const WIN_W = 1280;
const WIN_H = 800;
const VK_Q = 81;
const VK_F = 70;

/** Runs before any page script: counts audio nodes created through the Web Audio prototype. */
const PATCH = `
(() => {
  window.__audioNodes = { osc: 0, src: 0 };
  const P = window.AudioContext && window.AudioContext.prototype;
  if (!P) return;
  const wrap = (name, key) => {
    const orig = P[name];
    P[name] = function (...args) {
      window.__audioNodes[key] += 1;
      return orig.apply(this, args);
    };
  };
  wrap('createOscillator', 'osc');
  wrap('createBufferSource', 'src');
})();
`;

const exceptions = [];
/** @type {Cdp} */
let cdp;

async function evalJs(expression, awaitPromise = false) {
  const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text ?? 'eval failed');
  return r.result.value;
}

const hook = (name) => evalJs(`window.__labRevenge.${name}()`);
const nodes = () => evalJs('({ ...window.__audioNodes })');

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
const pressF = () => pressKey('KeyF', 'f', VK_F);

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

/** Audio-node delta across an action, plus the sleep it needs to play out. */
/** Runs the action, then polls until audio nodes appear or waitMs passes. A fixed sleep flaked when a slow frame applied the cue late. */
async function step(label, action, waitMs) {
  const before = await nodes();
  await action();
  const t0 = Date.now();
  let after = await nodes();
  while (Date.now() - t0 < waitMs && after.osc + after.src === before.osc + before.src) {
    await sleep(50);
    after = await nodes();
  }
  const delta = (after.osc - before.osc) + (after.src - before.src);
  console.log(`step ${label}: +${delta} audio nodes (osc +${after.osc - before.osc}, src +${after.src - before.src})`);
  return { label, delta };
}

async function main() {
  const viteHttp = await freePort();
  const chromeDebug = await freePort();
  const vite = startVite(GAME_DIR, viteHttp);
  const { proc: chrome, profile } = launchChrome({ port: chromeDebug, winW: WIN_W, winH: WIN_H });

  /** @type {string | null} */
  let message = null;
  let exitCode = 1;
  const results = [];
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
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: PATCH });
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: WIN_W, height: WIN_H, deviceScaleFactor: 1, mobile: false });
    await cdp.send('Page.navigate', { url: `http://localhost:${viteHttp}/lab.html` });

    const t0 = Date.now();
    while (Date.now() - t0 < 60000) {
      if (await evalJs('!!window.__labRevenge && !!window.__labCannon')) break;
      await sleep(500);
    }
    if (!(await evalJs('!!window.__labRevenge'))) {
      throw new Error('window.__labRevenge missing (lab boot did not finish)');
    }
    await sleep(2500);

    // Summon + emerge: Q starts the ritual; the blood lands ~0.2 s in. Measure from before Q until
    // the summon has run long enough for the landing, so both cues sit inside one window.
    const summonStart = await nodes();
    await pressQ();
    const seen = await pollPhase((p) => p === 'summoning', 5000);
    if (seen !== 'summoning') throw new Error(`Q did not start summon (phase ${seen})`);
    await sleep(800);
    const summonEnd = await nodes();
    const summonDelta = (summonEnd.osc - summonStart.osc) + (summonEnd.src - summonStart.src);
    console.log(`step summon + emerge (Q, blood lands): +${summonDelta} audio nodes`);
    results.push({ label: 'summon + emerge (Q to blood landing)', delta: summonDelta });
    const reached = await pollPhase((p) => p === 'planting' || p === 'unarmed', 15000);
    if (reached !== 'planting' && reached !== 'unarmed') {
      throw new Error(`revenge did not reach planting after summon (phase ${reached})`);
    }

    // Slam: planting ends, the saber comes down. The burst cue fires on the unarmed edge.
    const slamAt = await nodes();
    await pollPhase((p) => p === 'unarmed', 10000);
    await sleep(200);
    const slamNow = await nodes();
    const slamDelta = (slamNow.osc - slamAt.osc) + (slamNow.src - slamAt.src);
    console.log(`step slam (plant ends): +${slamDelta} audio nodes`);
    results.push({ label: 'slam (plant ends)', delta: slamDelta });

    // Swings: F rolls a spirit swing while revenge is on. Two presses; each lands on a strike.
    // A swing runs ~1.2 s, so wait for it to finish. A press during a live swing is ignored, so retry once.
    for (let i = 1; i <= 2; i++) {
      let r = null;
      for (let attempt = 1; attempt <= 2 && (!r || r.delta <= 0); attempt++) {
        r = await step(`swing ${i} (F, press ${attempt})`, pressF, 1600);
      }
      results.push({ label: `swing ${i} (F)`, delta: r.delta });
    }

    // Footsteps: hold W while revenge is on so the spirit's gait lands feet (onFootfall).
    const walkBefore = await nodes();
    const down = { code: 'KeyW', key: 'w', windowsVirtualKeyCode: 87, nativeVirtualKeyCode: 87 };
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', ...down });
    await sleep(1500);
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...down });
    await sleep(300);
    const walkAfter = await nodes();
    const walkDelta = (walkAfter.osc - walkBefore.osc) + (walkAfter.src - walkBefore.src);
    console.log(`step footsteps (hold W 1.5 s): +${walkDelta} audio nodes`);
    results.push({ label: 'footsteps (W)', delta: walkDelta });

    // Recall: Q while unarmed returns the hero. The recall tone fires on entering returning.
    results.push(await step('recall (wheel)', pressQ, 400));
    await pollPhase((p) => p === 'armed', 8000);

    // Cooldown clears: the ready chime fires on that edge (it is armed with a cooldown running now).
    results.push(await step('chime (cooldown clear)', () => hook('ready'), 300));
  } catch (err) {
    console.log(err.stack ?? err);
    message = `CHECK-SPIRIT-SOUND FAIL: ${err.message ?? err}`;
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

  const silent = results.filter((r) => r.delta <= 0).map((r) => r.label);
  console.log(`uncaught exceptions (${exceptions.length}):`);
  for (const e of exceptions) console.log(`  - ${e}`);
  if (!message) {
    if (silent.length > 0) message = `CHECK-SPIRIT-SOUND FAIL: no audio nodes for: ${silent.join(', ')}`;
    else if (exceptions.length > 0) message = `CHECK-SPIRIT-SOUND FAIL: ${exceptions.length} uncaught page exception(s)`;
    else message = `CHECK-SPIRIT-SOUND ok: all ${results.length} steps created audio nodes`;
  }
  exitCode = message.includes(' ok:') ? 0 : 1;
  console.log(message);
  process.exitCode = exitCode;
}

main().catch((err) => {
  console.log(`CHECK-SPIRIT-SOUND FAIL: ${err.message ?? err}`);
  process.exitCode = 1;
});
