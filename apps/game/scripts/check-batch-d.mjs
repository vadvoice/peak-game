#!/usr/bin/env node
/**
 * Self-check for batch D, the castle tower landmark (`node scripts/check-batch-d.mjs` from apps/game).
 *
 * Landmark: one keep of about 230 block pieces (walls, floor panels, stair treads, parapet, merlons,
 * turret, roof slices), built from boxes by blender-peak-chunk-castle-tower.py. Each piece has an
 * explicit collider box in citadel.support.json.
 *
 * Static: the castle layout point sits inside the chaos radius of the hero start and clear of every
 * other lab layout point; the support graph loads with the three pieces, each node exists in
 * Castle_Tower_Sections.gltf, and the load rule holds at load (every piece stands); the catalog gives one piece breakable per graph piece at the
 * scale-table hp; the asset and sections files exist.
 * Headless (one browser, after the static part): breaks the castle's first piece through the DEV hook
 * `__labProps.hitNearest`, sees the live count drop, then resets with Backspace (the lab's own keydown
 * path) and sees the live count return to baseline.
 * Last line: CHECK-BATCH-D ok | FAIL.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { Cdp, connectPage, freePort, killChrome, killVite, launchChrome, sleep, startVite, waitHttp } from './lib/cdp.mjs';

const GAME_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = join(GAME_DIR, 'public');
const WIN_W = 1280;
const WIN_H = 800;
const COLLIDER = 'prop-destruction-citadel-section';
const MIN_PIECES = 150;
const MIN_CLEAR_M = 4;

const failures = [];
/** Runs one assertion block and records its failure without stopping the run. */
function check(label, fn) {
  try {
    fn();
  } catch (err) {
    failures.push(`${label}: ${err.message ?? err}`);
  }
}

/** Static checks; returns the castle layout point for the headless pass. */
async function staticChecks() {
  const vite = await createServer({
    server: { middlewareMode: true, ws: false },
    appType: 'custom',
    logLevel: 'error',
  });
  try {
    const { LAB_SCENES } = await vite.ssrLoadModule('@peak/scenarios');
    const { SCALE_TABLE, CONFIG } = await vite.ssrLoadModule('@peak/game-config');
    const { buildBreakableCatalog, STRUCTURE_GRAPH, PIECE_COLLIDER } = await vite.ssrLoadModule('@peak/sim');
    const { createSupportGraph } = await vite.ssrLoadModule('/src/world/supportGraph.ts');

    const layout = LAB_SCENES.destruction;
    const castles = layout.citadels ?? [];
    check('one castle tower placed', () => assert.equal(castles.length, 1, `${castles.length} castle towers`));
    const at = castles[0];
    if (!at) return null;

    check('inside the chaos radius of the hero start', () => {
      const d = Math.hypot(at.x - layout.hero.x, at.z - layout.hero.z);
      assert.ok(d <= CONFIG.destructionPilot.chaos.farM, `${d.toFixed(2)} m from hero start`);
    });

    check('clear of other lab layout points', () => {
      const others = [];
      for (const key of ['oaks', 'barrels', 'kegs', 'shatterProps', 'walls', 'houses', 'towers', 'mills', 'wells', 'markets', 'fences', 'topples', 'cannons', 'dummies', 'hostiles', 'decor', 'scenery']) {
        for (const p of layout[key] ?? []) others.push([key, p]);
      }
      for (const [key, p] of others) {
        const d = Math.hypot(at.x - p.x, at.z - p.z);
        assert.ok(d >= MIN_CLEAR_M, `${key} at (${p.x}, ${p.z}) is ${d.toFixed(2)} m away`);
      }
    });

    check('scale-table row is destructible with hp', () => {
      const row = SCALE_TABLE.colliders[COLLIDER];
      assert.ok(row, `no ${COLLIDER} row`);
      assert.equal(row.destructible, true);
      assert.ok(row.hp > 0, `hp ${row.hp}`);
    });

    check('piece collider and graph map', () => {
      assert.equal(PIECE_COLLIDER['Castle_Tower_Sections.gltf'], COLLIDER);
      assert.equal(STRUCTURE_GRAPH.citadel, 'citadel');
    });

    const graphJson = JSON.parse(readFileSync(join(PUBLIC, 'data/destruction/citadel.support.json'), 'utf8'));
    const ids = graphJson.pieces.map((p) => p.id);
    check('graph has the keep pieces, unique ids, a collider box each', () => {
      assert.ok(ids.length >= MIN_PIECES, `${ids.length} pieces`);
      assert.equal(new Set(ids).size, ids.length, 'duplicate piece ids');
      for (const p of graphJson.pieces) assert.ok(p.collider, `no collider on ${p.id}`);
    });

    const gltf = JSON.parse(readFileSync(join(PUBLIC, 'models/destruction/castle/Castle_Tower_Sections.gltf'), 'utf8'));
    check('every piece has a node in the sections file', () => {
      for (const piece of graphJson.pieces) {
        assert.ok(gltf.nodes.some((n) => n.name === piece.id), `no node ${piece.id}`);
        assert.equal(piece.asset, '/models/destruction/castle/Castle_Tower_Sections.gltf');
      }
    });
    check('textures point at the shipped kit files, bin beside the gltf', () => {
      for (const img of gltf.images ?? []) {
        assert.ok(img.uri.startsWith('../'), `texture copied instead of shared: ${img.uri}`);
        assert.ok(existsSync(join(PUBLIC, 'models/destruction/castle', img.uri)), `missing ${img.uri}`);
      }
      assert.ok(existsSync(join(PUBLIC, 'models/destruction/castle/Castle_Tower_Sections.bin')), 'bin missing');
    });

    check('load rule: every piece stands at load', () => {
      const g = createSupportGraph(graphJson);
      for (const id of ids) assert.equal(g.isBroken(id), false, `${id} starts broken`);
    });

    check('catalog gives one piece breakable per graph piece at the scale-table hp', () => {
      const graph = (kind) => (kind === 'citadel' ? graphJson : { id: kind, pieces: [] });
      const graphs = Object.fromEntries(Object.keys(STRUCTURE_GRAPH).map((k) => [k, graph(k)]));
      const { entries } = buildBreakableCatalog({ ...layout, citadels: [at] }, graphs, (id) => SCALE_TABLE.colliders[id].hp, {
        furniture: [],
        furnitureHp: 1,
        postWallHp: 1,
      });
      const pieces = entries.filter((e) => e.structure === 'citadel:0');
      assert.deepEqual(pieces.map((e) => e.piece).sort(), [...ids].sort());
      for (const e of pieces) assert.equal(e.hp, SCALE_TABLE.colliders[COLLIDER].hp);
    });

    return at;
  } finally {
    await vite.close();
  }
}

/** Breaks the castle's first piece and resets in one browser; pushes to `failures`. */
async function headlessChecks(at) {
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
    if (!(await evalJs(ready))) throw new Error(`lab did not boot (no __labProps or scene)${problems.length ? `: ${problems.slice(0, 3).join(' | ')}` : ''}`);
    await sleep(2000);

    // Citadel pieces are `citadel:0/<piece>` breakables; the hit lands on the citadel's own centre.
    const baseline = await evalJs('window.__labProps.alive()');
    const before = await evalJs('window.__labProps.alive()');
    const hit = await evalJs(`window.__labProps.hitNearest(${at.x}, ${at.z}, 9999)`);
    await sleep(2000);
    const after = await evalJs('window.__labProps.alive()');
    check('castle piece break', () => {
      assert.ok(hit && hit.hit && hit.killed, `hit ${JSON.stringify(hit)}`);
      assert.ok(after < before, `live ${before} -> ${after}`);
    });
    // Backspace is the lab's own reset key; it restores every breakable.
    await evalJs("window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Backspace' }))");
    await sleep(900);
    const restored = await evalJs('window.__labProps.alive()');
    check('castle reset', () => {
      assert.equal(restored, baseline, `live after reset ${restored}, want ${baseline}`);
    });
    console.log(`headless: broke and reset the castle tower, ${problems.length} console problems`);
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
      rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
    } catch {
      /* browser still flushing the profile */
    }
  }
  if (problems.length) failures.push(`console/exceptions: ${problems.slice(0, 5).join(' | ')}`);
}

async function main() {
  const at = await staticChecks();
  if (!at) throw new Error('no castle layout point for the headless pass');
  await headlessChecks(at);
  if (failures.length) {
    for (const f of failures) console.error(`  - ${f}`);
    console.log('CHECK-BATCH-D FAIL');
    process.exit(1);
  }
  console.log('CHECK-BATCH-D ok');
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  console.log(`CHECK-BATCH-D FAIL: ${err.message ?? err}`);
  process.exit(1);
});
