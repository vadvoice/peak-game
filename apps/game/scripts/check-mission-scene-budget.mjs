#!/usr/bin/env node
/**
 * Full-scene budget for the generated wild-field mission, in a headless browser (one run, seeds 2 and 4).
 *
 * Loads /world.html?mission=wild-field&seed=N (dev server), then counts what the GPU gets for the whole
 * scene: every visible mesh in the camera frustum (main pass) and every shadow caster inside the sun's
 * shadow frustum (shadow pass). The two passes run on alternate frames at shadowRefreshHz, so the
 * worst frame is main + shadow; that is the number the lab stats HUD shows at its peak. Triangles are
 * index triangles x instance count, as renderer.info counts them. Bounding spheres are the same ones
 * three.js culls with, so the count matches the HUD within a few percent.
 *
 * Asserts the worst frame against CONFIG.generatedBudget.drawCalls and triangles (the same pair the
 * ground check uses: one limit, two scopes).
 * Usage (from apps/game): node scripts/check-mission-scene-budget.mjs
 * Last line: CHECK-MISSION-SCENE-BUDGET ok | FAIL: <reason>.
 */
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { connectPage, freePort, killChrome, killVite, launchChrome, sleep, startVite, waitHttp } from './lib/cdp.mjs';

const GAME_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const TEMPLATE = 'wild-field';
const SEEDS = [2, 4];
const WIN_W = 1280;
const WIN_H = 800;

/** Runs in the page: frustum-culled draw calls and triangles for the main and shadow passes. */
const MEASURE = `(() => {
  const { scene, camera, sun } = window.__sceneBudget;
  const mul = (P, V) => {
    const out = new Array(16).fill(0);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
      let s = 0; for (let k = 0; k < 4; k++) s += P[k * 4 + r] * V[c * 4 + k];
      out[c * 4 + r] = s;
    }
    return out;
  };
  const inFrustum = (pv, o) => {
    const s = o.isInstancedMesh ? (o.boundingSphere ?? (o.computeBoundingSphere(), o.boundingSphere))
      : (o.geometry.boundingSphere ?? (o.geometry.computeBoundingSphere(), o.geometry.boundingSphere));
    const e = o.matrixWorld.elements; const c = s.center;
    const x = e[0] * c.x + e[4] * c.y + e[8] * c.z + e[12];
    const y = e[1] * c.x + e[5] * c.y + e[9] * c.z + e[13];
    const z = e[2] * c.x + e[6] * c.y + e[10] * c.z + e[14];
    const r = s.radius * Math.max(Math.hypot(e[0], e[1], e[2]), Math.hypot(e[4], e[5], e[6]), Math.hypot(e[8], e[9], e[10]));
    const row = (i) => [pv[i], pv[4 + i], pv[8 + i], pv[12 + i]];
    const [r0, r1, r2, r3] = [row(0), row(1), row(2), row(3)];
    for (const rk of [r0, r1, r2]) for (const sg of [1, -1]) {
      const p = [r3[0] + sg * rk[0], r3[1] + sg * rk[1], r3[2] + sg * rk[2], r3[3] + sg * rk[3]];
      const n = Math.hypot(p[0], p[1], p[2]) || 1;
      if ((p[0] * x + p[1] * y + p[2] * z + p[3]) / n < -r) return false;
    }
    return true;
  };
  camera.updateMatrixWorld();
  sun.shadow.camera.updateMatrixWorld();
  const cam = mul(camera.projectionMatrix.elements, camera.matrixWorldInverse.elements);
  const sh = mul(sun.shadow.camera.projectionMatrix.elements, sun.shadow.camera.matrixWorldInverse.elements);
  const out = { mainCalls: 0, mainTris: 0, shadowCalls: 0, shadowTris: 0, meshes: 0, groups: {} };
  scene.updateMatrixWorld(true);
  // Per top-level scene group: worst-frame calls and triangles, so the breakdown names what to cut.
  const top = (o) => { let q = o; while (q.parent && q.parent !== scene) q = q.parent; return q.name || q.type; };
  const addGroup = (key, pass, tris) => { const e = out.groups[key] ??= { main: 0, shadow: 0, tris: 0 }; e[pass] += 1; e.tris += tris; };
  scene.traverse((o) => {
    if (!o.isMesh) return;
    out.meshes++;
    for (let q = o; q; q = q.parent) if (!q.visible) return;
    const g = o.geometry;
    const base = (g.index?.count ?? g.attributes.position.count) / 3;
    const tris = o.isInstancedMesh ? base * o.count : base;
    const main = !o.frustumCulled || inFrustum(cam, o);
    const shadow = o.castShadow && (!o.frustumCulled || inFrustum(sh, o));
    if (main) { out.mainCalls++; out.mainTris += tris; }
    if (shadow) { out.shadowCalls++; out.shadowTris += tris; }
    if (main) addGroup(top(o), 'main', tris);
    if (shadow) addGroup(top(o), 'shadow', tris);
  });
  return JSON.stringify(out);
})()`;

const vite = await createServer({ root: GAME_DIR, server: { middlewareMode: true, ws: false }, appType: 'custom', logLevel: 'error' });
let budget;
try {
  ({ CONFIG: { generatedBudget: budget } } = await vite.ssrLoadModule('@peak/game-config'));
} finally {
  await vite.close();
}
assert.ok(budget?.drawCalls && budget?.triangles, 'CONFIG.generatedBudget.drawCalls / triangles missing');

const vitePort = await freePort();
const chromeDebug = await freePort();
const viteProc = startVite(GAME_DIR, vitePort);
const { proc: chrome } = launchChrome({ port: chromeDebug, winW: WIN_W, winH: WIN_H });
const results = [];
let cdp;
try {
  for (const seed of SEEDS) {
    const url = `http://localhost:${vitePort}/world.html?mission=${TEMPLATE}&seed=${seed}`;
    await waitHttp(url, 90000, (t) => t.length > 0);
    cdp = await connectPage(chromeDebug);
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: WIN_W, height: WIN_H, deviceScaleFactor: 1, mobile: false });
    await cdp.send('Page.navigate', { url });
    const evalJs = async (expression) => {
      const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
      return r.result.value;
    };
    const t0 = Date.now();
    while (Date.now() - t0 < 120000 && !(await evalJs('!!window.__sceneBudget && !!window.__labProps'))) await sleep(500);
    await sleep(3000);
    const m = JSON.parse(await evalJs(MEASURE));
    const calls = m.mainCalls + m.shadowCalls;
    const tris = m.mainTris + m.shadowTris;
    results.push({ seed, calls, tris, ...m });
    console.log(
      `seed ${seed}: worst frame ${calls} draw calls, ${Math.round(tris)} triangles ` +
        `(main ${m.mainCalls}/${Math.round(m.mainTris)}, shadow ${m.shadowCalls}/${Math.round(m.shadowTris)}, meshes ${m.meshes})`,
    );
    for (const [k, v] of Object.entries(m.groups).sort((a, b) => b[1].tris - a[1].tris).slice(0, 14)) {
      console.log(`  ${k}: main ${v.main}, shadow ${v.shadow}, ${Math.round(v.tris)} tris (main+shadow)`);
    }
    cdp.ws.close();
    cdp = undefined;
  }
  for (const r of results) {
    assert.ok(r.calls <= budget.drawCalls, `seed ${r.seed}: draw calls ${r.calls} > ${budget.drawCalls}`);
    assert.ok(r.tris <= budget.triangles, `seed ${r.seed}: triangles ${Math.round(r.tris)} > ${budget.triangles}`);
  }
  console.log(`CHECK-MISSION-SCENE-BUDGET ok (limits ${budget.drawCalls} calls, ${budget.triangles} triangles)`);
  process.exitCode = 0;
} catch (err) {
  console.log(`CHECK-MISSION-SCENE-BUDGET FAIL: ${err.message ?? err}`);
  process.exitCode = 1;
} finally {
  try { cdp?.ws.close(); } catch { /* closed */ }
  killChrome(chrome);
  killVite(viteProc);
  await sleep(800);
}
