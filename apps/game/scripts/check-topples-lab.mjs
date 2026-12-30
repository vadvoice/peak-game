#!/usr/bin/env node
/**
 * Self-check for the lab's topples (gate, target, flags) and palisade run (`node scripts/check-topples-lab.mjs` from apps/game).
 *
 * Static: every topple and fence placement has a scale-table collider row with hp > 0 and a registered
 * breakable id (built the way the co-op server builds them), and sits at least 3 m from every other layout
 * point and from the palisade segments. Toppling props stay off the cannon lane and 10 m from the hero start.
 * Headless (one browser, after the static part): topples each prop and breaks two palisade pieces through the
 * DEV hook `__labProps.hitNearest`, sees the live count drop, then resets with Backspace and sees it return.
 * Last line: CHECK-TOPPLES-LAB ok | FAIL.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { Cdp, connectPage, freePort, killChrome, killVite, launchChrome, sleep, startVite, waitHttp } from './lib/cdp.mjs';

const GAME_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const GRAPH_DIR = join(GAME_DIR, 'public/data/destruction');
const WIN_W = 1280;
const WIN_H = 800;
/** Half the palisade run's length along z in native units (Fence_Sections: posts at z ±2.27). */
const FENCE_HALF_NATIVE_M = 2.31;

const failures = [];
/** Runs one assertion block and records its failure without stopping the run. */
function check(label, fn) {
  try {
    fn();
  } catch (err) {
    failures.push(`${label}: ${err.message ?? err}`);
  }
}

/** Distance from point p to the segment a-b in the xz plane. */
function distToSegment(p, a, b) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.z - (a.z + t * dz));
}

async function staticChecks() {
  const vite = await createServer({
    root: GAME_DIR,
    server: { middlewareMode: true, ws: false },
    appType: 'custom',
    logLevel: 'error',
  });
  try {
    const { buildBreakableCatalog, STRUCTURE_GRAPH, TOPPLE_COLLIDER, PIECE_COLLIDER, breakableId } = await vite.ssrLoadModule('@peak/sim');
    const { SCALE_TABLE } = await vite.ssrLoadModule('@peak/game-config');
    const { LAB_SCENES } = await vite.ssrLoadModule('@peak/scenarios');
    const layout = LAB_SCENES.destruction;
    const topples = layout.topples ?? [];
    const fences = layout.fences ?? [];
    assert.ok(topples.length > 0 && fences.length > 0, 'destruction layout has no topples or fences');

    const colliderHp = (id) => {
      const row = SCALE_TABLE.colliders[id];
      assert.ok(row && row.destructible === true && row.hp > 0, `scale row ${id} missing, not destructible, or hp <= 0`);
      return row.hp;
    };
    const rowFor = (colliderId) => colliderHp(colliderId);

    check('topple rows', () => {
      topples.forEach((t, i) => {
        const id = TOPPLE_COLLIDER[t.kind];
        assert.ok(id, `topple ${i} (${t.kind}) has no TOPPLE_COLLIDER entry`);
        rowFor(id);
      });
    });
    check('fence piece row', () => {
      rowFor(PIECE_COLLIDER['Fence_Sections.gltf']);
    });

    // Real support graphs and furniture, as the co-op server loads them.
    const graphs = Object.fromEntries(
      Object.entries(STRUCTURE_GRAPH).map(([kind, name]) => [
        kind,
        JSON.parse(readFileSync(join(GRAPH_DIR, `${name}.support.json`), 'utf8')),
      ]),
    );
    const furniture = JSON.parse(readFileSync(join(GRAPH_DIR, 'house.furniture.json'), 'utf8')).items;
    const { entries } = buildBreakableCatalog(layout, graphs, colliderHp, {
      furniture,
      furnitureHp: 60,
      postWallHp: 240,
    });
    const ids = new Set(entries.map((e) => e.id));

    check('topple ids registered', () => {
      topples.forEach((_, i) => assert.ok(ids.has(breakableId('topple', i)), `topple:${i} not registered`));
    });
    check('fence piece ids registered', () => {
      const pieces = graphs.fence.pieces;
      fences.forEach((_, i) => {
        for (const p of pieces) {
          const pid = `${breakableId('fence', i)}/${p.id}`;
          assert.ok(ids.has(pid), `${pid} not registered`);
        }
      });
    });

    // Clearance: every placement against every other layout point and palisade segment.
    const others = [
      ...layout.oaks, ...layout.barrels, ...layout.kegs, ...layout.shatterProps, ...layout.walls, ...layout.houses,
      ...layout.towers, ...(layout.mills ?? []), ...(layout.markets ?? []), ...(layout.wells ?? []),
      ...(layout.cannons ?? []), ...layout.dummies, ...(layout.decor ?? []), ...layout.hostiles,
    ];
    const d = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
    const placed = [
      ...topples.map((t, i) => ({ label: `topple ${i} (${t.kind})`, p: t })),
      ...fences.map((f, i) => ({ label: `fence ${i}`, p: f })),
    ];
    check('clearance', () => {
      for (const { label, p } of placed) {
        assert.ok(d(p, layout.hero) >= 10, `${label} within 10 m of the hero start`);
        assert.ok(!(p.x > -15 && p.x < 0 && Math.abs(p.z) < 3), `${label} in the cannon lane`);
        for (const o of others) assert.ok(d(p, o) >= 3, `${label} at (${p.x},${p.z}) within 3 m of (${o.x},${o.z})`);
        for (const other of placed) {
          if (other.p === p) continue;
          assert.ok(d(p, other.p) >= 3, `${label} within 3 m of ${other.label}`);
        }
        for (const o of others) {
          for (const f of fences) {
            const dist = distToSegment(o, { x: f.x, z: f.z - FENCE_HALF_NATIVE_M * 5.4544 }, { x: f.x, z: f.z + FENCE_HALF_NATIVE_M * 5.4544 });
            assert.ok(dist >= 3 || o === f, `layout point (${o.x},${o.z}) within 3 m of the palisade at (${f.x},${f.z})`);
          }
        }
      }
    });

    return { topples, fences };
  } finally {
    await vite.close();
  }
}

/** Topples and breaks two palisade pieces, then resets, in one browser. Pushes to `failures`. */
async function headlessChecks({ topples, fences }) {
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
        const dd = m.params.exceptionDetails;
        problems.push(dd.exception?.description ?? dd.text ?? 'exception');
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
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.text ?? 'eval failed');
      return r.result.value;
    };
    const ready = '!!window.__labProps';
    const t0 = Date.now();
    while (Date.now() - t0 < 60000 && !(await evalJs(ready))) await sleep(500);
    if (!(await evalJs(ready))) throw new Error('lab did not boot (no __labProps)');
    await sleep(2000);

    const baseline = await evalJs('window.__labProps.alive()');
    const hitAt = async (label, x, z) => {
      const before = await evalJs('window.__labProps.alive()');
      const hit = await evalJs(`window.__labProps.hitNearest(${x}, ${z}, 9999)`);
      await sleep(900);
      const after = await evalJs('window.__labProps.alive()');
      check(`${label} hit`, () => {
        assert.ok(hit && hit.hit && hit.killed, `hit ${JSON.stringify(hit)}`);
        assert.ok(hit.dist < 2, `hit landed ${hit.dist?.toFixed(2)} m from ${label}`);
        assert.ok(after < before, `live ${before} -> ${after}`);
      });
    };

    for (const t of topples) await hitAt(`topple ${t.kind}`, t.x, t.z);

    // Two palisade pieces: the run's centre line, the nearest live piece to two points along it.
    const f = fences[0];
    const span = FENCE_HALF_NATIVE_M * 5.4544;
    await hitAt('palisade piece A', f.x, f.z);
    await hitAt('palisade piece B', f.x, f.z + span * 0.5);

    await evalJs("window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Backspace' }))");
    await sleep(1200);
    const restored = await evalJs('window.__labProps.alive()');
    check('reset', () => assert.equal(restored, baseline, `live after reset ${restored}, want ${baseline}`));
    console.log(`headless: toppled ${topples.length}, broke 2 palisade pieces, reset; ${problems.length} console problems`);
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
  const placements = await staticChecks();
  if (failures.length === 0) await headlessChecks(placements);
  if (failures.length) {
    for (const f of failures) console.error(`  - ${f}`);
    console.log('CHECK-TOPPLES-LAB FAIL');
    process.exit(1);
  }
  console.log('CHECK-TOPPLES-LAB ok');
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  console.log(`CHECK-TOPPLES-LAB FAIL: ${err.message ?? err}`);
  process.exit(1);
});
