#!/usr/bin/env node
/**
 * Headless playthrough: the strip's hub cannon fires (dev only). Real key presses over CDP; state from the DEV
 * hook `__stripCannon` (hint, mode, ball, loaded). The hero is placed by `__stripPlace` at the ball pile, a tap
 * picks a ball, the hero is walked (placed) to a reach point of the cannon where the hint is a hold, E is held
 * to load, tapped to aim, held until the fuse lights, and the shot clears `loaded`.
 * Last line: CHECK-STRIP-CANNON-FIRE ok | FAIL.
 * Usage: node scripts/check-strip-cannon-fire.mjs
 */
import { rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Cdp, connectPage, freePort, killChrome, killVite, launchChrome, sleep, startVite, waitHttp } from './lib/cdp.mjs';

const GAME_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const KEY = { KeyE: 'e' };
const VK = { KeyE: 69 };
/** @type {Cdp} */
let cdp;

async function evalJs(expression) {
  const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true });
  if (r.exceptionDetails) throw new Error(`${expression.slice(0, 60)} -> ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`);
  return r.result.value;
}
async function keyDown(code) {
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', code, key: KEY[code], windowsVirtualKeyCode: VK[code], nativeVirtualKeyCode: VK[code] });
}
async function keyUp(code) {
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', code, key: KEY[code], windowsVirtualKeyCode: VK[code], nativeVirtualKeyCode: VK[code] });
}
const state = () => evalJs('window.__stripCannon()');
const place = (x, z, yaw) => evalJs(`window.__stripPlace(${x}, ${z}, ${yaw})`);

async function waitFor(pred, ms, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const s = await state();
    if (pred(s)) return s;
    await sleep(250);
  }
  throw new Error(`timeout: ${label}`);
}

async function main() {
  const viteHttp = await freePort();
  const chromeDebug = await freePort();
  const vite = startVite(GAME_DIR, viteHttp);
  const { proc: chrome, profile } = launchChrome({ port: chromeDebug, winW: 1280, winH: 800 });
  const failures = [];
  const log = [];
  try {
    await waitHttp(`http://localhost:${viteHttp}/strip.html`, 90000, (t) => t.length > 0);
    cdp = await connectPage(chromeDebug);
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');
    await cdp.send('Page.navigate', { url: `http://localhost:${viteHttp}/strip.html?mission=odesa` });
    const t0 = Date.now();
    while (Date.now() - t0 < 120000) {
      if (await evalJs('!!window.__stripCannon')) break;
      await sleep(500);
    }
    await sleep(1500);
    log.push(`typeof hook=${await evalJs('typeof window.__stripCannon')}`);
    const cannon = (await state()).cannons[0];
    const pile = cannon.pile;

    // 1. Pick a ball at the pile: the first spot around the pile whose hint is up, then tap E.
    const reach = async (cx, cz, radii, want) => {
      for (const r of radii) {
        for (let k = 0; k < 8; k += 1) {
          const a = (k * Math.PI) / 4;
          const x = cx + Math.sin(a) * r;
          const z = cz + Math.cos(a) * r;
          await place(x, z, a + Math.PI);
          await sleep(500);
          const s = await state();
          if (s.hint && (!want || want(s))) return { x, z, hint: s.hint };
        }
      }
      return null;
    };
    const atPile = await reach(pile.x, pile.z, [0.8, 1.4, 2.0, 2.6], null);
    log.push(`pile reach ${atPile ? `(${atPile.x.toFixed(2)}, ${atPile.z.toFixed(2)})` : 'none'}`);
    if (!atPile) failures.push('no reach point at the ball pile');
    else {
      await keyDown('KeyE');
      await sleep(120);
      await keyUp('KeyE');
    }
    const carried = await waitFor((s) => s.ball === true, 8000, 'ball picked').catch(() => null);
    if (!carried) failures.push('ball was not picked up at the pile');

    // 2. Walk to a load reach point: a spot around the cannon where the hint is a hold (carrying the ball).
    const c = cannon;
    const loadSpot = await reach(c.x, c.z, [2.2, 2.8, 3.4], (s) => s.hint.hold);
    const loadAt = loadSpot;
    if (!loadAt) {
      failures.push('no reach point around the cannon shows a load hold');
    } else {
      log.push(`load at (${loadAt.x.toFixed(2)}, ${loadAt.z.toFixed(2)})`);
      // 3. Load: hold E until loaded.
      await keyDown('KeyE');
      const loaded = await waitFor((s) => s.cannons[0].loaded, 20000, 'loaded').catch(() => null);
      await keyUp('KeyE');
      if (!loaded) failures.push('cannon did not load while E was held');
      else {
        // 4. Aim: tap E, then hold until the fuse lights; the shot clears loaded.
        await keyDown('KeyE');
        await sleep(90);
        await keyUp('KeyE');
        const aiming = await waitFor((s) => s.mode === 'aim', 8000, 'aim').catch(() => null);
        if (!aiming) failures.push('tap E did not enter aim');
        else {
          await keyDown('KeyE');
          const fuse = await waitFor((s) => s.mode === 'fuse', 20000, 'fuse').catch(() => null);
          await keyUp('KeyE');
          if (!fuse) failures.push('hold E did not light the fuse');
          const shot = await waitFor((s) => !s.cannons[0].loaded, 15000, 'shot').catch(() => null);
          if (!shot) failures.push('the shot did not fire (loaded never cleared)');
          else log.push(`shot fired, mode=${shot.mode}`);
        }
      }
    }
  } finally {
    killChrome(chrome);
    killVite(vite);
    rmSync(profile, { recursive: true, force: true });
  }
  console.log(log.join('\n'));
  if (failures.length) {
    console.log(`CHECK-STRIP-CANNON-FIRE FAIL\n - ${failures.join('\n - ')}`);
    process.exitCode = 1;
  } else {
    console.log('CHECK-STRIP-CANNON-FIRE ok');
  }
}

main().catch((err) => {
  console.error(err);
  console.log('CHECK-STRIP-CANNON-FIRE FAIL');
  process.exitCode = 1;
});
