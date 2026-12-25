#!/usr/bin/env node
/**
 * Unit-count cost probe for /arena.html?units=N (dev only).
 *
 * For each N: load the arena in headless Chromium, wait a warm-up, then sample a window.
 * Reports rAF frame p50/p95 (ms) and JS cost per frame (CDP Performance ScriptDuration delta / frames).
 * Headless swiftshader GPU cost is NOT representative of a real GPU; the JS cost per frame is the useful number.
 *
 * Writes the results to /tmp/measure-units.json. Last line: MEASURE-UNITS ok | FAIL: <reason>.
 *
 * Usage: node scripts/measure-units.mjs [N ...]   (default: 0 10 25 50 100)
 */
import { writeFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Cdp, connectPage, freePort, launchChrome, sleep, startVite, waitHttp } from './lib/cdp.mjs';

const GAME_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_JSON = '/tmp/measure-units.json';
const WIN_W = 1280;
const WIN_H = 800;
const WARMUP_MS = 3000;
const SAMPLE_MS = 5000;

const argvNs = process.argv.slice(2).map(Number);
const COUNTS = argvNs.length > 0 ? argvNs : [0, 10, 25, 50, 100];

/** @type {Cdp} */
let cdp;

async function evalJs(expression, awaitPromise = false) {
  const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text ?? 'eval failed');
  return r.result.value;
}

async function scriptDurationS() {
  const { metrics } = await cdp.send('Performance.getMetrics');
  return metrics.find((m) => m.name === 'ScriptDuration')?.value ?? 0;
}

/** Collect rAF timestamps in-page for `ms`; returns deltas between consecutive frames. */
const frameSampler = (ms) => `new Promise((resolve) => {
  const stamps = [];
  const t0 = performance.now();
  const tick = (t) => {
    stamps.push(t);
    if (t - t0 < ${ms}) requestAnimationFrame(tick);
    else resolve(stamps.slice(1).map((s, i) => s - stamps[i]));
  };
  requestAnimationFrame(tick);
})`;

const pct = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];

async function measureOne(port, n) {
  await cdp.send('Page.navigate', { url: `http://localhost:${port}/arena.html?units=${n}` });
  const t0 = Date.now();
  while (Date.now() - t0 < 90000) {
    if (await evalJs('!!window.__arenaBerserk').catch(() => false)) break;
    await sleep(500);
  }
  if (!(await evalJs('!!window.__arenaBerserk'))) throw new Error(`N=${n}: boot did not finish`);
  await sleep(WARMUP_MS);

  const s0 = await scriptDurationS();
  const deltas = await evalJs(frameSampler(SAMPLE_MS), true);
  const s1 = await scriptDurationS();

  const frames = deltas.length;
  if (frames < 2) throw new Error(`N=${n}: only ${frames} frames sampled`);
  const sorted = [...deltas].sort((a, b) => a - b);
  return {
    n,
    frames,
    p50Ms: pct(sorted, 50),
    p95Ms: pct(sorted, 95),
    jsPerFrameMs: ((s1 - s0) * 1000) / frames,
  };
}

async function main() {
  const viteHttp = await freePort();
  const chromeDebug = await freePort();
  const vite = startVite(GAME_DIR, viteHttp);
  const { proc: chrome, profile } = launchChrome({ port: chromeDebug, winW: WIN_W, winH: WIN_H });

  const rows = [];
  let message = 'MEASURE-UNITS FAIL: unknown';
  try {
    await waitHttp(`http://localhost:${viteHttp}/arena.html`, 90000, (t) => t.length > 0);
    cdp = await connectPage(chromeDebug);
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');
    await cdp.send('Performance.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: WIN_W, height: WIN_H, deviceScaleFactor: 1, mobile: false });
    for (const n of COUNTS) {
      const row = await measureOne(viteHttp, n);
      rows.push(row);
      console.log(`N=${n}`);
    }
    message = 'MEASURE-UNITS ok';
  } catch (err) {
    message = `MEASURE-UNITS FAIL: ${err.message ?? err}`;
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

  const fmt = (v) => (v == null ? '-' : v.toFixed(2));
  console.log('');
  console.log('units | frames | rAF p50 ms | rAF p95 ms | JS/frame ms');
  console.log('------|--------|------------|------------|------------');
  for (const r of rows) {
    console.log(
      `${String(r.n).padStart(5)} | ${String(r.frames).padStart(6)} | ${fmt(r.p50Ms).padStart(10)} | ${fmt(r.p95Ms).padStart(10)} | ${fmt(r.jsPerFrameMs).padStart(11)}`,
    );
  }
  writeFileSync(OUT_JSON, JSON.stringify({ generatedAt: new Date().toISOString(), note: 'headless swiftshader; JS cost is the useful number', rows, message }, null, 2));
  console.log(`results: ${OUT_JSON}`);
  console.log(message);
  process.exitCode = message === 'MEASURE-UNITS ok' ? 0 : 1;
}

main().catch((err) => {
  console.log(`MEASURE-UNITS FAIL: ${err.message ?? err}`);
  process.exitCode = 1;
});
