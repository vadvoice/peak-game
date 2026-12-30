#!/usr/bin/env node
/**
 * Headless check: the strip castle builds in the live game (dev only). One browser run, no hero moves.
 *
 * Boots /strip.html, waits for the `__castle` DEV read-out and the castle's breakable houses, then checks:
 * no page exceptions; piece counts match the layout; the moat bed is carved below the platform; the gate's
 * causeway is flat and dry; the keep terrace is raised; the platform is flat under the village.
 * Last line: CHECK-CASTLE-STRIP ok | FAIL.
 * Usage: node scripts/check-castle-strip.mjs
 */
import { rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Cdp, connectPage, freePort, killChrome, killVite, launchChrome, sleep, startVite, waitHttp } from './lib/cdp.mjs';

const GAME_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const CX = -36;
const CZ = -4;
const MOAT_R = 27;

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
      if (await evalJs('!!window.__castle && (window.__breakableHouses?.length ?? 0) >= window.__castle.houses')) break;
      await sleep(500);
    }
    await sleep(500);

    const castle = await evalJs('window.__castle ? { walls: window.__castle.walls, towers: window.__castle.towers, houses: window.__castle.houses, labPieces: window.__castle.labPieces, elements: window.__castle.elements } : null');
    if (!castle) failures.push('castle never built (no __castle read-out)');
    else {
      if (castle.walls < 40) failures.push(`only ${castle.walls} wall segments`);
      if (castle.towers !== 7) failures.push(`${castle.towers} towers (expected 7)`);
      if (castle.labPieces !== 5) failures.push(`${castle.labPieces} lab library pieces (expected 5)`);
      const el = castle.elements ?? {};
      if (el.decor !== 10) failures.push(`${el.decor} decor kinds (expected 10)`);
      if (el.breakables !== 7) failures.push(`${el.breakables} breakable lab structures (expected 7)`);
      if (el.flags !== 5) failures.push(`${el.flags} flags (expected 5)`);
      if (el.cannons !== 2) failures.push(`${el.cannons} cannons (expected 2)`);
      const h = (x, z) => evalJs(`window.__castle.sampleHeight(${x}, ${z})`);
      // Moat ring samples: north of the castle (off the gate, carved) and on the gate line (dry).
      const bed = await h(CX, CZ + MOAT_R);
      const gateRing = await h(CX + MOAT_R, CZ);
      const causeway = await h(CX + 21, CZ);
      const keep = await h(CX, CZ);
      const village = await h(CX - 35, CZ + 10);
      if (!(bed < -1)) failures.push(`moat bed not carved (y=${bed.toFixed(2)})`);
      if (!(gateRing > -0.5)) failures.push(`moat not open at the gate (y=${gateRing.toFixed(2)})`);
      if (!(causeway > -0.5 && causeway < 0.5)) failures.push(`causeway not flat (y=${causeway.toFixed(2)})`);
      if (!(keep > 1)) failures.push(`keep terrace not raised (y=${keep.toFixed(2)})`);
      if (!(Math.abs(village) < 0.8)) failures.push(`village platform not flat (y=${village.toFixed(2)})`);
      console.log(`castle walls=${castle.walls} towers=${castle.towers} lab=${castle.labPieces} houses=${castle.houses}`);
      console.log(`heights: moat=${bed.toFixed(2)} causeway=${causeway.toFixed(2)} keep=${keep.toFixed(2)} village=${village.toFixed(2)}`);
    }
    const houses = await evalJs('window.__breakableHouses?.length ?? 0');
    if (castle && houses < castle.houses) failures.push(`only ${houses} breakable houses (castle has ${castle.houses})`);
    if (exceptions.length) failures.push(`page exceptions: ${exceptions.slice(0, 3).join(' | ')}`);
  } finally {
    killChrome(chrome);
    killVite(vite);
    rmSync(profile, { recursive: true, force: true });
  }
  if (failures.length) {
    console.log(`CHECK-CASTLE-STRIP FAIL\n - ${failures.join('\n - ')}`);
    process.exitCode = 1;
  } else {
    console.log('CHECK-CASTLE-STRIP ok');
  }
}

main().catch((err) => {
  console.error(err);
  console.log('CHECK-CASTLE-STRIP FAIL');
  process.exitCode = 1;
});
