#!/usr/bin/env node
/**
 * Headless check: the strip castle's kegs seat on the ground and a break chains (dev only). One browser run.
 *
 * Boots /strip.html, waits for the `__castleKegs` DEV read-out, then checks: no page exceptions; every keg
 * sits on the heightfield (root y within a few cm of the sampled ground); breaking keg 0 kills it, and any
 * keg within the keg radius dies after the fuse (the chain). The blast against the hero and hostiles is
 * wired in main.ts and is not exercised here (no hero moves).
 * Last line: CHECK-CASTLE-KEG ok | FAIL.
 * Usage: node scripts/check-castle-keg.mjs
 */
import { rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Cdp, connectPage, freePort, killChrome, killVite, launchChrome, sleep, startVite, waitHttp } from './lib/cdp.mjs';

const GAME_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const SEAT_TOL_M = 0.05;
const FUSE_WAIT_MS = 2500;

const exceptions = [];
/** @type {Cdp} */
let cdp;

async function evalJs(expression) {
  const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text ?? 'eval failed');
  return r.result.value;
}

async function main() {
  const viteHttp = await freePort();
  const chromeDebug = await freePort();
  const vite = startVite(GAME_DIR, viteHttp);
  const { proc: chrome, profile } = launchChrome({ port: chromeDebug, winW: 1280, winH: 800 });
  const failures = [];
  try {
    await waitHttp(`http://localhost:${viteHttp}/strip.html`, 90000, (t) => t.length > 0);
    cdp = await connectPage(chromeDebug);
    cdp.on((m) => {
      if (m.method === 'Runtime.exceptionThrown') {
        const d = m.params.exceptionDetails;
        exceptions.push(d.exception?.description ?? d.text ?? 'exception');
      }
    });
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');
    await cdp.send('Page.navigate', { url: `http://localhost:${viteHttp}/strip.html` });
    const t0 = Date.now();
    while (Date.now() - t0 < 120000) {
      if (await evalJs('!!window.__castleKegs && window.__castleKegs.kegs().length > 0 && !!window.__stripPack')) break;
      await sleep(500);
    }
    await sleep(500);

    const kegs = await evalJs('window.__castleKegs ? window.__castleKegs.kegs() : null');
    if (!kegs || kegs.length === 0) {
      failures.push('no castle kegs (no __castleKegs read-out)');
    } else {
      const worst = Math.max(...kegs.map((k) => Math.abs(k.y - k.groundY)));
      const slope = Math.max(...kegs.map((k) => k.groundY)) - Math.min(...kegs.map((k) => k.groundY));
      console.log(`kegs=${kegs.length} worst seat error=${worst.toFixed(3)} m, ground spread=${slope.toFixed(2)} m`);
      for (const [i, k] of kegs.entries()) {
        if (!k.alive) failures.push(`keg ${i} not alive before the break`);
        if (Math.abs(k.y - k.groundY) > SEAT_TOL_M) {
          failures.push(`keg ${i} floats or sinks (y=${k.y.toFixed(2)}, ground=${k.groundY.toFixed(2)})`);
        }
      }
      // Hero two metres from keg 0; the break and the hero read run in one call, so hostiles cannot move in between.
      await evalJs(`window.__stripPack.heal(); window.__stripPack.place(${kegs[0].x + 2}, ${kegs[0].z}, 0)`);
      const heroBefore = await evalJs('window.__stripPack.hero().hp');
      const heroAfter = await evalJs(
        'window.__castleKegs.breakAt(0), (() => { const h = window.__stripPack.hero(); return { hp: h.hp, knockedDown: h.knockedDown }; })()',
      );
      console.log(`hero hp ${heroBefore} -> ${heroAfter.hp}, knockedDown=${heroAfter.knockedDown}`);
      if (!(heroAfter.hp < heroBefore || heroAfter.knockedDown)) failures.push('hero took no keg blast at 2 m');
      await sleep(FUSE_WAIT_MS);
      const after = await evalJs('window.__castleKegs.kegs()');
      if (after[0].alive) failures.push('keg 0 still alive after breakAt(0)');
      const radius = await evalJs('window.__castleKegs.radiusM');
      for (let i = 1; i < after.length; i++) {
        const d = Math.hypot(after[i].x - kegs[0].x, after[i].z - kegs[0].z);
        if (d <= radius && after[i].alive) failures.push(`keg ${i} (${d.toFixed(1)} m away) did not chain`);
      }
      console.log(`after break: alive=${after.map((k) => k.alive).join(',')} radiusM=${radius}`);
    }
    if (exceptions.length) failures.push(`page exceptions: ${exceptions.slice(0, 3).join(' | ')}`);
  } finally {
    killChrome(chrome);
    killVite(vite);
    rmSync(profile, { recursive: true, force: true });
  }
  if (failures.length) {
    console.log(`CHECK-CASTLE-KEG FAIL\n - ${failures.join('\n - ')}`);
    process.exitCode = 1;
  } else {
    console.log('CHECK-CASTLE-KEG ok');
  }
}

main().catch((err) => {
  console.error(err);
  console.log('CHECK-CASTLE-KEG FAIL');
  process.exitCode = 1;
});
