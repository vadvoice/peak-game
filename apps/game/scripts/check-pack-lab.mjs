#!/usr/bin/env node
/**
 * Headless lab run of the hostile pack (dev only): the hero stands among the lab hostiles, is kept
 * alive, and taps attack so its recovery windows open. Passes when the pack engages as a group,
 * spreads over more than one side of the hero, a finisher knocks the hero down, the hero gets up,
 * a recovery opening is seen, and the page throws nothing.
 * Usage: node scripts/check-pack-lab.mjs   Last line: CHECK-PACK-LAB ok | FAIL.
 */
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Cdp, connectPage, freePort, killChrome, killVite, launchChrome, sleep, startVite, waitHttp } from './lib/cdp.mjs';

const GAME_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const RUN_MS = 90000;
const ENGAGED = new Set(['chase', 'windup', 'strike', 'recover']);

/** @type {Cdp} */
let cdp;
const exceptions = [];

async function evalJs(expression) {
  const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true });
  if (r.exceptionDetails) {
    const d = r.exceptionDetails;
    throw new Error(d.exception?.description ?? d.text ?? 'eval failed');
  }
  return r.result.value;
}

async function tapKey(code, vk, ms) {
  const base = { code, key: code.replace('Key', '').toLowerCase(), windowsVirtualKeyCode: vk };
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', ...base });
  await sleep(ms);
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
}

/** Foe bearing from the hero, in 45° sectors relative to the hero's facing. */
function sectorOf(hero, foe) {
  const rel = Math.atan2(foe.x - hero.x, foe.z - hero.z) - hero.yaw;
  return Math.round((((rel + Math.PI * 3) % (Math.PI * 2)) - Math.PI) / (Math.PI / 4));
}

async function main() {
  const viteHttp = await freePort();
  const chromeDebug = await freePort();
  const vite = startVite(GAME_DIR, viteHttp);
  const { proc: chrome } = launchChrome({ port: chromeDebug, winW: 1280, winH: 800 });
  const base = `http://localhost:${viteHttp}`;
  const seen = { engagedMax: 0, sectors: new Set(), phases: new Set(), knocked: false, getUp: false, open: false };
  // Knockdown timeline: ground height before the fall, peak height, and the time from down to back up.
  const fall = { groundY: null, peakY: -Infinity, downAge: 0, drift: null };
  let lastDown = null;
  let message = 'CHECK-PACK-LAB FAIL: unknown';
  let exitCode = 1;
  try {
    await waitHttp(`${base}/`, 90000, (t) => t.length > 0);
    cdp = await connectPage(chromeDebug);
    cdp.on((m) => {
      if (m.method === 'Runtime.exceptionThrown') {
        const d = m.params.exceptionDetails;
        exceptions.push(d.exception?.description ?? d.text ?? 'exception');
      }
    });
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
    await cdp.send('Page.navigate', { url: `${base}/lab.html` });

    const t0 = Date.now();
    while (!(await evalJs('!!window.__labPack').catch(() => false))) {
      if (Date.now() - t0 > 90000) throw new Error('lab probe did not appear');
      await sleep(250);
    }
    // A fresh Vite server can re-optimise deps and reload the page once: let the probe settle first.
    await sleep(3000);
    while (!(await evalJs('!!window.__labPack').catch(() => false))) {
      if (Date.now() - t0 > 90000) throw new Error('lab probe did not settle');
      await sleep(250);
    }
    await evalJs('document.querySelector("canvas")?.focus(), 1');
    await evalJs('window.__labPack.place(-7.5, 5), 1');
    // Frame-rate recorder in the page: the hop is the airborne apex over the standing height, read every frame.
    // Sampling from Node every ~120 ms misses a 0.13 s rise and fall and reads a short hop.
    await evalJs(`(() => {
      const rec = { ground: null, peak: -Infinity, down: false, hops: [] };
      window.__packHop = rec;
      const tick = () => {
        const h = window.__labPack?.hero();
        if (h) {
          if (h.knockedDown) {
            if (!rec.down) { rec.down = true; rec.peak = h.y; }
            rec.peak = Math.max(rec.peak, h.y);
          } else if (rec.down) {
            rec.down = false;
            rec.hops.push(rec.peak - rec.ground);
          } else {
            rec.ground = h.y;
          }
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      return true;
    })()`);

    const start = Date.now();
    let lastTap = 0;
    let wasKnocked = false;
    let lastGroundY = 0;
    while (Date.now() - start < RUN_MS) {
      // One eval: heal, then read the hero and foes. A page reload returns null: skip that sample.
      const snap = await evalJs(
        '(() => { const p = window.__labPack; if (!p) return null; p.heal(); return { hero: p.hero(), foes: p.foes() }; })()',
      ).catch(() => null);
      if (!snap) {
        await sleep(250);
        continue;
      }
      if (Date.now() - lastTap > 1500) {
        await tapKey('KeyF', 70, 70);
        lastTap = Date.now();
      }
      const { hero, foes } = snap;
      const engaged = foes.filter((f) => ENGAGED.has(f.phase));
      seen.engagedMax = Math.max(seen.engagedMax, engaged.length);
      for (const f of foes) seen.phases.add(f.phase);
      for (const f of engaged) seen.sectors.add(sectorOf(hero, f));
      if (hero.knockedDown) {
        if (!wasKnocked) {
          fall.groundY = lastGroundY;
          fall.peakY = hero.y;
        }
        fall.downAge = hero.knockAge;
        lastDown = { x: hero.x, z: hero.z };
        fall.peakY = Math.max(fall.peakY, hero.y);
        seen.knocked = true;
        wasKnocked = true;
      } else if (wasKnocked) {
        // First sample back on the feet: how far the hero drifted from where they went down.
        if (!seen.getUp && lastDown) fall.drift = Math.hypot(hero.x - lastDown.x, hero.z - lastDown.z);
        seen.getUp = true;
      } else {
        lastGroundY = hero.y;
      }
      if (hero.openToStrike && !hero.knockedDown) seen.open = true;
      const done = seen.engagedMax >= 2 && seen.sectors.size >= 2 && seen.knocked && seen.getUp && seen.open;
      if (done) break;
      await sleep(120);
    }

    const report = `engaged max ${seen.engagedMax}, sectors ${[...seen.sectors].sort().join(',')}, phases ${[...seen.phases].sort().join(',')}, knockdown ${seen.knocked}, get-up ${seen.getUp}, recovery opening ${seen.open}`;
    console.log(report);
    const missing = [];
    if (seen.engagedMax < 2) missing.push('two foes engaged at once');
    if (seen.sectors.size < 2) missing.push('foes on two sides');
    if (!seen.knocked) missing.push('hero knocked down');
    if (!seen.getUp) missing.push('hero got up');
    if (!seen.open) missing.push('recovery opening');
    // The fall is dynamic (a real hop) and the rise is fast: measured on the game clock, down to back up.
    const hops = await evalJs('window.__packHop.hops');
    const hop = hops?.[0] ?? -Infinity;
    console.log(`hops per knockdown (frame-rate): ${(hops ?? []).map((h) => h.toFixed(2)).join(', ') || 'none'}; sampled ${(fall.peakY - fall.groundY).toFixed(2)} m`);
    const downSec = fall.downAge;
    console.log(`fall: hop ${hop.toFixed(2)} m, down to up ${downSec.toFixed(2)} game s`);
    if (seen.getUp && hop < 0.4) missing.push(`no dynamic fall (hop ${hop.toFixed(2)} m)`);
    if (seen.getUp && fall.drift !== null && fall.drift > 0.2) missing.push(`hero slid ${fall.drift.toFixed(2)} m on the get-up`);
    if (seen.getUp && downSec > 1.5) missing.push(`slow rise (${downSec.toFixed(2)} game s down to up)`);
    if (missing.length) throw new Error(`not seen: ${missing.join('; ')}`);
    message = 'CHECK-PACK-LAB ok';
    exitCode = 0;
  } catch (err) {
    message = `CHECK-PACK-LAB FAIL: ${err.message ?? err}`;
  } finally {
    try {
      cdp?.ws.close();
    } catch {
      /* ignore */
    }
    killChrome(chrome);
    killVite(vite);
    await sleep(1000);
  }
  console.log(`uncaught exceptions (${exceptions.length}):`);
  for (const e of exceptions) console.log(`  - ${e}`);
  if (exitCode === 0 && exceptions.length > 0) {
    message = `CHECK-PACK-LAB FAIL: ${exceptions.length} uncaught page exception(s)`;
    exitCode = 1;
  }
  console.log(message);
  process.exit(exitCode);
}

main();
