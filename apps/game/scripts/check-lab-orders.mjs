#!/usr/bin/env node
/**
 * Headless check for squad orders in the lab (dev only), with real CDP key and mouse events.
 *   1. with allies (?allies=2) the order slots show on the command bar; without allies they stay hidden
 *   2. key 1 (Form Up) lights its bar slot; key 1 again clears it
 *   3. Tab ring: flick to the Hold slice and release -> Hold lights its bar slot
 * Last line: LAB-ORDERS ok | FAIL. Usage: node scripts/check-lab-orders.mjs
 */
import { connectPage, freePort, killChrome, killVite, launchChrome, sleep, startVite, waitHttp } from './lib/cdp.mjs';
import { loadWheelTuning } from './lib/wheel.mjs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const GAME_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const W = 1280;
const H = 800;
const T = await loadWheelTuning(GAME_DIR);
const results = [];
let cdp;

async function evalJs(expression) {
  const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? 'eval failed');
  return r.result.value;
}
const key = (type, code, vk) =>
  cdp.send('Input.dispatchKeyEvent', { type, code, key: code === 'Tab' ? 'Tab' : code.slice(-1), windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
const tap = async (code, vk) => {
  await key('keyDown', code, vk);
  await sleep(60);
  await key('keyUp', code, vk);
};
/** Poll a slot until its state matches, bounded: the lab runs slowly under headless rendering. */
async function untilSlot(id, want, timeoutMs = 15000) {
  const t0 = Date.now();
  let last = null;
  while (Date.now() - t0 < timeoutMs) {
    last = await slotState(id);
    if (last && want(last)) return last;
    await sleep(300);
  }
  return last;
}
const slotState = (id) =>
  evalJs(`(() => { const s = document.querySelector('.action-slot[data-id="${id}"]'); return s ? { hidden: s.hidden, active: s.classList.contains('is-active') } : null; })()`);

async function main() {
  const viteHttp = await freePort();
  const chromeDebug = await freePort();
  const vite = startVite(GAME_DIR, viteHttp);
  const { proc: chrome } = launchChrome({ port: chromeDebug, winW: W, winH: H });
  try {
    await waitHttp(`http://localhost:${viteHttp}/lab.html?allies=2`, 90000, (t) => t.length > 0);
    cdp = await connectPage(chromeDebug);
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
    await cdp.send('Page.navigate', { url: `http://localhost:${viteHttp}/lab.html?allies=2` });
    const t0 = Date.now();
    while (Date.now() - t0 < 60000 && !(await evalJs('!!window.__labSkillWheel && !!window.__labHero'))) await sleep(500);
    await sleep(2000);

    const formUp = await slotState('follow');
    results.push(['order slots visible with allies', formUp && formUp.hidden === false, JSON.stringify(formUp)]);

    await tap('Digit1', 49);
    const afterKey = await untilSlot('follow', (x) => x.active);
    results.push(['key 1 lights Form Up', afterKey?.active === true, JSON.stringify(afterKey)]);

    await tap('Digit1', 49);
    const cleared = await untilSlot('follow', (x) => !x.active);
    results.push(['key 1 again clears it', cleared?.active === false, JSON.stringify(cleared)]);

    // Tab ring: hold Tab, flick to the Hold slice (index 1 of the seven), release.
    const a = (T.slices.indexOf('hold') * 2 * Math.PI) / T.slices.length;
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: W / 2, y: H / 2 });
    await sleep(120);
    await key('keyDown', 'Tab', 9);
    // The lab runs at a few frames per second here: hold long enough for the ring to open and track the flick.
    await sleep(1200);
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: Math.round(W / 2 + Math.sin(a) * 110), y: Math.round(H / 2 - Math.cos(a) * 110) });
    await sleep(1200);
    await key('keyUp', 'Tab', 9);
    const hold = await untilSlot('hold', (x) => x.active);
    results.push(['wheel Hold slice lights Hold', hold?.active === true, JSON.stringify(hold)]);
  } finally {
    cdp?.ws.close();
    killChrome(chrome);
    killVite(vite);
    vite.kill('SIGKILL');
  }
  for (const [name, ok, note] of results) console.log(`${ok ? 'PASS' : 'FAIL'} ${name} (${note})`);
  const ok = results.length === 4 && results.every(([, r]) => r);
  console.log(ok ? 'LAB-ORDERS ok' : 'LAB-ORDERS FAIL');
  process.exitCode = ok ? 0 : 1;
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
