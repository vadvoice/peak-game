#!/usr/bin/env node
/**
 * Two-client co-op run on the lab pad (dev only). Starts the co-op server, Vite and headless Chrome,
 * then opens A (`lab.html?coop=new`) and B (`lab.html?coop=<CODE>`). Reads `window.__coopProbe`.
 * Asserts: (a) both online with 2 players; (b) each sees the other hero, and the replicated record
 * agrees with the owner's local hero within 0.5 m; (c) A's hit on an intact barrel breaks it on B;
 * (d) no console errors except texture or audio warnings.
 * Usage: node scripts/check-coop-two-client.mjs   Last line: CHECK-COOP-TWO-CLIENT ok | FAIL.
 */
import { spawn } from 'node:child_process';
import { openSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import net from 'node:net';
import { Cdp, connectPage, freePort, killChrome, killVite, launchChrome, sleep, startVite, waitHttp } from './lib/cdp.mjs';

const GAME_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = join(GAME_DIR, '..', '..');
// A free API port per run (COOP_PORT overrides); the server and the Vite client both get it.
let API_PORT = Number(process.env.COOP_PORT) || 0;
const SERVER_LOG = '/tmp/coop-two-client-server.log';
const HARD_TIMEOUT_MS = 240000;
const SYNC_TOL_M = 0.5;
// Barrel spawn points from the default lab layout (apps/game/src/lab/config.ts, `barrels`).
const FACING = Number(process.env.COOP_FACING ?? 0);
const BARREL_POS = [
  { x: 2.5, z: 1.5 },
  { x: 14, z: 0 },
  { x: 31.5, z: -6 },
  { x: 31, z: 12 },
];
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

async function poll(what, ms, fn) {
  const t0 = Date.now();
  for (;;) {
    const v = await fn().catch(() => null);
    if (v) return v;
    if (Date.now() - t0 > ms) throw new Error(`timeout: ${what}`);
    await sleep(250);
  }
}

/** Errors from one page: console.error, uncaught exceptions and error-level log entries. */
function watch(cdp, who) {
  cdp.on((m) => {
    if (m.method === 'Runtime.exceptionThrown') {
      const d = m.params.exceptionDetails;
      errors.push({ who, text: d.exception?.description ?? d.text ?? 'exception' });
    } else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
      const text = m.params.args.map((a) => a.value ?? a.description ?? '').join(' ');
      errors.push({ who, text });
    } else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') {
      errors.push({ who, text: m.params.entry.text });
    }
  });
}

async function evalIn(cdp, expression) {
  const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? 'eval failed');
  return r.result.value;
}

const probe = (cdp, expr) => evalIn(cdp, `window.__coopProbe.${expr}`);

async function openPage(chromeDebug, url, who) {
  // A new target for B; A reuses the page Chrome opened first.
  const target = await (
    await fetch(`http://127.0.0.1:${chromeDebug}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' })
  ).json();
  const cdp = new Cdp(target.webSocketDebuggerUrl);
  await cdp.ready;
  procs.cdps.push(cdp);
  watch(cdp, who);
  await cdp.send('Runtime.enable');
  await cdp.send('Log.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  return cdp;
}

function dist(a, b) {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

async function main() {
  const results = [];
  const check = (name, ok, detail) => {
    results.push({ name, ok, detail });
    log(`${ok ? 'PASS' : 'FAIL'} ${name}: ${detail}`);
  };
  API_PORT ||= await freePort();

  procs.server = spawn('pnpm', ['--filter', '@peak/api', 'start'], {
    cwd: ROOT,
    env: { ...process.env, COOP_PORT: String(API_PORT) },
    // Server output goes to a file so a rejected break shows its reason ("[coop] break ... rejected").
    stdio: ['ignore', openSync(SERVER_LOG, 'w'), openSync(SERVER_LOG, 'w')],
    detached: true,
  });
  await waitPort(API_PORT, 60000);

  const viteHttp = await freePort();
  const chromeDebug = await freePort();
  procs.vite = startVite(GAME_DIR, viteHttp, { VITE_COOP_PORT: String(API_PORT) });
  const base = `http://localhost:${viteHttp}`;
  await waitHttp(`${base}/`, 90000, (t) => t.length > 0);

  const { proc: chrome } = launchChrome({ port: chromeDebug, winW: 1280, winH: 800 });
  procs.chrome = chrome;

  // A: the first page Chrome opens, navigated to a new room.
  const pageA = await connectPage(chromeDebug);
  procs.cdps.push(pageA);
  watch(pageA, 'A');
  await pageA.send('Runtime.enable');
  await pageA.send('Log.enable');
  await pageA.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  await pageA.send('Page.enable');
  await pageA.send('Page.navigate', { url: `${base}/lab.html?coop=new` });
  await poll('A probe online', 90000, () => evalIn(pageA, '!!window.__coopProbe && window.__coopProbe.status() === "online"'));

  const code = await poll('A code in URL', 30000, async () => {
    const c = await evalIn(pageA, 'new URL(location.href).searchParams.get("coop")');
    return c && c !== 'new' ? c : null;
  });
  log(`room code ${code}`);

  const pageB = await openPage(chromeDebug, `${base}/lab.html?coop=${code}`, 'B');
  await poll('B probe online', 90000, () => evalIn(pageB, '!!window.__coopProbe && window.__coopProbe.status() === "online"'));

  // (a) both online, two players each.
  await poll('two players on both', 60000, async () => {
    const a = await probe(pageA, 'players().length');
    const b = await probe(pageB, 'players().length');
    return a === 2 && b === 2;
  });
  const aStatus = await probe(pageA, 'status()');
  const bStatus = await probe(pageB, 'status()');
  check('(a) online, 2 players', aStatus === 'online' && bStatus === 'online', `A ${aStatus}/2, B ${bStatus}/2`);

  // (b) let the pose replicate, then compare each owner's local hero with the other page's record.
  await sleep(3000);
  const aSid = await probe(pageA, 'sessionId');
  const bSid = await probe(pageB, 'sessionId');
  const aPlayers = await probe(pageA, 'players()');
  const bPlayers = await probe(pageB, 'players()');
  const bRecOnA = aPlayers.find((p) => p.id === bSid);
  const aRecOnB = bPlayers.find((p) => p.id === aSid);
  const aLocal = await evalIn(pageA, 'window.__labPack.hero()');
  const bLocal = await evalIn(pageB, 'window.__labPack.hero()');
  if (!bRecOnA || !aRecOnB) {
    check('(b) each sees the other hero', false, `A sees B: ${!!bRecOnA}, B sees A: ${!!aRecOnB}`);
  } else {
    const dA = dist(bRecOnA, bLocal); // A's view of B vs B's own hero
    const dB = dist(aRecOnB, aLocal); // B's view of A vs A's own hero
    check(
      '(b) sees other hero, positions agree',
      dA <= SYNC_TOL_M && dB <= SYNC_TOL_M,
      `A sees B at ${dA.toFixed(3)} m from B's hero; B sees A at ${dB.toFixed(3)} m from A's hero (tol ${SYNC_TOL_M} m)`,
    );
  }

  // (c) A walks to an intact barrel (dev place hook), swings, and B's record must change.
  // Intact props are not in the breakable records until they break, so target the catalog id directly.
  const barrel = { id: 'barrel:0', hp: null };
  if (!BARREL_POS[0]) {
    check('(c) hit barrel breaks on B', false, 'no known spawn for barrel:0');
  } else {
    const at = BARREL_POS[0];
    await evalIn(pageA, 'document.querySelector("canvas")?.focus(), 1');
    // The lab's hostiles aggro on spawn and can down A first; a downed hero skips its fixed step, so its place would never publish.
    await evalIn(pageA, 'window.__labRespawn(), 1');
    await evalIn(pageA, `window.__labPack.place(${at.x}, ${at.z - 0.9}, ${FACING})`);
    await sleep(500);
    for (let i = 0; i < 6; i++) {
      await pageA.send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'KeyF', key: 'f', windowsVirtualKeyCode: 70 });
      await sleep(70);
      await pageA.send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'KeyF', key: 'f', windowsVirtualKeyCode: 70 });
      await sleep(400);
    }
    const swung = await probe(pageB, 'breakables().some((b) => b.id === "barrel:0" && b.state !== "intact")');
    log(`swings broke barrel:0 on B: ${swung}`);
    if (!swung) {
      // Hostiles can knock A around after the swings; put A back at the barrel before the probe.
      await evalIn(pageA, `window.__labPack.place(${at.x}, ${at.z - 0.9}, ${FACING})`);
      await sleep(500);
      await evalIn(pageA, 'window.__coopProbe.hitBreakable("barrel:0", 200), 1');
    }
    const before = barrel;
    const after = await poll('barrel changed on B', 6000, async () => {
      const list = await probe(pageB, 'breakables()');
      const r = list.find((b) => b.id === before.id);
      return r && r.state !== 'intact' ? r : null;
    }).catch(() => null);
    check(
      '(c) hit barrel breaks on B',
      !!after,
      after
        ? `${before.id}: no record -> ${after.state}/hp ${after.hp} on B`
        : `${before.id} has no broken record on B after swings (A at ${at.x}, ${(at.z - 0.9).toFixed(1)}); server: ${(readFileSync(SERVER_LOG, 'utf8').match(/rejected: .*/g) ?? []).slice(-3).join(' | ') || 'no rejection logged'}`,
    );
  }

  // (d) console errors.
  const bad = errors.filter((e) => !HARMLESS.test(e.text));
  const harmless = errors.filter((e) => HARMLESS.test(e.text));
  log(`console errors: ${errors.length} total, ${harmless.length} harmless, ${bad.length} other`);
  for (const e of errors) log(`  - [${e.who}] ${e.text.slice(0, 200)}`);
  check('(d) no console errors except texture or audio', bad.length === 0, `${bad.length} other error(s)`);

  const failed = results.filter((r) => !r.ok);
  return failed.length === 0;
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
  console.log('CHECK-COOP-TWO-CLIENT FAIL: hard timeout');
  cleanup();
  process.exit(1);
}, HARD_TIMEOUT_MS);

let ok = false;
let message = 'CHECK-COOP-TWO-CLIENT FAIL';
try {
  ok = await main();
  message = ok ? 'CHECK-COOP-TWO-CLIENT ok' : 'CHECK-COOP-TWO-CLIENT FAIL: see checks above';
} catch (err) {
  message = `CHECK-COOP-TWO-CLIENT FAIL: ${err.message ?? err}`;
} finally {
  clearTimeout(timer);
  cleanup();
  await sleep(1000);
}
console.log(message);
process.exit(ok ? 0 : 1);
