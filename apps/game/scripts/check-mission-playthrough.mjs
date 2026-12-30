#!/usr/bin/env node
/**
 * Scripted playthrough of the generated mission (`node scripts/check-mission-playthrough.mjs` from apps/game).
 *
 * Loads /world.html?mission=wild-field&seed=2. The hero starts at the mission start and walks to each fort garrison
 * hostile with the real movement keys (WASD, steered from the live hero and camera positions), swings the sword with
 * a real F key press (melee), and only falls back to the test read-out `__labProps.hitHostile` when the swings do not land.
 * Records hero HP, console errors, and screenshots at start, at the fort and at the win.
 * Last line: CHECK-MISSION-PLAYTHROUGH ok | FAIL.
 */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { connectPage, freePort, killChrome, launchChrome, sleep, waitHttp } from './lib/cdp.mjs';

const GAME_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const WIN_W = 1280;
const WIN_H = 800;
const TEMPLATE = 'wild-field';
const SEED = Number(process.env.MISSION_SEED ?? 2); // env override for multi-seed runs
const WIN_TEXT = 'Signal answered';
const STOP_DIST = 1.5; // metres from the target when the walk stops; inside MELEE_DIST so the swing starts
const MELEE_DIST = 1.9; // closer than this, the hero stops and swings
const SWING_MAX = 24;
const WALK_MAX_MS = 60000;
const TICK_MS = 150;
const KEYS = {
  w: { code: 'KeyW', vk: 87 },
  a: { code: 'KeyA', vk: 65 },
  s: { code: 'KeyS', vk: 83 },
  d: { code: 'KeyD', vk: 68 },
  ' ': { code: 'Space', vk: 32 },
  f: { code: 'KeyF', vk: 70 },
};

/** Start point and the fort garrison hostile positions, from the same spec the page generates. */
async function missionPlan() {
  const vite = await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom', logLevel: 'error' });
  try {
    const { generateMapSpec } = await vite.ssrLoadModule('@peak/scenarios');
    const { fortGarrisonIndexes } = await vite.ssrLoadModule('/src/mission/objectives/holdGate.ts');
    const spec = generateMapSpec(TEMPLATE, SEED, () => {});
    const fort = fortGarrisonIndexes(spec).map((i) => ({ index: i, x: spec.garrison[i].x, z: spec.garrison[i].z }));
    // The yard is walled: the gate on the south face is the way in, a straight line from outside hits the palisade.
    const gate = spec.objective.gate;
    return { start: { x: spec.start.x, z: spec.start.z }, fort, gate: { x: gate.x, z: gate.z + 2 } };
  } finally {
    await vite.close();
  }
}

/** Full-page navigations seen during the run (a reload restarts the boot hooks). */
const navLog = [];

const norm = (v) => {
  const l = Math.hypot(v.x, v.z) || 1;
  return { x: v.x / l, z: v.z / l };
};
const dot = (a, b) => a.x * b.x + a.z * b.z;

async function run(plan) {
  const viteHttp = await freePort();
  const chromeDebug = await freePort();
  // No file watcher and no HMR: other edits in the tree would reload the page mid-run and drop the boot hooks.
  const vite = await createServer({
    root: GAME_DIR,
    server: { port: viteHttp, strictPort: true, hmr: false, watch: null },
    appType: 'spa',
    logLevel: 'error',
  });
  await vite.listen();
  const { proc: chrome, profile } = launchChrome({ port: chromeDebug, winW: WIN_W, winH: WIN_H });
  // MISSION_SHOTS keeps the screenshots in a folder you name (for review); default is a temp folder.
  const shots = process.env.MISSION_SHOTS ?? mkdtempSync(join(tmpdir(), 'mission-playthrough-'));
  if (process.env.MISSION_SHOTS) mkdirSync(shots, { recursive: true });
  const problems = [];
  const t0 = Date.now();
  const report = { swings: 0, sword: 0, fallback: 0, stuck: 0, stuckLog: [], unreachable: [], minHp: Infinity, targets: [], moves: {} };
  const held = new Set();
  /** @type {import('./lib/cdp.mjs').Cdp | undefined} */
  let cdp;
  try {
    const url = `http://localhost:${viteHttp}/world.html?mission=${TEMPLATE}&seed=${SEED}`;
    await waitHttp(url, 90000, (t) => t.length > 0);
    cdp = await connectPage(chromeDebug);
    cdp.on((m) => {
      if (m.method === 'Page.frameNavigated' && !m.params.frame.parentId) navLog.push(`${((Date.now() - t0) / 1000).toFixed(1)}s ${m.params.frame.url}`);
      if (m.method === 'Runtime.exceptionThrown') {
        const d = m.params.exceptionDetails;
        problems.push(d.exception?.description ?? d.text ?? 'exception');
      }
      if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
        problems.push(`console.error: ${m.params.args?.[0]?.value ?? m.params.args?.[0]?.description ?? ''}`);
      }
    });
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: WIN_W, height: WIN_H, deviceScaleFactor: 1, mobile: false });
    await cdp.send('Page.navigate', { url });

    const evalJs = async (expression) => {
      const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: false });
      if (r.exceptionDetails) throw new Error(`${expression.slice(0, 60)}: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text ?? 'eval failed'}`);
      return r.result.value;
    };
    const hero = () => evalJs('window.__labHero.pos()');
    const cam = () => evalJs('window.__labHero.cam()');
    const alive = () => evalJs('window.__labProps.alive()');
    const hasWin = () => evalJs(`document.body.innerText.includes(${JSON.stringify(WIN_TEXT)})`);
    const shot = async (name) => {
      const r = await cdp.send('Page.captureScreenshot', { format: 'png' });
      const path = join(shots, `${name}.png`);
      writeFileSync(path, Buffer.from(r.data, 'base64'));
      return path;
    };
    /** HP from the HUD; a missing readout is reported, not failed. */
    const checkHp = async () => {
      const v = Number.parseFloat(await evalJs(`document.querySelector('.hp-current')?.textContent ?? ''`));
      if (!Number.isFinite(v)) return;
      report.minHp = Math.min(report.minHp, v);
      if (v <= 0) throw new Error('hero died during the playthrough');
    };

    const key = (type, k) =>
      cdp.send('Input.dispatchKeyEvent', {
        type,
        key: k,
        code: KEYS[k].code,
        windowsVirtualKeyCode: KEYS[k].vk,
        nativeVirtualKeyCode: KEYS[k].vk,
      });
    const setKeys = async (want) => {
      for (const k of [...held]) if (!want.has(k)) (await key('keyUp', k), held.delete(k));
      for (const k of want) if (!held.has(k)) (await key('keyDown', k), held.add(k));
    };

    const t1 = Date.now();
    while (Date.now() - t1 < 60000 && !(await evalJs('!!window.__labProps'))) await sleep(500);
    if (!(await evalJs('!!window.__labProps'))) throw new Error('mission did not boot (no __labProps)');
    await sleep(2000);
    const shots0 = await shot('1-start');
    const heroStart = await hero();
    const startDist = Math.hypot(plan.fort[0].x - heroStart.x, plan.fort[0].z - heroStart.z);
    const nearestFort = Math.min(...plan.fort.map((t) => Math.hypot(t.x - heroStart.x, t.z - heroStart.z)));
    const aliveStart = await alive();

    // Calibrate the camera basis: W should move along the camera's forward, D along its right.
    const moveFor = async (k, ms) => {
      const p0 = await hero();
      await setKeys(new Set([k]));
      await sleep(ms);
      await setKeys(new Set());
      await sleep(300);
      const p1 = await hero();
      return { x: p1.x - p0.x, z: p1.z - p0.z };
    };
    const basis = async () => {
      const p = await hero();
      const c = await cam();
      const f = norm({ x: p.x - c.x, z: p.z - c.z });
      return { f, r: { x: -f.z, z: f.x } };
    };
    const b0 = await basis();
    const dW = await moveFor('w', 500);
    const dD = await moveFor('d', 500);
    const sW = Math.sign(dot(norm(dW), b0.f)) || 1;
    const sD = Math.sign(dot(norm(dD), b0.r)) || 1;
    const keysFor = (v, F, R, th = 0.35) => {
      const k = new Set();
      const a = dot(v, F);
      const b = dot(v, R);
      if (a > th) k.add('w');
      if (a < -th) k.add('s');
      if (b > th) k.add('d');
      if (b < -th) k.add('a');
      return k;
    };
    const steerKeys = async (target) => {
      const p = await hero();
      const { f, r } = await basis();
      const F = { x: sW * f.x, z: sW * f.z };
      const R = { x: sD * r.x, z: sD * r.z };
      const d = { x: target.x - p.x, z: target.z - p.z };
      return { p, dist: Math.hypot(d.x, d.z), keys: keysFor(norm(d), F, R), F, R };
    };

    /** Walk to a target with the real keys. Stuck (under 0.5 m in 2.4 s) gets a jump and a sidestep. */
    const walkTo = async (target) => {
      const deadline = Date.now() + WALK_MAX_MS;
      let hist = [];
      let stuck = 0;
      while (Date.now() < deadline) {
        // A kill elsewhere (a swing can clip two hostiles) can win the mission and leave the page.
        if (await hasWin()) return { ok: true, dist: 0, stuck };
        const s = await steerKeys(target);
        if (s.dist <= STOP_DIST) {
          await setKeys(new Set());
          return { ok: true, dist: s.dist, stuck };
        }
        await checkHp();
        const now = Date.now();
        hist.push({ t: now, x: s.p.x, z: s.p.z });
        hist = hist.filter((h) => now - h.t < 2500);
        const moved = Math.hypot(s.p.x - hist[0].x, s.p.z - hist[0].z);
        if (now - hist[0].t >= 2400 && moved < 0.5) {
          stuck++;
          report.stuck++;
          // Log what the hero's last sweep touched: the blocker, not just the stall.
          const contacts = await evalJs('window.__labHero.contacts()');
          const near = await evalJs(`window.__labHero.nearby(${s.p.x}, ${s.p.z}, 3)`);
          report.stuckLog.push({ at: [+s.p.x.toFixed(2), +s.p.z.toFixed(2)], target: [target.x, target.z], contacts: contacts.slice(0, 4).map((c) => ({ ...c, x: +c.x.toFixed(2), y: +c.y.toFixed(2), z: +c.z.toFixed(2) })), near });
          hist = [];
          await setKeys(new Set());
          await key('keyDown', ' ');
          await sleep(80);
          await key('keyUp', ' ');
          const side = stuck % 2 ? 1 : -1;
          const perp = { x: (-(target.z - s.p.z) / s.dist) * side, z: ((target.x - s.p.x) / s.dist) * side };
          await setKeys(keysFor(perp, s.F, s.R, 0.2));
          await sleep(900);
          continue;
        }
        await setKeys(s.keys);
        await sleep(TICK_MS);
      }
      await setKeys(new Set());
      return { ok: false, dist: (await steerKeys(target)).dist, stuck };
    };

    // F is the melee key: a fresh opener rolls kick or sword 50/50, so press F only when idle (a live kick
    // string would chain kicks). LMB melee needs pointer lock, which headless Chrome refuses.
    const swing = async () => {
      for (let i = 0; i < 40 && (await evalJs('window.__labHero.move()')) !== null; i++) await sleep(100);
      await key('keyDown', 'f');
      await sleep(60);
      await key('keyUp', 'f');
      report.moves = report.moves ?? {};
      await sleep(40);
      const m = await evalJs('window.__labHero.move()');
      report.moves[m ?? 'idle'] = (report.moves[m ?? 'idle'] ?? 0) + 1;
    };

    let fortShot;
    const remaining = [...plan.fort];
    let won = false;
    while (remaining.length > 0 && !won) {
      // Nearest remaining fort hostile first.
      const p = await hero();
      remaining.sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
      const t = remaining.shift();
      const tStart = Date.now();
      // Through the gate first while outside the yard, then the garrison post inside it.
      let gateWalk = null;
      if (p.z < plan.gate.z) gateWalk = await walkTo(plan.gate);
      const walk = await walkTo(t);
      if (!fortShot) fortShot = await shot('2-fort');
      if (!walk.ok) {
        report.unreachable.push({ index: t.index, dist: walk.dist.toFixed(1) });
      }
      let swings = 0;
      // A drop in the live target count is taken as the sword landing (it can also count a prop; the win line is the real check).
      let landed = false;
      if (walk.ok) {
        for (let n = 0; n < SWING_MAX && !landed && !(await hasWin()); n++) {
          const s = await steerKeys(t);
          if (s.dist > MELEE_DIST) {
            await setKeys(s.keys);
            await sleep(TICK_MS);
            continue;
          }
          // First target: no stick, so the swing itself turns the hero to the nearest hostile in reach.
          // Later targets keep the stick toward the target.
          await setKeys(report.targets.length === 0 ? new Set() : s.keys);

          await swing();
          swings++;
          report.swings++;
          await sleep(550);
          await checkHp();
          // The target's own alive flag: a count of all combat targets can drop for another body.
          landed = !(await evalJs('window.__labProps.hostileHp()'))[t.index]?.alive;
        }
      }
      // Sword did not land within the budget: the test read-out finishes the hostile (counted as fallback).
      let method = 'sword';
      if (!landed) {
        method = 'hitHostile';
        const hit = await evalJs(`window.__labProps.hitHostile(${t.index}, 9999)`);
        if (!hit?.hit) report.targets.push({ index: t.index, note: `hitHostile no hit ${JSON.stringify(hit)}` });
      }
      // The first target must fall to the sword itself (no read-out).
      if (report.targets.length === 0 && method !== 'sword') {
        console.log(`first target diag: gateWalk ${JSON.stringify(gateWalk)} hero ${JSON.stringify(await hero())} walkOk ${walk.ok} dist ${walk.dist.toFixed(2)} swings ${swings} stuckLog ${JSON.stringify(report.stuckLog.slice(-3))}`);
      }
      if (report.targets.length === 0) assert.equal(method, 'sword', 'first fort hostile was not killed by F');
      if (method === 'sword') report.sword++;
      else report.fallback++;
      report.targets.push({ index: t.index, method, swings, walkMs: Date.now() - tStart, dist: +walk.dist.toFixed(1), stuck: walk.stuck });
      await sleep(400);
      won = await hasWin();
    }
    // The win line should appear once every fort hostile is down.
    const tWin = Date.now();
    while (Date.now() - tWin < 5000 && !(await hasWin())) await sleep(250);
    won = await hasWin();
    const winShot = won ? await shot('3-win') : null;
    // The win starts a return to the map after a delay, so the page can be gone by now.
    const aliveEnd = await alive().catch(() => 'page left');
    await setKeys(new Set()).catch(() => {});
    if (won) await checkHp().catch(() => {});
    else await checkHp();
    assert.ok(won, `win line did not appear (alive ${aliveStart} -> ${aliveEnd})`);
    return {
      won,
      shots: { start: shots0, fort: fortShot, win: winShot },
      startDist: +startDist.toFixed(1),
      nearestFort: +nearestFort.toFixed(1),
      calib: { sW, sD, dW: +Math.hypot(dW.x, dW.z).toFixed(2), dD: +Math.hypot(dD.x, dD.z).toFixed(2) },
      navs: navLog,
      report,
      secs: ((Date.now() - t0) / 1000).toFixed(1),
      problems,
    };
  } finally {
    try {
      for (const k of [...held]) await key('keyUp', k);
    } catch {
      /* page already gone */
    }
    try {
      cdp?.ws.close();
    } catch {
      /* already closed */
    }
    killChrome(chrome);
    await vite.close();
    await sleep(800);
    try {
      rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
    } catch {
      /* browser still flushing the profile */
    }
  }
}

async function main() {
  const plan = await missionPlan();
  assert.ok(plan.fort.length >= 1, 'no fort garrison');
  const r = await run(plan);
  console.log(`fort hostiles: ${plan.fort.length}; start to nearest fort hostile ${r.nearestFort} m (to first ${r.startDist} m)`);
  console.log(`time: ${r.secs} s; swings ${r.report.swings}; sword kills ${r.report.sword}; hitHostile fallbacks ${r.report.fallback}; stuck ${r.report.stuck}`);
  console.log(`hero min HP ${Number.isFinite(r.report.minHp) ? r.report.minHp : 'n/a (no HUD readout)'}; win line shown ${r.won}`);
  console.log(`calibration: W sign ${r.calib.sW} (moved ${r.calib.dW} m), D sign ${r.calib.sD} (moved ${r.calib.dD} m)`);
  console.log(`shots: ${Object.values(r.shots).filter(Boolean).join(' ')}`);
  if (r.navs.length) console.log(`  - navigations: ${r.navs.join(' | ')}`);
  console.log(`  - F openers by move (move id after press): ${JSON.stringify(r.report.moves)}`);
  for (const t of r.report.targets) console.log(`  - target ${JSON.stringify(t)}`);
  for (const e of r.report.stuckLog) console.log(`  - stuck ${JSON.stringify(e)}`);
  if (r.report.unreachable.length) console.log(`  - unreachable by walking: ${JSON.stringify(r.report.unreachable)}`);
  if (r.problems.length) {
    console.error(`  - console/exceptions: ${r.problems.slice(0, 5).join(' | ')}`);
    console.log('CHECK-MISSION-PLAYTHROUGH FAIL');
    process.exit(1);
  }
  console.log('CHECK-MISSION-PLAYTHROUGH ok');
  process.exit(0);
}
main().catch((err) => {
  console.error(err);
  if (navLog.length) console.error(`navigations: ${navLog.join(' | ')}`);
  console.log(`CHECK-MISSION-PLAYTHROUGH FAIL: ${err.message ?? err}`);
  process.exit(1);
});
