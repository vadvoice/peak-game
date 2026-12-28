#!/usr/bin/env node
/**
 * Headless check: the skill wheel still opens while the DEV gear panel is open (Tab is not swallowed).
 * Opens the gear dialog, holds Tab with real CDP key events, expects phase 'select', releases over the hub.
 * Last line: SKILL-WHEEL-GEAR ok | FAIL. Dev only. Usage: node scripts/check-skill-wheel-gear.mjs
 */
import { Cdp, connectPage, freePort, launchChrome, sleep, startVite, waitHttp } from './lib/cdp.mjs';
import { dirname, join } from 'node:path';
import { rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const GAME_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const W = 1280;
const H = 800;
let cdp;

async function evalJs(expression, awaitPromise = false) {
  const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text ?? 'eval failed');
  return r.result.value;
}
const tabDown = () => cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'Tab', key: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9 });
const tabUp = () => cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'Tab', key: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9 });

async function waitPhase(want, timeoutMs = 1500) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if ((await evalJs('window.__labSkillWheel.phase()')) === want) return true;
    await sleep(30);
  }
  return false;
}

async function main() {
  const viteHttp = await freePort();
  const chromeDebug = await freePort();
  const vite = startVite(GAME_DIR, viteHttp);
  const { proc: chrome, profile } = launchChrome({ port: chromeDebug, winW: W, winH: H });
  let ok = false;
  let note = '';
  try {
    await waitHttp(`http://localhost:${viteHttp}/lab.html`, 90000, (t) => t.length > 0);
    cdp = await connectPage(chromeDebug);
    const exceptions = [];
    cdp.on((m) => {
      if (m.method === 'Runtime.exceptionThrown') exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    });
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
    await cdp.send('Page.navigate', { url: `http://localhost:${viteHttp}/lab.html` });
    const t0 = Date.now();
    while (Date.now() - t0 < 60000 && !(await evalJs('!!window.__labSkillWheel'))) await sleep(500);
    const tg = Date.now();
    while (Date.now() - tg < 15000 && !(await evalJs('!!document.querySelector(".devtools-gear")'))) await sleep(200);
    await sleep(300);

    // Shaders compile on the first frames: wait (bounded) until the loop runs steadily before pressing keys.
    const measure = 'new Promise((r) => { let n = 0; const t = performance.now(); const f = () => { n++; if (performance.now() - t < 500) requestAnimationFrame(f); else r(n); }; requestAnimationFrame(f); })';
    const tw = Date.now();
    let steady = 0;
    while (Date.now() - tw < 30000 && steady < 8) steady = await evalJs(measure, true);
    console.log(`loop steady: ${steady} frames per 500ms`);
    // Lab hostiles can knock the hero down during the warm-up, and a downed hero gets no wheel: step clear first.
    await evalJs('window.__labRespawn(); (() => { const p = window.__labHero.pos(); window.__labPack.place(p.x - 30, p.z + 30); })()');
    await sleep(1500);
    await evalJs('document.querySelector(".devtools-gear").click()');
    const dialogOpen = await evalJs('document.getElementById("devtools-dialog").open');
    if (!dialogOpen) throw new Error('gear dialog did not open');

    await evalJs('window.__tabSeen = 0; window.addEventListener("keydown", (e) => { if (e.code === "Tab") window.__tabSeen++; }, true); true');
    await tabDown();
    const opened = await waitPhase('select', 3000);
    const diag = await evalJs('JSON.stringify({ tabSeen: window.__tabSeen, focus: document.hasFocus(), active: document.activeElement?.tagName, phase: window.__labSkillWheel.phase() })');
    if (process.env.DEBUG_GEAR) console.log(`diag ${diag}`);
    if (exceptions.length) console.log(`exceptions: ${exceptions.slice(0, 3).join(' | ')}`);
    await tabUp();
    // Release commits a slice (or cancels over the hub): either way the wheel leaves select mode.
    const left = await waitPhase('dance') || await waitPhase('idle');
    ok = dialogOpen && opened && left;
    note = `dialog open ${dialogOpen}, wheel opened ${opened}, left select on release ${left}`;
  } catch (err) {
    note = err.message ?? String(err);
  } finally {
    chrome.kill('SIGTERM');
    vite.kill('SIGTERM');
    await sleep(1000);
    chrome.kill('SIGKILL');
    vite.kill('SIGKILL');
    try {
      rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
    } catch {
      /* browser still flushing */
    }
  }
  console.log(note);
  console.log(ok ? 'SKILL-WHEEL-GEAR ok' : 'SKILL-WHEEL-GEAR FAIL');
  process.exitCode = ok ? 0 : 1;
}

main();
