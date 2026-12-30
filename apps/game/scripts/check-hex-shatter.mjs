#!/usr/bin/env node
/**
 * Self-check for the Hexagon shatter kinds (`node scripts/check-hex-shatter.mjs` from apps/game).
 *
 * Static: each new kind has a SHATTER_COLLIDER id, a SHATTER_PROP_SPECS entry on that collider, a
 * destructible scale-table row with hp > 0, shipped intact and chunk files, and a clear slot in the
 * destruction layout (appended after the existing shatter ids, which stay put).
 * Headless (one browser, run after the static part): breaks each new prop through the DEV hook
 * `__labProps.hitNearest`, sees its live count drop and chunk instances appear, then resets with
 * Backspace (the lab's own keydown path) and sees the live count return.
 * Last line: CHECK-HEX-SHATTER ok | FAIL.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { Cdp, connectPage, freePort, killChrome, killVite, launchChrome, sleep, startVite, waitHttp } from './lib/cdp.mjs';

const GAME_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = join(GAME_DIR, 'public');
const WIN_W = 1280;
const WIN_H = 800;

/** The 15 Hexagon kinds, in layout order (the last 15 entries of the destruction shatterProps). */
const HEX_KINDS = [
  'crateABig', 'crateASmall', 'crateBBig', 'crateBSmall', 'crateLongA', 'crateOpen', 'sack', 'pallet',
  'wheelbarrow', 'weaponRack', 'ladder', 'bucketEmpty', 'bucketWater', 'bucketArrows', 'tent',
];
/** Kinds before the Hexagon block: their shatter ids (`shatter:N`) must not move. */
const EXISTING_PREFIX = [
  'crate', 'crate', 'barrelApples', 'farmCrateApple', 'stool', 'chair', 'table', 'stall', 'stallCart', 'wagon',
  'bench', 'bench', 'bucket',
];

const failures = [];
/** Runs one assertion block and records its failure without stopping the run. */
function check(label, fn) {
  try {
    fn();
  } catch (err) {
    failures.push(`${label}: ${err.message ?? err}`);
  }
}

/** Returns the Hexagon placements (kind, x, z) for the headless pass. */
async function staticChecks() {
  const vite = await createServer({
    server: { middlewareMode: true, ws: false },
    appType: 'custom',
    logLevel: 'error',
  });
  try {
    const { SHATTER_COLLIDER } = await vite.ssrLoadModule('@peak/sim');
    const { SCALE_TABLE } = await vite.ssrLoadModule('@peak/game-config');
    const { LAB_SCENES } = await vite.ssrLoadModule('@peak/scenarios');
    const { SHATTER_PROP_SPECS } = await vite.ssrLoadModule('/src/lab/destruction/placePilotProps.ts');

    const layout = LAB_SCENES.destruction;
    const shatter = layout.shatterProps;
    const kinds = shatter.map((p) => p.kind);
    // Hexagon block sits after the earlier kinds; batch A and B kinds are appended after it.
    const hexStart = EXISTING_PREFIX.length;
    const hexPts = shatter.slice(hexStart, hexStart + HEX_KINDS.length);

    check('existing shatter ids unchanged', () => {
      assert.deepEqual(kinds.slice(0, EXISTING_PREFIX.length), EXISTING_PREFIX);
    });
    check('hexagon kinds follow the earlier kinds', () => {
      assert.deepEqual(kinds.slice(hexStart, hexStart + HEX_KINDS.length), HEX_KINDS);
    });

    for (const kind of HEX_KINDS) {
      check(`${kind} catalog and spec`, () => {
        const colliderId = SHATTER_COLLIDER[kind];
        assert.ok(colliderId, 'no SHATTER_COLLIDER entry');
        const spec = SHATTER_PROP_SPECS[kind];
        assert.ok(spec, 'no SHATTER_PROP_SPECS entry');
        assert.equal(spec.colliderId, colliderId, 'spec and catalog name different colliders');
        assert.equal(spec.targetKey, 'propHeight', 'runtime scale target');
        const row = SCALE_TABLE.colliders[colliderId];
        assert.ok(row, `no scale-table row ${colliderId}`);
        assert.equal(row.destructible, true, `${colliderId} not destructible`);
        assert.ok(row.hp > 0, `${colliderId} hp ${row.hp}`);
      });
      check(`${kind} files`, () => {
        const spec = SHATTER_PROP_SPECS[kind];
        assert.ok(existsSync(join(PUBLIC, spec.intactUrl)), `missing ${spec.intactUrl}`);
        const chunksPath = join(PUBLIC, spec.chunksJsonUrl);
        assert.ok(existsSync(chunksPath), `missing ${spec.chunksJsonUrl}`);
        const json = JSON.parse(readFileSync(chunksPath, 'utf8'));
        assert.equal(json.intactAsset, spec.intactUrl, 'chunk set belongs to another intact model');
        assert.ok(json.chunksAsset && existsSync(join(PUBLIC, json.chunksAsset)), `missing chunk GLB ${json.chunksAsset}`);
      });
    }

    check('placements clear', () => {
      const others = [
        ...layout.oaks, ...layout.barrels, ...layout.kegs, ...shatter.slice(0, hexStart), ...shatter.slice(hexStart + HEX_KINDS.length),
        ...layout.walls, ...layout.houses, ...layout.towers, ...layout.mills, ...layout.markets,
        ...layout.wells, ...layout.cannons, ...layout.dummies, ...layout.decor, ...layout.hostiles,
      ];
      const d = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
      for (const p of hexPts) {
        assert.ok(Math.abs(p.z) >= 3, `${p.kind} at z ${p.z} is in the cannon lane`);
        assert.ok(d(p, layout.hero) >= 10, `${p.kind} too close to the hero start`);
        for (const o of others) assert.ok(d(p, o) >= 3, `${p.kind} at (${p.x},${p.z}) within 3 m of (${o.x},${o.z})`);
      }
      for (let i = 0; i < hexPts.length; i += 1) {
        for (let j = i + 1; j < hexPts.length; j += 1) {
          assert.ok(d(hexPts[i], hexPts[j]) >= 3.5, `new props ${i} and ${j} overlap`);
        }
      }
    });

    return hexPts;
  } finally {
    await vite.close();
  }
}

/** Breaks and resets each point in one browser; returns nothing, pushes to `failures`. */
async function headlessChecks(points) {
  const viteHttp = await freePort();
  const chromeDebug = await freePort();
  const vite = startVite(GAME_DIR, viteHttp);
  const { proc: chrome, profile } = launchChrome({ port: chromeDebug, winW: WIN_W, winH: WIN_H });
  const problems = [];
  /** @type {Cdp | undefined} */
  let cdp;
  try {
    const url = `http://localhost:${viteHttp}/lab.html?scene=destruction`;
    await waitHttp(url, 90000, (t) => t.length > 0);
    cdp = await connectPage(chromeDebug);
    cdp.on((m) => {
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
    // Capture the scene: three r187 dispatches 'observe' for each new Scene when __THREE_DEVTOOLS__ exists.
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
      source: 'window.__THREE_DEVTOOLS__ = { dispatchEvent(e) { const o = e.detail; if (o && o.isScene && !window.__scene) window.__scene = o; } };',
    });
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: WIN_W, height: WIN_H, deviceScaleFactor: 1, mobile: false });
    await cdp.send('Page.navigate', { url });

    const evalJs = async (expression, awaitPromise = false) => {
      const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.text ?? 'eval failed');
      return r.result.value;
    };
    const ready = '!!window.__labProps && !!window.__scene';
    const t0 = Date.now();
    while (Date.now() - t0 < 60000 && !(await evalJs(ready))) await sleep(500);
    if (!(await evalJs(ready))) throw new Error('lab did not boot (no __labProps or scene)');
    await sleep(2000);

    // Chunk census: visible instances in batched debris, plus loose visible meshes.
    const census = '(() => { let batched = 0; let meshes = 0; window.__scene.traverse((o) => {'
      + ' if (o.isBatchedMesh) { for (let i = 0; i < o.instanceCount; i += 1) if (o.getVisibleAt(i)) batched += 1; }'
      + ' else if (o.isMesh && o.visible) meshes += 1; }); return batched + meshes; })()';

    const baseline = await evalJs('window.__labProps.alive()');
    for (const p of points) {
      const label = `${p.kind} (${p.x},${p.z})`;
      const before = await evalJs('window.__labProps.alive()');
      const chunksBefore = await evalJs(census);
      const hit = await evalJs(`window.__labProps.hitNearest(${p.x}, ${p.z}, 9999)`);
      await sleep(700);
      const after = await evalJs('window.__labProps.alive()');
      const chunksAfter = await evalJs(census);
      check(`${label} break`, () => {
        assert.ok(hit && hit.hit && hit.killed, `hit ${JSON.stringify(hit)}`);
        assert.ok(hit.dist < 0.5, `hit landed ${hit.dist.toFixed(2)} m from the prop`);
        assert.equal(after, before - 1, `live ${before} -> ${after}`);
        assert.ok(chunksAfter > chunksBefore, `no chunks spawned (${chunksBefore} -> ${chunksAfter})`);
      });
      // Backspace is the lab's own reset key; it restores every breakable, so the live count goes back to baseline.
      await evalJs("window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Backspace' }))");
      await sleep(900);
      const restored = await evalJs('window.__labProps.alive()');
      check(`${label} reset`, () => {
        assert.equal(restored, baseline, `live after reset ${restored}, want ${baseline}`);
      });
    }
    console.log(`headless: broke and reset ${points.length} Hexagon props, ${problems.length} console problems`);
  } finally {
    try {
      cdp?.ws.close();
    } catch {
      /* already closed */
    }
    killChrome(chrome);
    killVite(vite);
    await sleep(800);
    try {
      (await import('node:fs')).rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
    } catch {
      /* browser still flushing the profile */
    }
  }
  if (problems.length) failures.push(`console/exceptions: ${problems.slice(0, 5).join(' | ')}`);
}

async function main() {
  const points = await staticChecks();
  await headlessChecks(points);
  if (failures.length) {
    for (const f of failures) console.error(`  - ${f}`);
    console.log('CHECK-HEX-SHATTER FAIL');
    process.exit(1);
  }
  console.log('CHECK-HEX-SHATTER ok');
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  console.log(`CHECK-HEX-SHATTER FAIL: ${err.message ?? err}`);
  process.exit(1);
});
