#!/usr/bin/env node
/**
 * Scripted browser playthrough of /lab.html for the cannon (visual gate).
 *
 * Starts Vite on a free port, launches the cached Playwright Chromium headless shell, drives the
 * game over the Chrome DevTools Protocol with real key events, and saves a PNG per state to
 * /tmp/cannon-shots. Reads the interact prompt text per state and collects console errors.
 *
 * Walking is adaptive: holds WASD until the prompt text reports the state we need (the prompt text
 * is only set by the game when the hero is in range). Exits 1 on any uncaught page exception.
 *
 * Usage: node scripts/play-cannon.mjs
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const GAME_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = '/tmp/cannon-shots';
const CACHE = join(homedir(), 'Library/Caches/ms-playwright');
const WIN_W = 1280;
const WIN_H = 800;

const VK = { KeyW: 87, KeyA: 65, KeyS: 83, KeyD: 68, KeyE: 69, Space: 32 };
const KEY = { KeyW: 'w', KeyA: 'a', KeyS: 's', KeyD: 'd', KeyE: 'e', Space: ' ' };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const TXT = {
  grip: 'W push · S pull · A/D turn · E let go',
  aim: 'W/S aim · A/D turn · E fire',
  load: 'hold E load',
  putBack: 'E put ball back',
  pick: 'E pick up',
  gripHint: 'E grip',
  aimHint: 'E aim',
};

const rows = [];
const shotsTaken = [];
const exceptions = [];
const consoleErrors = [];
let shotIndex = 0;
let cdp;

function freePort() {
  return new Promise((res, rej) => {
    const s = createServer();
    s.unref();
    s.on('error', rej);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => res(port));
    });
  });
}

async function waitHttp(url, timeoutMs, check = () => true) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try {
      const r = await fetch(url);
      if (r.ok && check(await r.text())) return;
    } catch {
      /* not up yet */
    }
    await sleep(300);
  }
  throw new Error(`timeout waiting for ${url}`);
}

class Cdp {
  constructor(url) {
    this.id = 0;
    this.pending = new Map();
    this.listeners = [];
    this.ws = new WebSocket(url);
    this.ready = new Promise((res, rej) => {
      this.ws.onopen = res;
      this.ws.onerror = () => rej(new Error('CDP websocket error'));
    });
    this.ws.onmessage = (ev) => {
      const m = JSON.parse(typeof ev.data === 'string' ? ev.data : String(ev.data));
      if (m.id && this.pending.has(m.id)) {
        const { res, rej } = this.pending.get(m.id);
        this.pending.delete(m.id);
        if (m.error) rej(new Error(`${m.error.message}`));
        else res(m.result);
      } else if (m.method) {
        for (const l of this.listeners) l(m);
      }
    };
  }

  send(method, params = {}) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((res, rej) => this.pending.set(id, { res, rej }));
  }

  on(fn) {
    this.listeners.push(fn);
  }
}

async function evalJs(expression, awaitPromise = false) {
  const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text ?? 'eval failed');
  return r.result.value;
}

async function settle() {
  await evalJs(
    'new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(1))))',
    true,
  );
}

async function keyDown(code) {
  await cdp.send('Input.dispatchKeyEvent', {
    type: 'keyDown',
    code,
    key: KEY[code],
    windowsVirtualKeyCode: VK[code],
    nativeVirtualKeyCode: VK[code],
  });
}

async function keyUp(code) {
  await cdp.send('Input.dispatchKeyEvent', {
    type: 'keyUp',
    code,
    key: KEY[code],
    windowsVirtualKeyCode: VK[code],
    nativeVirtualKeyCode: VK[code],
  });
}

async function tap(code, holdMs = 90) {
  await keyDown(code);
  await sleep(holdMs);
  await keyUp(code);
}

/** Prompt state: chip text (set by the game even when off-screen) and its on-screen position. */
async function readPrompt() {
  return evalJs(`(() => {
    const r = document.getElementById('interact-world-prompt');
    if (!r) return null;
    return {
      text: r.querySelector('.interact-world-prompt-key')?.textContent ?? '',
      hidden: r.hidden,
      left: parseFloat(r.style.left) || 0,
      top: parseFloat(r.style.top) || 0,
    };
  })()`);
}

async function readTip() {
  const p = await readPrompt();
  return p ? p.text : '';
}

async function readActionBar() {
  return evalJs(`(() => {
    const bar = document.getElementById('action-bar');
    if (!bar) return null;
    const slot = [...bar.querySelectorAll('.action-slot')].find((s) => s.querySelector('.action-slot-key')?.textContent === 'E');
    return slot ? slot.textContent.replace(/\\s+/g, ' ').trim() : '(no E slot)';
  })()`);
}

async function shot(label) {
  shotIndex += 1;
  const name = `${String(shotIndex).padStart(2, '0')}-${label}.png`;
  await settle();
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
  const path = join(OUT, name);
  writeFileSync(path, Buffer.from(data, 'base64'));
  shotsTaken.push(path);
  return path;
}

/**
 * Record one step. `expected` is a list of acceptable prompt texts ('(hidden)' = empty text).
 * Status is 'needs-eye' when the text matched (screenshot still needs a visual check), else MISMATCH.
 */
async function step(name, expected, label, extra = '') {
  const actual = (await readTip()) || '(empty)';
  const ok = expected.includes(actual) || (expected.includes('(empty)') && actual === '(empty)');
  const path = label ? await shot(label) : '-';
  rows.push({
    step: name,
    expected: expected.join(' or '),
    actual,
    shot: path,
    status: ok ? 'needs-eye' : 'MISMATCH',
    extra,
  });
  return actual;
}

/** Hold the given keys until the prompt text satisfies pred, or until maxMs. */
async function walkUntil(codes, pred, maxMs) {
  for (const c of codes) await keyDown(c);
  const t0 = Date.now();
  let ok = false;
  while (Date.now() - t0 < maxMs) {
    await sleep(100);
    if (pred(await readTip())) {
      ok = true;
      break;
    }
  }
  for (const c of codes) await keyUp(c);
  await settle();
  return ok;
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const viteHttp = await freePort();
  const chromeDebug = await freePort();

  const vite = spawn(join(GAME_DIR, 'node_modules/.bin/vite'), ['--port', String(viteHttp), '--strictPort'], {
    cwd: GAME_DIR,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  vite.stdout.on('data', () => {});
  vite.stderr.on('data', () => {});

  const shellDir = readdirSync(join(CACHE, 'chromium_headless_shell-1247')).find((d) =>
    d.startsWith('chrome-headless-shell-mac'),
  );
  const chromeBin = join(CACHE, 'chromium_headless_shell-1247', shellDir, 'chrome-headless-shell');
  if (!existsSync(chromeBin)) throw new Error(`missing browser at ${chromeBin}`);

  const profile = mkdtempSync(join(tmpdir(), 'cannon-profile-'));
  const chrome = spawn(
    chromeBin,
    [
      '--headless',
      '--no-sandbox',
      `--remote-debugging-port=${chromeDebug}`,
      `--user-data-dir=${profile}`,
      `--window-size=${WIN_W},${WIN_H}`,
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--no-first-run',
      '--mute-audio',
      'about:blank',
    ],
    { stdio: 'ignore' },
  );

  let exitCode = 0;
  try {
    await waitHttp(`http://localhost:${viteHttp}/lab.html`, 90000, (t) => t.length > 0);
    await waitHttp(`http://127.0.0.1:${chromeDebug}/json/version`, 30000);
    const targets = await (await fetch(`http://127.0.0.1:${chromeDebug}/json/list`)).json();
    const page = targets.find((t) => t.type === 'page');
    if (!page) throw new Error('no page target');

    cdp = new Cdp(page.webSocketDebuggerUrl);
    await cdp.ready;
    cdp.on((m) => {
      if (m.method === 'Runtime.exceptionThrown') {
        const d = m.params.exceptionDetails;
        exceptions.push(d.exception?.description ?? d.text ?? 'exception');
      }
      if (m.method === 'Runtime.consoleAPICalled' && ['error', 'assert'].includes(m.params.type)) {
        consoleErrors.push(m.params.args.map((a) => a.value ?? a.description ?? '').join(' '));
      }
      if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') {
        consoleErrors.push(`[log] ${m.params.entry.text}`);
      }
    });
    await cdp.send('Runtime.enable');
    await cdp.send('Log.enable');
    await cdp.send('Page.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: WIN_W,
      height: WIN_H,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await cdp.send('Page.navigate', { url: `http://localhost:${viteHttp}/lab.html` });

    // Wait for the game to boot (the interact prompt chip is created during boot).
    const t0 = Date.now();
    while (Date.now() - t0 < 60000) {
      await sleep(500);
      if (await evalJs("!!document.getElementById('interact-world-prompt')")) break;
    }
    await sleep(2500);

    // 1. start
    await step('1 start (spawned near pile)', [TXT.pick, '(empty)'], 'start');

    // 2. pickup
    await tap('KeyE');
    await sleep(500);
    await step('2a pickup anim (mid-bend)', [TXT.putBack, TXT.pick, '(empty)'], 'pickup-anim');
    await sleep(1500);
    await step('2b carry (ball in hands)', [TXT.putBack, TXT.load, '(empty)'], 'carry');
    await keyDown('KeyW');
    await sleep(750);
    await shot('carry-walk');
    await sleep(750);
    await keyUp('KeyW');
    await settle();
    await step('2c carry walk W released', [TXT.putBack, TXT.load, '(empty)'], '');

    // Walk the carried ball toward the cannon until it reports load range.
    const inLoadRange = await walkUntil(['KeyA'], (t) => t === TXT.load, 9000);
    rows.push({
      step: '2d walk carried ball to cannon',
      expected: TXT.load,
      actual: (await readTip()) || '(empty)',
      shot: '-',
      status: inLoadRange ? 'needs-eye' : 'MISMATCH',
      extra: 'adaptive A hold',
    });

    // 3. load
    if (inLoadRange) {
      await keyDown('KeyE');
      await sleep(600);
      await shot('load-progress');
      await sleep(1000);
      await keyUp('KeyE');
      await sleep(300);
      await step('3 loaded (E released)', [TXT.aimHint, '(empty)'], 'loaded');
    }

    // 4. aim
    await tap('KeyE');
    await sleep(400);
    await step('4a aim start', [TXT.aim], 'aim-start');
    await keyDown('KeyW');
    await sleep(1000);
    await keyUp('KeyW');
    await keyDown('KeyS');
    await sleep(1000);
    await shot('aim-elev-down');
    await keyUp('KeyS');
    await settle();
    await step('4b aim elevation (W then S)', [TXT.aim], 'aim-elev');
    await tap('KeyE');
    await sleep(300);
    await step('4c fired (ball in flight)', [TXT.aim, TXT.gripHint, TXT.pick, '(empty)'], 'fired');
    await sleep(1500);

    // 5. push / pull
    // Short adaptive steps: the grip window is ~3 m around the rear point, so long holds overshoot.
    // Camera yaw at spawn is 0: W = -Z, A = -X. Alternate the two legs, re-reading the prompt each step.
    let inGripRange = false;
    let wrongSide = '';
    for (let i = 0; i < 25 && !inGripRange; i++) {
      const k = i % 2 === 0 ? 'KeyW' : 'KeyA';
      await keyDown(k);
      await sleep(300);
      await keyUp(k);
      await settle();
      const t = await readTip();
      if (t === TXT.gripHint) inGripRange = true;
      else if (t === TXT.load || t === TXT.aimHint) {
        wrongSide = t;
        break;
      }
    }
    rows.push({
      step: '5a walk to rear (empty cannon)',
      expected: TXT.gripHint,
      actual: (await readTip()) || '(empty)',
      shot: '-',
      status: inGripRange ? 'needs-eye' : 'MISMATCH',
      extra: inGripRange ? 'short W/A steps 0.3 s' : `not reached${wrongSide ? `, wrong side: ${wrongSide}` : ''}`,
    });
    if (inGripRange) {
      await tap('KeyE');
      await sleep(400);
      await step('5b grip (E tap)', [TXT.grip], 'grip');
      const beforeShot = await shot('push-before');
      // Reads after each 0.5 s hold. The anchor delta is not a cannon-motion signal: the camera
      // follows the hero and the hero moves with the cannon, so judge the house/pile shift by eye.
      const before = await readPrompt();
      const pushReads = [];
      await keyDown('KeyW');
      for (let i = 0; i < 4; i++) {
        await sleep(500);
        pushReads.push(await readTip());
        if (i === 1) await shot('push');
      }
      await keyUp('KeyW');
      await settle();
      const afterShot = await shot('push-after');
      const afterPush = await readPrompt();
      rows.push({
        step: '5c push W 2s',
        expected: TXT.grip,
        actual: afterPush?.text ?? '(empty)',
        shot: `${beforeShot} / ${afterShot}`,
        status: pushReads.every((r) => r === TXT.grip) ? 'needs-eye' : 'MISMATCH',
        extra: `prompt per 0.5 s: ${pushReads.join(' | ')}; anchor dx=${(afterPush.left - before.left).toFixed(1)} dy=${(afterPush.top - before.top).toFixed(1)} px`,
      });
      const pullReads = [];
      await keyDown('KeyS');
      for (let i = 0; i < 4; i++) {
        await sleep(500);
        pullReads.push(await readTip());
        if (i === 1) await shot('pull');
      }
      await keyUp('KeyS');
      await settle();
      rows.push({
        step: '5d pull S 2s',
        expected: TXT.grip,
        actual: pullReads.at(-1) || '(empty)',
        shot: '-',
        status: pullReads.every((r) => r === TXT.grip) ? 'needs-eye' : 'MISMATCH',
        extra: `prompt per 0.5 s: ${pullReads.join(' | ')}`,
      });
      await tap('KeyE');
      await sleep(400);
      await step('5e released (E)', [TXT.gripHint, TXT.pick, '(empty)'], 'released');

      // 6. interrupt with Space while gripping
      await tap('KeyE');
      await sleep(400);
      await step('6a re-grip for interrupt test', [TXT.grip], '');
      await tap('Space');
      await sleep(400);
      const after = await readTip();
      rows.push({
        step: '6b jump interrupt (Space while gripping)',
        expected: `not "${TXT.grip}"`,
        actual: after || '(empty)',
        shot: await shot('jump-interrupt'),
        status: after !== TXT.grip ? 'needs-eye' : 'MISMATCH',
        extra: '',
      });
    }

    rows.push({
      step: 'action bar E slot',
      expected: 'n/a (informational)',
      actual: String(await readActionBar()),
      shot: '-',
      status: 'info',
      extra: '',
    });
    await sleep(200);
  } catch (err) {
    rows.push({ step: 'RUN ERROR', expected: '-', actual: String(err.message ?? err), shot: '-', status: 'ERROR', extra: '' });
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
      /* browser still flushing the profile; leftover dir under tmp is harmless */
    }
  }

  console.log('\nstep | expected | actual | status | screenshot | note');
  for (const r of rows) {
    console.log(`${r.step} | ${r.expected} | ${r.actual} | ${r.status} | ${r.shot} | ${r.extra}`);
  }
  console.log(`\nscreenshots: ${OUT} (${shotsTaken.length} files)`);
  console.log(`\nconsole errors (${consoleErrors.length}):`);
  for (const e of consoleErrors) console.log(`  - ${e}`);
  console.log(`\nuncaught exceptions (${exceptions.length}):`);
  for (const e of exceptions) console.log(`  - ${e}`);
  if (exceptions.length > 0) exitCode = 1;
  if (rows.some((r) => r.status === 'MISMATCH' || r.status === 'ERROR')) {
    console.log('\nNOTE: one or more steps MISMATCH or ERROR (see table).');
  }
  process.exitCode = exitCode;
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
