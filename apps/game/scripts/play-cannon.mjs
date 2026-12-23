#!/usr/bin/env node
/**
 * Scripted browser playthrough of /lab.html for the cannon (visual gate).
 *
 * Starts Vite on a free port, launches the cached Playwright Chromium headless shell, drives the
 * game over the Chrome DevTools Protocol with real key events, and saves a PNG per state to
 * /tmp/cannon-shots. Reads the interact prompt text per state, and the dev hook window.__labCannon()
 * for hero position, hand mode, ball flag and cannon state. Collects console errors.
 *
 * Walking is closed-loop: each leg reads the hero x,z, measures a 300 ms tap of W/A/S/D, holds the
 * key whose displacement best reduces the distance to the target, and re-measures every few holds.
 * Exits 1 on any uncaught page exception or a failed leg.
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
const TOTAL_MS = 300000;
// Layout from src/lab/config.ts (cannons[0]): cannon home and its ball pile.
const CANNON_HOME = { x: -2.5, z: -7.5 };
const PILE = { x: 1.5, z: -7.5 };
const STOP_M = 2.0; // inside the game's 3.0 m reach with margin
const REAR_OFFSET_M = 1.5;

const VK = { KeyW: 87, KeyA: 65, KeyS: 83, KeyD: 68, KeyE: 69, Space: 32 };
const KEY = { KeyW: 'w', KeyA: 'a', KeyS: 's', KeyD: 'd', KeyE: 'e', Space: ' ' };
const STEER_KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD'];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const TXT = {
  grip: 'W push · S pull · A/D turn · E let go',
  aim: 'W/S aim · A/D turn · hold E fire',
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
let deadline = 0;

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

/** Dev hook read-out: { hero, mode, ball, cannons[] }. Throws if the hook is absent (non-dev build). */
async function lab() {
  const s = await evalJs('window.__labCannon ? window.__labCannon() : null');
  if (!s) throw new Error('window.__labCannon missing (dev hook absent)');
  return s;
}

const fmt = (p) => `(${p.x.toFixed(2)},${p.z.toFixed(2)})`;
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const toDeg = (rad) => (rad * 180) / Math.PI;

/** Rear point of a cannon, per the barrel direction (x - sin(yaw)*1.5, z - cos(yaw)*1.5). */
function rearOf(c) {
  return { x: c.x - Math.sin(c.yaw) * REAR_OFFSET_M, z: c.z - Math.cos(c.yaw) * REAR_OFFSET_M };
}

/** Displacement of a cannon between two reads, split along its barrel (sin yaw, cos yaw). */
function moveAlong(a, b) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  return { dist: Math.hypot(dx, dz), along: dx * Math.sin(a.yaw) + dz * Math.cos(a.yaw) };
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

/** The game clears the anchor (chip hidden) without clearing its text, so a hidden chip reads as empty. */
async function readTip() {
  const p = await readPrompt();
  return p && !p.hidden ? p.text : '';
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
 * Record one prompt step. `expected` is a list of acceptable prompt texts ('(empty)' = no chip).
 * Status is 'needs-eye' when the text matched (screenshot still needs a visual check), else MISMATCH.
 */
async function step(name, expected, label, extra = '') {
  const actual = (await readTip()) || '(empty)';
  const ok = expected.includes(actual);
  const path = label ? await shot(label) : '-';
  rows.push({ step: name, expected: expected.join(' or '), actual, shot: path, status: ok ? 'needs-eye' : 'MISMATCH', extra });
  return actual;
}

/** Record one hook-verified check (mode, ball, loaded, positions). */
async function hookRow(name, expected, ok, actual, label = '', extra = '') {
  const path = label ? await shot(label) : '-';
  rows.push({ step: name, expected, actual, shot: path, status: ok ? 'needs-eye' : 'MISMATCH', extra: `hook${extra ? '; ' + extra : ''}` });
  return ok;
}

/**
 * Closed-loop leg: steer the hero within `range` of `target`. Each chunk holds the best key for
 * 400 ms; every 3 chunks all four keys are re-probed with a 300 ms tap each and scored by the
 * displacement's projection on the direction to the target.
 */
async function steerTo(target, range, timeoutMs) {
  const t0 = Date.now();
  let key = null;
  let chunks = 0;
  let hero = (await lab()).hero;
  let lastScores = '';
  while (Date.now() - t0 < timeoutMs && Date.now() < deadline) {
    hero = (await lab()).hero;
    if (dist(hero, target) <= range) return { ok: true, hero, scores: lastScores };
    if (!key || chunks % 3 === 0) {
      const to = { x: target.x - hero.x, z: target.z - hero.z };
      const len = Math.hypot(to.x, to.z) || 1;
      let best = { code: key ?? 'KeyW', score: -Infinity };
      const parts = [];
      for (const code of STEER_KEYS) {
        await sleep(150); // let momentum from the previous probe die down
        const a = (await lab()).hero;
        await tap(code, 300);
        await sleep(200);
        const b = (await lab()).hero;
        const score = ((b.x - a.x) * to.x + (b.z - a.z) * to.z) / len;
        parts.push(`${KEY[code]}:${score.toFixed(2)}`);
        if (score > best.score) best = { code, score };
      }
      key = best.code;
      lastScores = parts.join(' ');
    }
    chunks += 1;
    await keyDown(key);
    await sleep(400);
    await keyUp(key);
    await sleep(120);
  }
  hero = (await lab()).hero;
  return { ok: dist(hero, target) <= range, hero, scores: lastScores };
}

/** Stop the run: the throw lands in the catch and becomes a RUN ERROR row. */
function must(ok, msg) {
  if (!ok) throw new Error(msg);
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
    deadline = Date.now() + TOTAL_MS;

    // 1. Walk to the pile from spawn (closed loop on hero x,z; stop inside reach).
    const toPile = await steerTo(PILE, STOP_M, 40000);
    await settle();
    await step('1 start (in pile range)', [TXT.pick], 'start', `hero ${fmt(toPile.hero)}; keys ${toPile.scores}`);
    must(toPile.ok, `walk to pile failed at ${fmt(toPile.hero)}`);

    // 2. Pickup, carry.
    await tap('KeyE');
    await sleep(500);
    await step('2a pickup anim (mid-bend)', [TXT.putBack, TXT.pick, '(empty)'], 'pickup-anim');
    await sleep(1200);
    let st = await lab();
    const carrying = await hookRow('2b carry (ball in hands)', 'ball=true', st.ball === true, `mode=${st.mode} ball=${st.ball}`, 'carry');
    must(carrying, 'pickup did not set ball=true');

    // 2c. Carry the ball to the cannon (closed loop on the cannon centre).
    const toCannon = await steerTo(CANNON_HOME, STOP_M, 45000);
    await settle();
    await step('2d carried ball in load range', [TXT.load], 'load-range', `hero ${fmt(toCannon.hero)}; keys ${toCannon.scores}`);
    must(toCannon.ok, `carry to cannon failed at ${fmt(toCannon.hero)}`);

    // 3. Load: hold E until the hook reports loaded (loadSec 1.2 s), then release.
    await keyDown('KeyE');
    await sleep(600);
    await shot('load-progress');
    const lt0 = Date.now();
    while (Date.now() - lt0 < 4000) {
      await sleep(100);
      if ((await lab()).cannons[0].loaded) break;
    }
    await keyUp('KeyE');
    await settle();
    st = await lab();
    await hookRow('3 loaded (E released)', 'loaded=true mode=free', st.cannons[0].loaded && st.mode === 'free', `loaded=${st.cannons[0].loaded} mode=${st.mode} ball=${st.ball}`);
    await step('3 prompt after load', [TXT.aimHint, '(empty)'], 'loaded');
    must(st.cannons[0].loaded, 'cannon did not load');

    // 4. Aim: tap E at the loaded cannon, then W/S elevation, A traverse, early release, hold-to-fire.
    await tap('KeyE');
    await sleep(400);
    st = await lab();
    await hookRow('4 enter aim (tap E at loaded)', 'mode=aim', st.mode === 'aim', `mode=${st.mode}`);
    await step('4a aim start', [TXT.aim], 'aim-start');

    const e0 = st.cannons[0].elevDeg;
    await keyDown('KeyW');
    await sleep(1000);
    await keyUp('KeyW');
    await sleep(200);
    const e1 = (await lab()).cannons[0].elevDeg;
    await keyDown('KeyS');
    await sleep(1000);
    await keyUp('KeyS');
    await settle();
    const e2 = (await lab()).cannons[0].elevDeg;
    const dUp = e1 - e0;
    const dDown = e2 - e1;
    await hookRow(
      '4b elevation W then S',
      '|dW|>=3 and |dS|>=3 deg, opposite signs',
      Math.abs(dUp) >= 3 && Math.abs(dDown) >= 3 && Math.sign(dUp) === -Math.sign(dDown),
      `W ${dUp.toFixed(1)} deg, S ${dDown.toFixed(1)} deg`,
      'aim-elev',
    );

    // Early release (0.3 s) is under fireHoldSec 0.8 s: stays in aim, no fuse.
    await keyDown('KeyE');
    await sleep(300);
    await keyUp('KeyE');
    await settle();
    st = await lab();
    await hookRow('4c early release 0.3 s', 'mode=aim loaded=true', st.mode === 'aim' && st.cannons[0].loaded, `mode=${st.mode} loaded=${st.cannons[0].loaded}`, 'early-release');

    const y0 = st.cannons[0].yaw;
    await keyDown('KeyA');
    await sleep(1000);
    await keyUp('KeyA');
    await settle();
    const dYaw = toDeg((await lab()).cannons[0].yaw - y0);
    await hookRow('4d traverse A 1 s', '|dyaw|>=3 deg', Math.abs(dYaw) >= 3, `dyaw ${dYaw.toFixed(1)} deg`, 'aim-traverse');

    // Hold E ~1.2 s: fuse lights at fireHoldSec 0.8 s (mode fuse, prompt hidden), shot at fuseSec 0.5 s later.
    // Hold E until the hook reports the fuse (fireHoldSec is game time; the headless frame clock runs
    // slower than wall time, so a fixed 1.2 s wall hold can end before the fuse lights). Traced per sample.
    await keyDown('KeyE');
    const trace = [];
    let midHold = '';
    const h0 = Date.now();
    while (Date.now() - h0 < 4000) {
      await sleep(150);
      const s = await lab();
      trace.push(`${Date.now() - h0}ms:${s.mode}${s.cannons[0].loaded ? '' : '(unloaded)'}`);
      // No screenshot in this loop: a swiftshader capture takes ~1 s and would hide the fuse window.
      if (!midHold && Date.now() - h0 >= 300) midHold = (await readTip()) || '(empty)';
      if (s.mode === 'fuse') break;
    }
    const heldMs = Date.now() - h0;
    await keyUp('KeyE');
    await settle();
    const fuseLit = trace.some((t) => t.endsWith(':fuse'));
    await hookRow('4e hold E until fuse lit', 'mode=fuse during hold', fuseLit, `held ${heldMs} ms wall; ${trace.join(' ')}`, '', `mid-hold prompt: ${midHold}`);
    await step('4e prompt hidden while fuse burns', ['(empty)'], 'fuse-lit');

    // Wait for the shot: loaded must clear via the hook.
    const ft0 = Date.now();
    let fired = false;
    while (Date.now() - ft0 < 2500) {
      await sleep(100);
      st = await lab();
      if (!st.cannons[0].loaded) {
        fired = true;
        break;
      }
    }
    await shot('burst-window');
    await hookRow('4f shot fired (loaded cleared)', 'loaded=false mode=free', fired && st.mode === 'free', `loaded=${st.cannons[0].loaded} mode=${st.mode} after ${Date.now() - ft0} ms`);
    await step('4f after shot prompt', ['(empty)', TXT.gripHint, TXT.pick], 'after-shot');

    // 5. Rear grip, push / pull. Rear is recomputed from the live cannon (the recoil moved it).
    st = await lab();
    const rear = rearOf(st.cannons[0]);
    // Tighter stop than the other legs: the game's grip hint needs the hero near the rear point, not the cannon centre.
    const toRear = await steerTo(rear, 1.0, 45000);
    await settle();
    await step('5a at rear (empty cannon)', [TXT.gripHint], 'rear', `rear ${fmt(rear)} hero ${fmt(toRear.hero)}; keys ${toRear.scores}`);
    must(toRear.ok, `walk to rear failed at ${fmt(toRear.hero)}`);

    await tap('KeyE');
    await sleep(400);
    st = await lab();
    await hookRow('5b grip (E tap)', 'mode=grip', st.mode === 'grip', `mode=${st.mode}`);
    await step('5b grip prompt', [TXT.grip], 'grip');

    const p0 = st.cannons[0];
    const pushReads = [];
    await keyDown('KeyW');
    for (let i = 0; i < 4; i++) {
      await sleep(500);
      pushReads.push(await readTip());
      if (i === 1) await shot('push');
    }
    await keyUp('KeyW');
    await settle();
    const p1 = (await lab()).cannons[0];
    const push = moveAlong(p0, p1);
    await hookRow(
      '5c push W 2 s (cannon moves along barrel)',
      'moved>=0.3 m, mostly along barrel, prompt stays grip',
      push.dist >= 0.3 && Math.abs(push.along) >= 0.7 * push.dist && pushReads.every((r) => r === TXT.grip),
      `moved ${push.dist.toFixed(2)} m, along ${push.along.toFixed(2)} m; prompt per 0.5 s: ${pushReads.join(', ')}`,
      'push-after',
    );

    const pullReads = [];
    await keyDown('KeyS');
    for (let i = 0; i < 4; i++) {
      await sleep(500);
      pullReads.push(await readTip());
      if (i === 1) await shot('pull');
    }
    await keyUp('KeyS');
    await settle();
    const p2 = (await lab()).cannons[0];
    const pull = moveAlong(p1, p2);
    await hookRow(
      '5d pull S 2 s (cannon moves back)',
      'moved>=0.3 m, opposite to push, prompt stays grip',
      pull.dist >= 0.3 && Math.abs(pull.along) >= 0.7 * pull.dist && Math.sign(pull.along) === -Math.sign(push.along) && pullReads.every((r) => r === TXT.grip),
      `moved ${pull.dist.toFixed(2)} m, along ${pull.along.toFixed(2)} m; prompt per 0.5 s: ${pullReads.join(', ')}`,
    );

    await tap('KeyE');
    await sleep(400);
    st = await lab();
    await step('5e released (E)', [TXT.gripHint, TXT.pick, '(empty)'], 'released', `mode=${st.mode}`);

    // 6. Interrupt with Space while gripping.
    await tap('KeyE');
    await sleep(400);
    st = await lab();
    await hookRow('6a re-grip for interrupt test', 'mode=grip', st.mode === 'grip', `mode=${st.mode}`);
    await tap('Space');
    await sleep(400);
    st = await lab();
    await hookRow('6b jump interrupt (Space while gripping)', 'mode!=grip', st.mode !== 'grip', `mode=${st.mode}`, 'jump-interrupt');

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
