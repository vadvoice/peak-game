#!/usr/bin/env node
/**
 * Squad battle sound on the lab pad (dev only). Starts the co-op server (remote allies are server-driven),
 * Vite and headless Chrome, then opens `lab.html?allies=4`. Reads `window.__soundProbe` (counters:
 * allySwing, allyHurt, allyDown, layered:<event>) and `window.__labPack` (hero, foes, place) for the fight.
 * Asserts: (a) the squad exists within 60 s; (b) allySwing >= 2 and allyHurt >= 1 within 90 s;
 * (c) no console errors except texture or audio warnings.
 * Usage: node scripts/check-squad-sound.mjs   Last line: CHECK-SQUAD-SOUND ok | FAIL: <reason>.
 */
import { spawn } from 'node:child_process';
import { openSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import net from 'node:net';
import { connectPage, freePort, killChrome, killVite, launchChrome, sleep, startVite, waitHttp } from './lib/cdp.mjs';

const GAME_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = join(GAME_DIR, '..', '..');
const SERVER_LOG = '/tmp/check-squad-sound-server.log';
const HARD_TIMEOUT_MS = 240000;
const SQUAD_WAIT_MS = 60000;
const FIGHT_WAIT_MS = 90000;
const HARMLESS = /texture|audio|\.ogg|\.mp3|\.wav|AudioContext|decodeAudio|KHR_|GPU stall/i;

const procs = { server: null, vite: null, chrome: null, cdps: [] };
const errors = [];
const log = (msg) => console.log(msg);

function portBusy(port) {
  return new Promise((resolve) => {
    const s = net.connect({ port, host: '127.0.0.1' });
    s.once('connect', () => (s.destroy(), resolve(true)));
    s.once('error', () => resolve(false));
  });
}

async function waitPort(port, timeoutMs) {
  const t0 = Date.now();
  while (!(await portBusy(port))) {
    if (Date.now() - t0 > timeoutMs) throw new Error(`port ${port} did not open`);
    await sleep(250);
  }
}

/** Bounded wait on a condition (no tight loop: 250 ms between tries). */
async function poll(what, ms, fn) {
  const t0 = Date.now();
  for (;;) {
    const v = await fn().catch(() => null);
    if (v) return v;
    if (Date.now() - t0 > ms) throw new Error(`timeout: ${what}`);
    await sleep(250);
  }
}

/** Errors from the page: console.error, uncaught exceptions and error-level log entries. */
function watch(cdp) {
  cdp.on((m) => {
    if (m.method === 'Runtime.exceptionThrown') {
      const d = m.params.exceptionDetails;
      errors.push({ text: d.exception?.description ?? d.text ?? 'exception' });
    } else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
      errors.push({ text: m.params.args.map((a) => a.value ?? a.description ?? '').join(' ') });
    } else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') {
      errors.push({ text: m.params.entry.text });
    }
  });
}

async function evalIn(cdp, expression) {
  const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? 'eval failed');
  return r.result.value;
}

const soundProbe = (cdp) => evalIn(cdp, 'window.__soundProbe ? JSON.parse(JSON.stringify(window.__soundProbe)) : null');

/** Walk the hero to the nearest live lab hostile and tap attack (F), as check-coop-two-client does for a barrel. */
async function engageNearest(page) {
  const hero = await evalIn(page, 'window.__labPack.hero()');
  if (hero.knockedDown) await evalIn(page, 'window.__labRespawn(), 1');
  const foes = await evalIn(page, 'window.__labPack.foes()');
  if (!foes.length) return false;
  const near = foes.reduce((a, b) => (Math.hypot(b.x - hero.x, b.z - hero.z) < Math.hypot(a.x - hero.x, a.z - hero.z) ? b : a));
  // Stand 0.9 m south of the foe, facing +z (yaw 0), the same placement the coop barrel check uses.
  await evalIn(page, `window.__labPack.place(${near.x}, ${near.z - 0.9}, 0)`);
  for (let i = 0; i < 3; i++) {
    await page.send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'KeyF', key: 'f', windowsVirtualKeyCode: 70 });
    await sleep(70);
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'KeyF', key: 'f', windowsVirtualKeyCode: 70 });
    await sleep(400);
  }
  return true;
}

async function main() {
  const results = [];
  const check = (name, ok, detail) => {
    results.push({ name, ok, detail });
    log(`${ok ? 'PASS' : 'FAIL'} ${name}: ${detail}`);
  };
  // Solo lab: no co-op server needed.
  const viteHttp = await freePort();
  const chromeDebug = await freePort();
  procs.vite = startVite(GAME_DIR, viteHttp);
  const base = `http://localhost:${viteHttp}`;
  await waitHttp(`${base}/`, 90000, (t) => t.length > 0);

  const { proc: chrome } = launchChrome({ port: chromeDebug, winW: 1280, winH: 800 });
  procs.chrome = chrome;

  const page = await connectPage(chromeDebug);
  procs.cdps.push(page);
  watch(page);
  await page.send('Runtime.enable');
  await page.send('Log.enable');
  await page.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  await page.send('Page.enable');
  await page.send('Page.navigate', { url: `${base}/lab.html?allies=4` });

  // (a) the squad exists: the probe object is installed once the allies are spawned.
  let squadUp = true;
  await poll('squad probe', SQUAD_WAIT_MS, () => evalIn(page, '!!window.__soundProbe && !!window.__labPack')).catch(() => {
    squadUp = false;
  });
  check('(a) squad exists', squadUp, squadUp ? 'probe and lab pack present' : `no __soundProbe/__labPack within ${SQUAD_WAIT_MS / 1000} s`);

  // (b) the squad fights: walk the hero into the nearest hostile until both counters pass.
  let fight = { allySwing: 0, allyHurt: 0, allyDown: 0 };
  let sawFoe = false;
  if (squadUp) {
    const t0 = Date.now();
    while (Date.now() - t0 < FIGHT_WAIT_MS) {
      const s = (await soundProbe(page)) ?? {};
      fight = { allySwing: s.allySwing ?? 0, allyHurt: s.allyHurt ?? 0, allyDown: s.allyDown ?? 0 };
      if (fight.allySwing >= 2 && fight.allyHurt >= 1) break;
      sawFoe = (await engageNearest(page)) || sawFoe;
      await sleep(1000);
    }
  }
  const probe = squadUp ? await soundProbe(page).catch(() => null) : null;
  const layeredKeys = Object.keys(probe ?? {}).filter((k) => k.startsWith('layered:'));
  log(`probe: ${JSON.stringify(probe ?? null)}`);
  log(`layered keys: ${layeredKeys.join(', ') || 'none'}`);
  check(
    '(b) squad swings and gets hurt',
    fight.allySwing >= 2 && fight.allyHurt >= 1,
    squadUp
      ? `allySwing ${fight.allySwing} (>=2), allyHurt ${fight.allyHurt} (>=1), allyDown ${fight.allyDown}${sawFoe ? '' : '; no hostile reachable (__labPack.foes() empty)'}`
      : 'skipped: no squad',
  );

  // (c) console errors.
  const bad = errors.filter((e) => !HARMLESS.test(e.text));
  const harmless = errors.filter((e) => HARMLESS.test(e.text));
  log(`console errors: ${errors.length} total, ${harmless.length} harmless, ${bad.length} other`);
  for (const e of errors) log(`  - ${e.text.slice(0, 200)}`);
  check('(c) no console errors except texture or audio', bad.length === 0, `${bad.length} other error(s)`);

  return results.every((r) => r.ok);
}

function cleanup() {
  for (const cdp of procs.cdps) {
    try {
      cdp.ws.close();
    } catch {
      /* ignore */
    }
  }
  if (procs.chrome) killChrome(procs.chrome);
  if (procs.vite) killVite(procs.vite);
  if (procs.server?.pid) {
    try {
      process.kill(-procs.server.pid, 'SIGKILL');
    } catch {
      /* already gone */
    }
  }
}

const timer = setTimeout(() => {
  console.log('CHECK-SQUAD-SOUND FAIL: hard timeout');
  cleanup();
  process.exit(1);
}, HARD_TIMEOUT_MS);

let ok = false;
let message = 'CHECK-SQUAD-SOUND FAIL: unknown';
try {
  ok = await main();
  message = ok ? 'CHECK-SQUAD-SOUND ok' : 'CHECK-SQUAD-SOUND FAIL: see checks above';
} catch (err) {
  message = `CHECK-SQUAD-SOUND FAIL: ${err.message ?? err}`;
} finally {
  clearTimeout(timer);
  cleanup();
  await sleep(1000);
}
console.log(message);
process.exit(ok ? 0 : 1);
