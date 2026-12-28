#!/usr/bin/env node
/**
 * Headless play check for the skill wheel and ritual dance in the lab (dev only), with real CDP events.
 *   1. each skill: ring, release, dance its steps -> exactly that activation
 *   2. a wrong step ends the dance and fires nothing; the hero does not walk while dancing, and walks again after the miss
 *   3. reopening the ring and releasing on the hub leaves the dance
 * Last line: SKILL-WHEEL-PLAY ok | FAIL. Screenshots: /tmp/skill-wheel-shots/.
 * Usage: node scripts/check-skill-wheel-play.mjs
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { connectPage, freePort, killChrome, killVite, launchChrome, sleep, startVite, waitHttp } from './lib/cdp.mjs';
import { loadWheelTuning, makeWheelCaster } from './lib/wheel.mjs';

const GAME_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = '/tmp/skill-wheel-shots';
const W = 1280;
const H = 800;
const KEYS = { KeyW: ['w', 87], KeyS: ['s', 83], KeyA: ['a', 65], KeyD: ['d', 68], Tab: ['Tab', 9] };
const T = await loadWheelTuning(GAME_DIR);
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
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(OUT, `${String(shotIndex).padStart(2, '0')}-${label}.png`), Buffer.from(data, 'base64'));
}
const key = (type, code) =>
  cdp.send('Input.dispatchKeyEvent', { type, code, key: KEYS[code][0], windowsVirtualKeyCode: KEYS[code][1], nativeVirtualKeyCode: KEYS[code][1] });
async function tap(code, holdMs = 90) {
  await key('keyDown', code);
  await sleep(holdMs);
  await key('keyUp', code);
  await sleep(90);
}
const STEP_CODE = { F: 'KeyW', B: 'KeyS', L: 'KeyA', R: 'KeyD' };
const state = () => evalJs('window.__labSkillWheel.state()');
const phase = () => evalJs('window.__labSkillWheel.phase()');
const activations = () => evalJs('window.__labSkillWheel.activations()');
const heroPos = () => evalJs('(() => { const p = window.__labHero.pos(); return { x: p.x, z: p.z }; })()');

/** Open the ring and flick to a skill's slice; release starts the dance. */
async function pick(id, label) {
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: W / 2, y: H / 2 });
  await sleep(120);
  await key('keyDown', 'Tab');
  await sleep(250);
  const a = id === null ? null : (T.order.indexOf(id) * 2 * Math.PI) / T.order.length;
  const x = a === null ? W / 2 : W / 2 + Math.sin(a) * 110;
  const y = a === null ? H / 2 : H / 2 - Math.cos(a) * 110;
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: Math.round(x), y: Math.round(y) });
  await sleep(250);
  if (label) await shot(label);
  await key('keyUp', 'Tab');
  await sleep(300);
}

async function main() {
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  const viteHttp = await freePort();
  const chromeDebug = await freePort();
  const vite = startVite(GAME_DIR, viteHttp);
  const { proc: chrome, profile } = launchChrome({ port: chromeDebug, winW: W, winH: H });
  const results = [];
  try {
    await waitHttp(`http://localhost:${viteHttp}/lab.html`, 90000, (t) => t.length > 0);
    cdp = await connectPage(chromeDebug);
    cdp.on((m) => {
      if (m.method === 'Runtime.exceptionThrown') {
        exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
      }
    });
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
    await cdp.send('Page.navigate', { url: `http://localhost:${viteHttp}/lab.html` });
    const t0 = Date.now();
    while (Date.now() - t0 < 60000 && !(await evalJs('!!window.__labSkillWheel && !!window.__labHero'))) await sleep(500);
    await sleep(2000);
    const cast = makeWheelCaster({ cdp, evalJs, T, width: W, height: H });

    for (const id of T.order) {
      const before = (await activations()).length;
      await cast(id);
      // The skill fires after the lock-in (visual.fireCollapseSec) and the dance is already idle when cast() returns.
      await sleep(T.visual.fireCollapseSec * 1000 + 200);
      const fired = (await activations()).slice(before);
      results.push([`${id} dance fires`, fired.length === 1 && fired[0] === id, JSON.stringify(fired)]);
      await sleep(1500);
    }

    // Wrong step mid-dance, screenshots along the way.
    // Lab hostiles shove the hero: step out of the fight first (clearPack), then compare against the same stretch with no keys down.
    const clearPack = () => evalJs('(() => { const p = window.__labHero.pos(); window.__labPack.place(p.x - 30, p.z + 30); })()');
    const before = (await activations()).length;
    await pick('revenge', 'ring');
    await shot('dance-start');
    await clearPack();
    await sleep(2000);
    const i0 = await heroPos();
    await sleep(1400);
    const p0 = await heroPos();
    const drift = Math.hypot(p0.x - i0.x, p0.z - i0.z);
    const steps = T.skills.revenge.steps;
    for (const s of steps.slice(0, 4)) await tap(STEP_CODE[s], 250);
    await sleep(400);
    await shot('dance-mid');
    const mid = await state();
    const p1 = await heroPos();
    await tap(steps[4] === 'F' ? 'KeyS' : 'KeyW');
    await shot('dance-miss');
    const missed = await state();
    const missPhase = await phase();
    results.push([
      'wrong step ends the dance',
      mid.done === 4 && missed.id === null && missPhase === 'idle' && (await activations()).length === before,
      `done ${mid.done}, id ${missed.id}, phase ${missPhase}`,
    ]);
    const walked = Math.hypot(p1.x - p0.x, p1.z - p0.z);
    results.push(['hero does not walk while dancing', walked < drift + 0.5, `${walked.toFixed(3)} m, idle ${drift.toFixed(3)} m`]);

    // After the miss the hero has control again: hold D and expect real displacement.
    await clearPack();
    await sleep(400);
    const w0 = await heroPos();
    await key('keyDown', 'KeyD');
    await sleep(700);
    await key('keyUp', 'KeyD');
    await sleep(200);
    const w1 = await heroPos();
    const moved = Math.hypot(w1.x - w0.x, w1.z - w0.z);
    results.push(['hero walks again after the miss', moved > 0.3, `${moved.toFixed(3)} m in 700 ms`]);

    await pick(null);
    results.push(['hub release leaves the dance', (await state()).id === null, '']);
  } catch (err) {
    results.push(['run', false, err.message ?? String(err)]);
  } finally {
    cdp?.ws.close();
    killChrome(chrome);
    killVite(vite);
    vite.kill('SIGKILL');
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
  const ok = results.length === T.order.length + 4 && results.every(([, r]) => r) && exceptions.length === 0;
  console.log(`screenshots: ${OUT}`);
  console.log(ok ? 'SKILL-WHEEL-PLAY ok' : 'SKILL-WHEEL-PLAY FAIL');
  process.exitCode = ok ? 0 : 1;
}

main();
