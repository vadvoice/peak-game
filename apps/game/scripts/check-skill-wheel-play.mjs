#!/usr/bin/env node
/**
 * Headless play check for the skill wheel in the lab (dev only). Drives real CDP key and mouse events:
 * hold Tab, flick to a slice, release, then trace the constellation with the mouse.
 *   1. horn: full trace -> activation 'horn'
 *   2. beacon: no trace -> MISSED, no activation
 *   3. revenge: fill the meter, full trace -> activation 'revenge'
 * Needs window.__labSkillWheel.activations() and window.__labRevenge.ready() (lab DEV hooks).
 * Last line: SKILL-WHEEL-PLAY ok | FAIL. Screenshots: /tmp/skill-wheel-shots/.
 * Usage: node scripts/check-skill-wheel-play.mjs
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { Cdp, connectPage, freePort, launchChrome, sleep, startVite, waitHttp } from './lib/cdp.mjs';

const GAME_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Tuning comes from the shared config through Vite's SSR loader (plain Node cannot resolve it). */
async function loadTuning() {
  const vite = await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom', logLevel: 'error', root: GAME_DIR });
  try {
    const { SKILL_WHEEL_TUNING } = await vite.ssrLoadModule('@peak/game-config');
    return SKILL_WHEEL_TUNING;
  } finally {
    await vite.close();
  }
}
const T = await loadTuning();
const OUT = '/tmp/skill-wheel-shots';
const W = 1280;
const H = 800;
const CX = W / 2;
const CY = H / 2;
const VK_TAB = 9;

const exceptions = [];
let cdp;
let shotIndex = 0;

async function evalJs(expression, awaitPromise = false) {
  const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text ?? 'eval failed');
  return r.result.value;
}

async function shot(label) {
  shotIndex += 1;
  await evalJs('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(1))))', true);
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(OUT, `${String(shotIndex).padStart(2, '0')}-${label}.png`), Buffer.from(data, 'base64'));
}

const keyDown = () => cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'Tab', key: 'Tab', windowsVirtualKeyCode: VK_TAB, nativeVirtualKeyCode: VK_TAB });
const keyUp = () => cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'Tab', key: 'Tab', windowsVirtualKeyCode: VK_TAB, nativeVirtualKeyCode: VK_TAB });

async function moveTo(x, y, steps = 8) {
  const from = await evalJs('(() => { const e = document.getElementById("skill-wheel"); return { x: window.__wheelMouse?.x ?? 0, y: window.__wheelMouse?.y ?? 0 }; })()');
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: Math.round(from.x + (x - from.x) * t), y: Math.round(from.y + (y - from.y) * t) });
    await sleep(18);
  }
}

/** Track the last mouse position we sent, so moves interpolate from it. */
let mouse = { x: CX, y: CY };
async function glide(x, y, steps = 8) {
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const px = Math.round(mouse.x + (x - mouse.x) * t);
    const py = Math.round(mouse.y + (y - mouse.y) * t);
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: px, y: py });
    await sleep(18);
  }
  mouse = { x, y };
}

const field = T.trace.fieldFrac * Math.min(W, H);
const nodePx = (id) => T.skills[id].nodes.map(([nx, ny]) => [CX + nx * field, CY + ny * field]);
const sliceDir = (i) => {
  const a = (i * 2 * Math.PI) / T.order.length;
  return [CX + Math.sin(a) * 110, CY - Math.cos(a) * 110];
};
const activations = () => evalJs('window.__labSkillWheel.activations()');
const wheelDisplay = () => evalJs('document.getElementById("skill-wheel")?.style.display ?? "missing"');

/** Wait (bounded) until the wheel reaches a phase. Frames here are slow, so a release lands a frame later. */
async function waitPhase(want, timeoutMs = 1500) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if ((await evalJs('window.__labSkillWheel.phase()')) === want) return true;
    await sleep(30);
  }
  return false;
}

async function traceSkill(id) {
  const t0 = Date.now();
  for (const [x, y] of nodePx(id)) await glide(x, y, 2);
  const phase = await evalJs('window.__labSkillWheel.phase()');
  console.log(`trace ${id}: ${Date.now() - t0} ms, phase now ${phase}, activations ${JSON.stringify(await activations())}`);
}

async function main() {
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  const viteHttp = await freePort();
  const chromeDebug = await freePort();
  const vite = startVite(GAME_DIR, viteHttp);
  const { proc: chrome, profile } = launchChrome({ port: chromeDebug, winW: W, winH: H });
  const results = [];
  let message = 'SKILL-WHEEL-PLAY FAIL: unknown';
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
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
    await cdp.send('Page.navigate', { url: `http://localhost:${viteHttp}/lab.html` });
    const t0 = Date.now();
    while (Date.now() - t0 < 60000) {
      if (await evalJs('!!window.__labSkillWheel')) break;
      await sleep(500);
    }
    if (!(await evalJs('!!window.__labSkillWheel'))) throw new Error('__labSkillWheel missing (lab boot did not finish)');
    await sleep(2000);
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: CX, y: CY });
    await sleep(100);

    // 1. Horn: hold, flick to the top slice, release, trace.
    await glide(CX, CY, 4);
    await sleep(150);
    await keyDown();
    await sleep(120);
    await glide(...sliceDir(0), 8);
    await sleep(120);
    await shot('horn-selecting');
    const shown = await wheelDisplay();
    await keyUp();
    await waitPhase('trace');
    await shot('horn-trace-start');
    console.log(`phase before trace: ${await evalJs('window.__labSkillWheel.phase()')}`);
    await traceSkill('horn');
    await sleep(200);
    const hornDone = (await activations()).includes('horn');
    results.push(['horn full trace fires', hornDone, `display while selecting: ${shown}`]);

    // 2. Beacon: select the lower-left slice, release, do nothing. Must miss.
    await sleep(400);
    await glide(CX, CY, 4);
    await sleep(150);
    await keyDown();
    await sleep(120);
    await glide(...sliceDir(2), 8);
    await keyUp();
    await sleep(100);
    console.log(`beacon: phase after release ${await evalJs('window.__labSkillWheel.phase()')}`);
    await shot('beacon-untraced');
    await sleep(T.skills.beacon.traceSec * 1000 + 300);
    const beaconFired = (await activations()).includes('beacon');
    results.push(['beacon untraced misses', !beaconFired, `wheel display after timeout: ${await wheelDisplay()}`]);

    // 3. Revenge: fill the meter, hold, select lower-right slice, release, trace the five nodes.
    await evalJs('window.__labRevenge.ready()');
    await sleep(300);
    console.log(`revenge: phase before open ${await evalJs('window.__labSkillWheel.phase()')}`);
    await glide(CX, CY, 4);
    await sleep(150);
    await keyDown();
    await sleep(120);
    await glide(...sliceDir(1), 8);
    await sleep(120);
    console.log(`revenge: phase while held ${await evalJs('window.__labSkillWheel.phase()')}`);
    await keyUp();
    await waitPhase('trace');
    console.log(`revenge: phase after release ${await evalJs('window.__labSkillWheel.phase()')}`);
    await traceSkill('revenge');
    await sleep(300);
    const revengeFired = (await activations()).includes('revenge');
    results.push(['revenge full trace fires', revengeFired, '']);
    await shot('revenge-after');
  } catch (err) {
    results.push(['run', false, err.message ?? String(err)]);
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
      /* browser still flushing */
    }
  }
  for (const [name, ok, note] of results) console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${note ? ` (${note})` : ''}`);
  console.log(`uncaught exceptions: ${exceptions.length}`);
  for (const e of exceptions) console.log(`  - ${e}`);
  const allOk = results.length === 3 && results.every(([, ok]) => ok) && exceptions.length === 0;
  message = allOk ? 'SKILL-WHEEL-PLAY ok' : 'SKILL-WHEEL-PLAY FAIL';
  exitCode = allOk ? 0 : 1;
  console.log(`screenshots: ${OUT}`);
  console.log(message);
  process.exitCode = exitCode;
}

main().catch((err) => {
  console.log(`SKILL-WHEEL-PLAY FAIL: ${err.message ?? err}`);
  process.exitCode = 1;
});
