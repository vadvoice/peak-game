#!/usr/bin/env node
/**
 * Headless walk of the overworld landing (dev only): the hero walks with real key presses,
 * walks to the Lviv signal, answers it (E), the strip's mission is won, and the signal is
 * recorded before the player returns to the map. Usage: node scripts/check-overworld-walk.mjs
 * Last line: CHECK-OVERWORLD-WALK ok | FAIL.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Cdp, connectPage, freePort, launchChrome, sleep, startVite, waitHttp } from './lib/cdp.mjs';

const GAME_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
/** Hand-authored distress signals on the overworld (apps/game/src/overworld/geo.ts). */
const SIGNAL_COUNT = 11;
const KEY_CODES = {
  KeyW: 87, KeyA: 65, KeyS: 83, KeyD: 68, KeyE: 69, ShiftLeft: 16,
};

/** @type {Cdp} */
let cdp;
const exceptions = [];

async function evalJs(expression, awaitPromise = false) {
  const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise });
  if (r.exceptionDetails) {
    const d = r.exceptionDetails;
    throw new Error(d.exception?.description ?? d.text ?? 'eval failed');
  }
  return r.result.value;
}

async function keyHold(code, ms) {
  const base = { code, key: code.replace('Key', '').toLowerCase(), windowsVirtualKeyCode: KEY_CODES[code] };
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', ...base });
  await sleep(ms);
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
}

/** Bounded wait on a page condition. */
async function waitFor(expression, timeoutMs, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (await evalJs(expression)) return;
    await sleep(250);
  }
  throw new Error(`timed out waiting for ${label}`);
}

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

async function main() {
  const viteHttp = await freePort();
  const chromeDebug = await freePort();
  const vite = startVite(GAME_DIR, viteHttp);
  const { proc: chrome, profile } = launchChrome({ port: chromeDebug, winW: 1280, winH: 800 });
  const base = `http://localhost:${viteHttp}`;
  let message = 'CHECK-OVERWORLD-WALK FAIL: unknown';
  let exitCode = 1;
  try {
    await waitHttp(`${base}/`, 90000, (t) => t.length > 0);
    cdp = await connectPage(chromeDebug);
    cdp.on((m) => {
      if (m.method === 'Runtime.exceptionThrown') {
        const d = m.params.exceptionDetails;
        exceptions.push(d.exception?.description ?? d.text ?? 'exception');
      }
    });
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
    await cdp.send('Page.navigate', { url: `${base}/` });

    await waitFor("!!window.__overworld && document.querySelector('.ow-loading')?.hidden === true", 90000, 'the hero to load');
    const start = await evalJs('window.__overworld.hero()');
    await evalJs('document.querySelector("canvas")?.focus(), 1');

    // Walk: W (forward on the camera), then D (right). Each must move the hero.
    // A frame is saved mid-stride so the footstep ripples can be seen.
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'KeyW', key: 'w', windowsVirtualKeyCode: 87 });
    await sleep(1100);
    const { data: mid } = await cdp.send('Page.captureScreenshot', { format: 'png' });
    mkdirSync('/tmp/night-shots', { recursive: true });
    writeFileSync('/tmp/night-shots/overworld-walk.png', Buffer.from(mid, 'base64'));
    await sleep(400);
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'KeyW', key: 'w', windowsVirtualKeyCode: 87 });
    const afterW = await evalJs('window.__overworld.hero()');
    const movedW = dist(start, afterW);
    if (movedW < 2) throw new Error(`W walk moved only ${movedW.toFixed(2)} units`);
    await keyHold('KeyD', 1000);
    const afterD = await evalJs('window.__overworld.hero()');
    const movedD = dist(afterW, afterD);
    if (movedD < 1.5) throw new Error(`D walk moved only ${movedD.toFixed(2)} units`);
    console.log(`walk ok: W ${movedW.toFixed(2)} u, D ${movedD.toFixed(2)} u`);

    const count = await evalJs("document.querySelector('.ow-count').textContent");
    if (!count.includes(`0 / ${SIGNAL_COUNT}`)) throw new Error(`fresh profile should show 0 / ${SIGNAL_COUNT}, got "${count}"`);

    // Stand next to Lviv and answer the signal.
    const lviv = await evalJs("window.__overworld.signal('lviv')");
    if (!lviv) throw new Error('lviv signal not found');
    await evalJs(`window.__overworld.place(${lviv.x + 1.2}, ${lviv.z})`);
    // Let a frame refresh the nearest signal: the walk above may leave the prompt on another signal (Inhul Ford sits near the start).
    await sleep(300);
    await waitFor("!document.getElementById('interact-world-prompt').hidden", 5000, 'the E tooltip');
    await keyHold('KeyE', 120);
    await waitFor("!document.querySelector('.ow-dialog').hidden", 5000, 'the mission dialog');
    await keyHold('KeyE', 120);
    // Mid-dive frame, so the memory dive can be seen.
    await sleep(900);
    const { data: dive } = await cdp.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync('/tmp/night-shots/overworld-dive.png', Buffer.from(dive, 'base64'));
    await waitFor("location.search.includes('mission=lviv')", 30000, 'navigation to the Lviv mission');
    console.log('answered Lviv: navigated to the strip mission');

    // Strip: win the encounter (dev hook), wait for the write-back and the return to the map.
    await waitFor("typeof window.__missionWin === 'function'", 90000, 'the strip mission hook');
    // The mission loop only runs once the boot loader has finished; win after that, or the return never fires.
    await waitFor("!document.getElementById('boot-loader')", 120000, 'the strip to finish loading');
    await evalJs('window.__missionWin(), 1');
    await waitFor("location.pathname === '/' && document.querySelector('.ow-count')", 40000, 'return to the map');
    const stored = await evalJs("localStorage.getItem('volya.liberated')");
    if (!stored || !JSON.parse(stored).includes('lviv')) throw new Error(`lviv not recorded: ${stored}`);
    await waitFor(`document.querySelector('.ow-count').textContent.includes('1 / ${SIGNAL_COUNT}')`, 5000, 'the answered count');
    console.log(`recorded: ${stored}`);

    message = 'CHECK-OVERWORLD-WALK ok';
    exitCode = 0;
  } catch (err) {
    message = `CHECK-OVERWORLD-WALK FAIL: ${err.message ?? err}`;
  } finally {
    try {
      cdp?.ws.close();
    } catch {
      /* ignore */
    }
    chrome.kill('SIGTERM');
    vite.kill('SIGTERM');
    await sleep(1000);
  }
  console.log(`uncaught exceptions (${exceptions.length}):`);
  for (const e of exceptions) console.log(`  - ${e}`);
  if (exitCode === 0 && exceptions.length > 0) {
    message = `CHECK-OVERWORLD-WALK FAIL: ${exceptions.length} uncaught page exception(s)`;
    exitCode = 1;
  }
  console.log(message);
  process.exitCode = exitCode;
}

main().catch((err) => {
  console.log(`CHECK-OVERWORLD-WALK FAIL: ${err.message ?? err}`);
  process.exitCode = 1;
});
