#!/usr/bin/env node
/**
 * Fight parity (dev only): the same scripted fight in the lab and in the strip. The hero is healed and
 * placed one step in front of the first live hostile, facing it; then F is tapped for FIGHT_MS. Records
 * the target's hits, damage dealt and time to the first hit. Passes when both worlds land hits on the
 * target, and when the same archetype takes the same damage per hit in both worlds.
 * Uses one headless browser at a time, runs the two pages in turn, and stops what it started.
 * Usage: node scripts/check-fight-parity.mjs   Last line: CHECK-FIGHT-PARITY ok | FAIL.
 */
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Cdp, connectPage, freePort, killChrome, killVite, launchChrome, sleep, startVite, waitHttp } from './lib/cdp.mjs';

const GAME_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const FIGHT_MS = 20000;
const TAP_EVERY_MS = 1200;
const WORLDS = [
  { name: 'lab', path: '/lab.html', probe: '__labPack' },
  { name: 'strip', path: '/strip.html?mission=odesa', probe: '__stripPack' },
];

/** @type {Cdp} */
let cdp;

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

async function waitProbe(probe, timeoutMs) {
  const t0 = Date.now();
  while (!(await evalJs(`!!window.${probe}`).catch(() => false))) {
    if (Date.now() - t0 > timeoutMs) throw new Error(`${probe} did not appear`);
    await sleep(250);
  }
  // A fresh Vite server can re-optimise deps and reload the page once: let the probe settle first.
  await sleep(3000);
  while (!(await evalJs(`!!window.${probe}`).catch(() => false))) {
    if (Date.now() - t0 > timeoutMs) throw new Error(`${probe} did not settle`);
    await sleep(250);
  }
}

/** Runs the fight in the page that is loaded; returns the measured numbers. */
async function fight(probe) {
  await evalJs('document.querySelector("canvas")?.focus(), 1');
  // Frame counter: the sim clamps each frame's step to 0.1 s, so frames are the fair clock on a slow renderer.
  await evalJs(`(() => { if (!window.__fightFrames) { window.__fightFrames = 0; const f = () => { window.__fightFrames++; requestAnimationFrame(f); }; requestAnimationFrame(f); } return true; })()`);
  const first = await evalJs(`(() => { const p = window.${probe}; p.heal(); return p.foes().find((f) => f.alive); })()`);
  if (!first) throw new Error('no live hostile to fight');
  // Facing +z (yaw 0), one metre-and-a-half short of the target on its near side.
  await evalJs(`window.${probe}.place(${first.x}, ${first.z - 1.6}, 0), 1`);
  await sleep(800);
  // Same pre-fight state in both worlds: the hero stands in front until the target has noticed it (alert), or 15 s.
  const idx = await evalJs(`(() => { const p = window.${probe}; return p.foes().findIndex((f) => f.alive && f.archetype === ${JSON.stringify(first.archetype)} && Math.hypot(f.x - ${first.x}, f.z - ${first.z}) < 0.01); })()`);
  const noticeStart = await evalJs('window.__fightFrames');
  let noticeFrames = 0;
  for (let t = Date.now(); Date.now() - t < 15000; ) {
    const ph = await evalJs(`window.${probe}.foes()[${idx}]?.phase ?? null`).catch(() => null);
    if (ph && ph !== 'duty') break;
    await sleep(200);
  }
  noticeFrames = (await evalJs('window.__fightFrames')) - noticeStart;

  const target = { archetype: first.archetype, startHp: first.hp, hp: first.hp, hits: 0, firstHitMs: null, minHp: first.hp };
  // Damage per hit, grouped by the hero's live move (F rolls a kick or a sword string).
  const byMove = {};
  let heroHitsTaken = 0;
  let lastHeroHp = null;
  const t0 = Date.now();
  const frames0 = await evalJs('window.__fightFrames');
  let lastTap = 0;
  const trace = [];
  let lastTrace = 0;
  while (Date.now() - t0 < FIGHT_MS) {
    // One eval: heal, then read the hero and the target (nearest live foe of the same archetype with the start position).
    const snap = await evalJs(
      `(() => { const p = window.${probe}; if (!p) return null; p.heal(); return { hero: p.hero(), foes: p.foes(), frames: window.__fightFrames }; })()`,
    ).catch(() => null);
    if (!snap) {
      await sleep(250);
      continue;
    }
    const { hero, foes, frames } = snap;
    if (lastHeroHp !== null && hero.hp < lastHeroHp) heroHitsTaken += 1;
    lastHeroHp = hero.hp;
    // The target is the foe that started nearest the placed hero; track it by archetype and distance from its last spot.
    let best = null;
    let bestD = Infinity;
    for (const f of foes) {
      if (f.archetype !== target.archetype) continue;
      const d = Math.hypot(f.x - target.lastX, f.z - target.lastZ);
      if (target.lastX === undefined) {
        const dd = Math.hypot(f.x - first.x, f.z - first.z);
        if (dd < bestD) {
          bestD = dd;
          best = f;
        }
      } else if (d < bestD) {
        bestD = d;
        best = f;
      }
    }
    if (best && Date.now() - lastTrace > 1000) {
      lastTrace = Date.now();
      trace.push(`${Date.now() - t0}ms ${best.phase} d=${Math.hypot(best.x - hero.x, best.z - hero.z).toFixed(1)} hp=${best.hp} move=${hero.move} yaw=${hero.yaw.toFixed(2)} hy=${hero.y.toFixed(2)}`);
    }
    if (best) {
      target.lastX = best.x;
      target.lastZ = best.z;
      if (best.hp < target.hp) {
        const key = hero.move ?? 'none';
        byMove[key] ??= { hits: 0, dealt: 0 };
        byMove[key].hits += 1;
        byMove[key].dealt += target.hp - best.hp;
        target.hits += 1;
        if (target.firstHitMs === null) {
          target.firstHitMs = Date.now() - t0;
          target.firstHitFrames = frames - frames0;
        }
      }
      target.hp = best.hp;
      target.minHp = Math.min(target.minHp, best.hp);
      if (!best.alive) break;
    }
    if (Date.now() - lastTap > TAP_EVERY_MS) {
      await tapKey('KeyF', 70, 70);
      lastTap = Date.now();
    }
    await sleep(60);
  }
  const dealt = target.startHp - target.minHp;
  for (const k of Object.keys(byMove)) byMove[k].perHit = +(byMove[k].dealt / byMove[k].hits).toFixed(2);
  return {
    archetype: target.archetype,
    startPhase: first.phase,
    noticeFrames,
    trace,
    hits: target.hits,
    dealt: +dealt.toFixed(2),
    byMove,
    firstHitMs: target.firstHitMs,
    firstHitFrames: target.firstHitFrames ?? null,
    frames: (await evalJs('window.__fightFrames')) - frames0,
    heroHitsTaken,
  };
}

async function main() {
  const viteHttp = await freePort();
  const chromeDebug = await freePort();
  const vite = startVite(GAME_DIR, viteHttp);
  const { proc: chrome } = launchChrome({ port: chromeDebug, winW: 1280, winH: 800 });
  const base = `http://localhost:${viteHttp}`;
  const results = {};
  let message = 'CHECK-FIGHT-PARITY FAIL: unknown';
  let exitCode = 1;
  try {
    await waitHttp(`${base}/`, 90000, (t) => t.length > 0);
    cdp = await connectPage(chromeDebug);
    const exceptions = [];
    cdp.on((m) => {
      if (m.method === 'Runtime.exceptionThrown') {
        const d = m.params.exceptionDetails;
        exceptions.push(d.exception?.description ?? d.text ?? 'exception');
      }
    });
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
    for (const world of WORLDS) {
      await cdp.send('Page.navigate', { url: `${base}${world.path}` });
      await waitProbe(world.probe, 120000);
      results[world.name] = await fight(world.probe);
      console.log(`${world.name}: ${JSON.stringify(results[world.name])}`);
    }
    const [lab, strip] = [results.lab, results.strip];
    const landed = lab.hits > 0 && strip.hits > 0;
    const sameArchetype = lab.archetype === strip.archetype;
    // Per-hit damage must match for each move both worlds used on the same archetype.
    const common = Object.keys(lab.byMove).filter((k) => k !== 'none' && strip.byMove[k]);
    const mismatch = sameArchetype
      ? common.filter((k) => Math.abs(lab.byMove[k].perHit - strip.byMove[k].perHit) > Math.max(0.5, lab.byMove[k].perHit * 0.25))
      : [];
    const perHitMatch = mismatch.length === 0;
    if (exceptions.length) message = `CHECK-FIGHT-PARITY FAIL: page exceptions: ${exceptions.slice(0, 3).join(' | ')}`;
    else if (!landed) message = 'CHECK-FIGHT-PARITY FAIL: a world landed no hits on its target';
    else if (!perHitMatch) message = `CHECK-FIGHT-PARITY FAIL: ${lab.archetype} per-hit damage differs on ${mismatch.join(', ')} (lab ${JSON.stringify(lab.byMove)}, strip ${JSON.stringify(strip.byMove)})`;
    else {
      message = `CHECK-FIGHT-PARITY ok (lab ${lab.archetype} hits ${lab.hits}; strip ${strip.archetype} hits ${strip.hits}; compared moves: ${common.join(', ') || 'none'})`;
      exitCode = 0;
    }
  } catch (err) {
    message = `CHECK-FIGHT-PARITY FAIL: ${err.message}`;
  } finally {
    killChrome(chrome);
    killVite(vite);
    console.log(message);
    process.exitCode = exitCode;
  }
}

main();
