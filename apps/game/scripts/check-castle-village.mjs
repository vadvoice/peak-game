#!/usr/bin/env node
/**
 * Headless check of the castle village's people in the running lab (dev only): `node scripts/check-castle-village.mjs`.
 *
 * Boots /lab.html and samples the six villagers through the DEV probe (`window.__labPack.villagers()`):
 *   1. Idle: every villager must reach an act (it runs its job loop).
 *   2. Blasts: three noise blasts round the village. A villager that reacts (flee or dash) must have noticed first
 *      (an alert before the first reaction), at least one villager must be scared, and the scares must pick panic acts.
 *   3. No uncaught exception was thrown, and no villager ever stood still on a walk for longer than the watch allows.
 * Last line: CHECK-CASTLE-VILLAGE ok | FAIL. Every process it starts is stopped in `finally`.
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Cdp, connectPage, freePort, launchChrome, sleep, startVite, waitHttp } from './lib/cdp.mjs';

const GAME_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
/**
 * CHECK_RENDERED=1 runs the real frame loop (screenshots included) instead of the sim-time hook. The headless
 * lab only renders at a few fps with focus emulation on, and the frame loop moves villagers at about 0.3x real time.
 */
const RENDERED = process.env.CHECK_RENDERED === '1';
const SHOTS_DIR = '/tmp/castle-village-check';
const WIN_W = RENDERED ? 640 : 1280;
const WIN_H = RENDERED ? 400 : 800;
const IDLE_WALL_MS = 15 * 60 * 1000;
const BLAST_WALL_MS = 10 * 60 * 1000;
const BLAST_EVERY_MS = 8000;
const VILLAGERS = 6;
/** Sim seconds of idle before the blasts: the first work trip from home takes about two minutes. */
const IDLE_SEC = 240;
const BLAST_SEC = 30;
/** Blasts round the village: the plaza, the east crib, the west lumber pile (reach ~12 m each). */
const BLASTS = [
  { x: -6, z: -30 },
  { x: 14, z: -20 },
  { x: -30, z: -20 },
];
/** A walk stuck for longer than this (s) means the watch failed (the enemy's stuck watch gives up at its home time). */
const MAX_STUCK_SEC = 2.5;

const exceptions = [];
/** @type {Cdp} */
let cdp;

async function evalJs(expression, awaitPromise = false) {
  const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise });
  if (r.exceptionDetails) {
    const ex = r.exceptionDetails.exception;
    throw new Error(ex?.description ?? r.exceptionDetails.text ?? 'eval failed');
  }
  return r.result.value;
}

async function main() {
  const viteHttp = await freePort();
  const chromeDebug = await freePort();
  const vite = startVite(GAME_DIR, viteHttp);
  const { proc: chrome, profile } = launchChrome({ port: chromeDebug, winW: WIN_W, winH: WIN_H });

  let message = 'CHECK-CASTLE-VILLAGE FAIL: unknown';
  let exitCode = 1;
  try {
    await waitHttp(`http://localhost:${viteHttp}/lab.html`, 90000, (t) => t.length > 0);
    cdp = await connectPage(chromeDebug);
    cdp.on((m) => {
      if (m.method === 'Runtime.exceptionThrown') {
        const d = m.params.exceptionDetails;
        exceptions.push(d.exception?.description ?? d.text ?? 'exception');
      }
    });
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: WIN_W, height: WIN_H, deviceScaleFactor: 1, mobile: false });
    if (RENDERED) {
      // Without focus emulation a headless page's frame loop runs at about 0.2 fps.
      await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true });
      await cdp.send('Page.bringToFront');
      mkdirSync(SHOTS_DIR, { recursive: true });
    }
    await cdp.send('Page.navigate', { url: `http://localhost:${viteHttp}/lab.html` });

    const t0 = Date.now();
    while (Date.now() - t0 < 60000) {
      if (await evalJs('!!window.__labPack')) break;
      await sleep(500);
    }
    if (!(await evalJs('!!window.__labPack'))) throw new Error('lab boot did not finish (no __labPack)');
    await sleep(2500);

    /** owner -> what the run has seen of that villager. */
    const seen = new Map();
    const record = (v, phase) => {
      let r = seen.get(v.owner);
      if (!r) {
        r = { acts: new Set(), panicActs: new Set(), carried: new Set(), maxStuck: 0, scares: 0, timeline: [], idleStates: new Set() };
        seen.set(v.owner, r);
      }
      if (v.state === 'act') r.acts.add(v.act);
      if (phase === 'idle') r.idleStates.add(v.state);
      if (v.carried) r.carried.add(v.carried);
      if (v.state === 'travel' && v.stuckSec > r.maxStuck) r.maxStuck = v.stuckSec;
      if (r.scares < v.scares) r.scares = v.scares;
      if (v.scares > 0) r.panicActs.add(v.panicAct);
      const last = r.timeline[r.timeline.length - 1];
      if (phase === 'blast' && last !== v.state) r.timeline.push(v.state);
    };
    const sample = async (phase) => {
      const list = await evalJs('window.__labPack.villagers()');
      for (const v of list) record(v, phase);
      return list;
    };

    const allActed = () => seen.size === VILLAGERS && [...seen.values()].every((r) => r.acts.size > 0);
    const shot = async (name) => {
      if (!RENDERED) return;
      const r = await cdp.send('Page.captureScreenshot', { format: 'png' });
      writeFileSync(join(SHOTS_DIR, `${name}.png`), Buffer.from(r.data, 'base64'));
      console.log(`  screenshot ${join(SHOTS_DIR, `${name}.png`)}`);
    };

    // 1. Idle: each villager runs its job loop.
    if (RENDERED) {
      // Real frames: wait on the villagers (wall clock), sampling every quarter second.
      const end = Date.now() + IDLE_WALL_MS;
      while (Date.now() < end && !allActed()) {
        await sample('idle');
        await sleep(250);
      }
      await sample('idle');
      await shot('idle-end');
    } else {
      // Sim time: the DEV hook steps village and physics without rendering.
      for (let s = 0; s < IDLE_SEC; s++) {
        await evalJs('window.__labPack.fastForward(1)');
        await sample('idle');
      }
    }
    const count = (await evalJs('window.__labPack.villagers().length'));
    if (count !== VILLAGERS) throw new Error(`expected ${VILLAGERS} villagers, got ${count}`);
    const noActs = [...seen.entries()].filter(([, r]) => r.acts.size === 0).map(([o]) => o);
    if (noActs.length) {
      const snap = (await evalJs('window.__labPack.villagers()')).map(
        (v) =>
          `${v.owner}:${v.state}/${v.act} at (${v.x.toFixed(1)}, ${v.z.toFixed(1)}) intent (${v.intent.map((n) => n.toFixed(2))}) goal (${v.goal.map((n) => n.toFixed(1))}) timer ${v.timer.toFixed(1)} seat ${v.seat}`,
      );
      throw new Error(`villagers never reached an act: ${noActs.join(', ')} [${snap.join('; ')}]`);
    }

    // 2. Blasts: three in turn, sampling in between.
    const panicSeen = () => new Set([...seen.values()].flatMap((r) => [...r.panicActs]));
    if (RENDERED) {
      // Real frames: blasts every BLAST_EVERY_MS until all three panic acts have been seen (or the wall budget ends).
      const end = Date.now() + BLAST_WALL_MS;
      let fired = 0;
      let lastBlast = -Infinity;
      let shotAfterFirstScare = false;
      while (Date.now() < end && panicSeen().size < 3) {
        if (Date.now() - lastBlast >= BLAST_EVERY_MS) {
          const b = BLASTS[fired++ % BLASTS.length];
          await evalJs(`window.__labPack.noise(${b.x}, ${b.z})`);
          lastBlast = Date.now();
        }
        await sample('blast');
        if (!shotAfterFirstScare && panicSeen().size > 0) {
          shotAfterFirstScare = true;
          await shot('first-scare');
        }
        await sleep(250);
      }
      await shot('blasts-end');
    } else {
      // Sim time: quarter-second steps, since an alert lasts about half a second.
      let next = 0;
      const STEPS_PER_SEC = 4;
      for (let s = 0; s < BLAST_SEC * STEPS_PER_SEC; s++) {
        if (next < BLASTS.length && s >= next * 3 * STEPS_PER_SEC) {
          const b = BLASTS[next++];
          await evalJs(`window.__labPack.noise(${b.x}, ${b.z})`);
        }
        await evalJs('window.__labPack.fastForward(0.25)');
        await sample('blast');
      }
    }

    const scared = [...seen.values()].filter((r) => r.scares > 0);
    if (scared.length === 0) throw new Error('no villager was scared by the blasts');
    for (const r of scared) {
      const firstReact = r.timeline.findIndex((s) => s === 'flee' || s === 'dash');
      const firstAlert = r.timeline.indexOf('alert');
      if (firstReact >= 0 && (firstAlert < 0 || firstAlert > firstReact)) {
        throw new Error(`a villager reacted without noticing first (timeline ${r.timeline.join(' > ')})`);
      }
    }
    const panicActs = new Set(scared.flatMap((r) => [...r.panicActs]));
    if (!panicActs.size) throw new Error('scares picked no panic act');
    const stuck = [...seen.values()].filter((r) => r.maxStuck > MAX_STUCK_SEC);
    if (stuck.length) throw new Error(`a walk stood stuck past ${MAX_STUCK_SEC} s (${stuck.length} villagers)`);
    if (exceptions.length > 0) throw new Error(`uncaught: ${exceptions.slice(0, 3).join(' | ')}`);

    const lines = [...seen.entries()].map(
      ([o, r]) =>
        `  villager ${o}: acts [${[...r.acts].join(', ')}]; idle states [${[...r.idleStates].join(', ')}]; scares ${r.scares}` +
        ` (${[...r.panicActs].join(', ') || 'none'}); carried [${[...r.carried].join(', ') || 'nothing'}]; reaction ${r.timeline.join(' > ') || 'none'}`,
    );
    console.log(lines.join('\n'));
    message = `CHECK-CASTLE-VILLAGE ok (${VILLAGERS} villagers, ${scared.length} scared, acts ${[...panicActs].join('/')})`;
    exitCode = 0;
  } catch (err) {
    message = `CHECK-CASTLE-VILLAGE FAIL: ${err.message ?? err}`;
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
  console.log(message);
  process.exit(exitCode);
}

main();
