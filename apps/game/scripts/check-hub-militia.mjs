#!/usr/bin/env node
/**
 * Hub militia spawn (dev only). Starts Vite and headless Chrome, opens `strip.html`, and reads
 * `window.__hubProbe` (militia alive and position, villager count) once the hub is built.
 * Asserts: (a) the probe exists within 90 s; (b) one live militia per BRAIN_NPC.militia.posts entry,
 * each standing within 2 m of its post; (c) no console errors except texture or audio warnings.
 * Usage: node scripts/check-hub-militia.mjs   Last line: CHECK-HUB-MILITIA ok | FAIL: <reason>.
 */
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { connectPage, freePort, killChrome, killVite, launchChrome, sleep, startVite, waitHttp } from './lib/cdp.mjs';

const GAME_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const HARD_TIMEOUT_MS = 180000;
const PROBE_WAIT_MS = 90000;
const HARMLESS = /texture|audio|\.ogg|\.mp3|\.wav|AudioContext|decodeAudio|KHR_|GPU stall/i;

const procs = { vite: null, chrome: null, cdps: [] };
const errors = [];
const log = (msg) => console.log(msg);

/** Bounded wait on a condition (250 ms between tries). */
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

async function main() {
  const results = [];
  const check = (name, ok, detail) => {
    results.push({ name, ok, detail });
    log(`${ok ? 'PASS' : 'FAIL'} ${name}: ${detail}`);
  };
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
  await page.send('Page.enable');
  await page.send('Page.navigate', { url: `${base}/strip.html` });

  // (a) the hub probe is installed once the hub is built.
  let probe = null;
  await poll('hub probe', PROBE_WAIT_MS, async () => {
    const ready = await evalIn(page, '!!window.__hubProbe');
    if (ready) probe = await evalIn(page, 'window.__hubProbe()');
    return ready;
  }).catch(() => {});
  check('(a) hub probe exists', probe !== null, probe ? 'probe installed' : `no __hubProbe within ${PROBE_WAIT_MS / 1000} s`);

  // (b) one live militia per post, each on its post.
  const posts = probe?.posts ?? [];
  const militia = probe?.militia ?? [];
  const onPost = militia.length === posts.length && posts.every((post, i) => {
    const m = militia[i];
    return m && m.alive && Math.hypot(m.x - post.x, m.z - post.z) <= 2;
  });
  check(
    '(b) one live militia on each post',
    onPost,
    `${militia.filter((m) => m.alive).length} alive of ${militia.length} spawned, posts ${posts.length}, villagers ${probe?.villagers ?? 'n/a'}`,
  );

  // (c) console errors.
  const bad = errors.filter((e) => !HARMLESS.test(e.text));
  log(`console errors: ${errors.length} total, bad ${bad.length}`);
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
}

const timer = setTimeout(() => {
  console.log('CHECK-HUB-MILITIA FAIL: hard timeout');
  cleanup();
  process.exit(1);
}, HARD_TIMEOUT_MS);

let message = 'CHECK-HUB-MILITIA FAIL: unknown';
try {
  const ok = await main();
  message = ok ? 'CHECK-HUB-MILITIA ok' : 'CHECK-HUB-MILITIA FAIL: see checks above';
} catch (err) {
  message = `CHECK-HUB-MILITIA FAIL: ${err.message ?? err}`;
} finally {
  clearTimeout(timer);
  cleanup();
  await sleep(1000);
}
console.log(message);
process.exitCode = message.includes('FAIL') ? 1 : 0;
