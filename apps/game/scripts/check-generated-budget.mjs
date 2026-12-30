#!/usr/bin/env node
/**
 * Generated map budget: builds the ground of the wild-field mission (terrain, river, near cover, far
 * ring, grass, trees, rocks, verge, edge, feature layers) for seeds 1-5, headless (no browser). Physics
 * is a chain stub; GLBs are read from public/models and reduced to their real mesh primitives (vertex
 * and index counts from the glTF accessors), so triangle and draw counts match the browser build.
 *
 * Counts follow renderer.info: draw calls = Mesh objects (an InstancedMesh is one call), triangles =
 * index triangles × instance count. Asserts CONFIG.generatedBudget (drawCalls, triangles, and the
 * per-m² density caps on the generatedCover densities).
 *
 * Usage (from apps/game): node scripts/check-generated-budget.mjs
 * Last line: CHECK-GENERATED-BUDGET ok | FAIL: <reason>.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { createServer } from 'vite';

const APP = join(dirname(fileURLToPath(import.meta.url)), '..');
const TEMPLATE = 'wild-field';
const SEEDS = [1, 2, 3, 4, 5];

// Canvas stub: the river and paint bake into 2d canvases; only the buffers matter here.
globalThis.document ??= {
  createElement() {
    return {
      width: 0,
      height: 0,
      getContext() {
        // Any 2d call is a no-op; the buffer is the only output that matters here.
        const noop = () => ({ addColorStop() {} });
        return new Proxy(
          {
            createImageData(w, h) {
              return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
            },
            fillStyle: '',
          },
          { get: (t, p) => (p in t ? t[p] : noop) },
        );
      },
    };
  },
};
globalThis.window ??= { matchMedia: () => ({ matches: false }) };

/** Chain stub: every physics call returns another stub. */
function chain() {
  const fn = function () {};
  return new Proxy(fn, {
    get(_t, p) {
      if (p === Symbol.toPrimitive) return () => 0;
      if (p === 'then') return undefined;
      return chain();
    },
    apply() {
      return chain();
    },
    construct() {
      return chain();
    },
  });
}
const physics = { rapier: chain(), world: chain() };

/**
 * GLB stand-in from the real file: one Mesh per primitive, with the accessor's vertex and index counts
 * (positions spread between the POSITION accessor's min and max, so fitting and seating see real size).
 */
const glbCache = new Map();
globalThis.__glbStub = (url) => {
  let group = glbCache.get(url);
  if (!group) {
    const buf = readFileSync(join(APP, 'public', url));
    // .glb: 12-byte header, then the JSON chunk. .gltf: the whole file is JSON.
    const isGlb = buf.subarray(0, 4).toString('ascii') === 'glTF';
    const json = isGlb
      ? JSON.parse(buf.subarray(20, 20 + buf.readUInt32LE(12)).toString('utf8'))
      : JSON.parse(buf.toString('utf8'));
    group = new THREE.Group();
    // GLTFLoader caches materials by glTF material index, so primitives that name the same material share one.
    const materials = new Map();
    for (const mesh of json.meshes ?? []) {
      for (const prim of mesh.primitives ?? []) {
        const pos = json.accessors[prim.attributes.POSITION];
        const vCount = pos.count;
        const iCount = prim.indices !== undefined ? json.accessors[prim.indices].count : vCount;
        const [lo, hi] = [pos.min ?? [0, 0, 0], pos.max ?? [1, 1, 1]];
        const p = new Float32Array(vCount * 3);
        for (let i = 0; i < vCount; i++) {
          const t = vCount > 1 ? i / (vCount - 1) : 0;
          for (let k = 0; k < 3; k++) p[i * 3 + k] = lo[k] + (hi[k] - lo[k]) * t;
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(p, 3));
        geo.setIndex(new THREE.BufferAttribute(new Uint32Array(iCount), 1));
        const matKey = prim.material ?? -1;
        if (!materials.has(matKey)) materials.set(matKey, new THREE.MeshStandardMaterial());
        group.add(new THREE.Mesh(geo, materials.get(matKey)));
      }
    }
    glbCache.set(url, group);
  }
  return { scene: group.clone(true), animations: [], scenes: [group], cameras: [], asset: {} };
};

const vite = await createServer({
  root: APP,
  server: { middlewareMode: true, ws: false },
  appType: 'custom',
  logLevel: 'error',
  plugins: [
    {
      name: 'generated-budget-gltf-stub',
      enforce: 'pre',
      transform(code, id) {
        if (!id.endsWith('/src/assets/loadGltf.ts')) return null;
        const head = 'export async function loadGltf(url: string): Promise<GLTF> {';
        if (!code.includes(head)) throw new Error('loadGltf header not found');
        return { code: code.replace(head, `${head}\n  return globalThis.__glbStub(url) as never;`), map: null };
      },
    },
  ],
});

/** Meshes, draw calls, triangles and instances under `scene` (renderer.info semantics). */
function measure(scene) {
  let meshes = 0;
  let instanced = 0;
  let triangles = 0;
  let instances = 0;
  scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    meshes += 1;
    const geo = o.geometry;
    const tris = (geo.index?.count ?? geo.attributes.position.count) / 3;
    if (o instanceof THREE.InstancedMesh) {
      instanced += 1;
      instances += o.count;
      triangles += tris * o.count;
    } else {
      instances += 1;
      triangles += tris;
    }
  });
  return { meshes, instanced, drawCalls: meshes, triangles: Math.round(triangles), instances };
}

const results = [];
try {
  const scenarios = await vite.ssrLoadModule('@peak/scenarios');
  const terrainMod = await vite.ssrLoadModule('/src/mission/build/terrain.ts');
  const { CONFIG } = await vite.ssrLoadModule('@peak/game-config');
  const { mapSpecToCoverage } = await vite.ssrLoadModule('/src/mission/build/coverageFromSpec.ts');
  const cover = await vite.ssrLoadModule('/src/world/generatedCover.ts');

  for (const seed of SEEDS) {
    const generated = scenarios.generateMapSpec(TEMPLATE, seed, () => {});
    const spec = { ...generated, features: scenarios.planFeatures(generated) };
    const scene = new THREE.Scene();
    const terrain = terrainMod.buildGeneratedTerrain(physics, scene, spec);
    await terrainMod.dressGeneratedCover(physics, scene, terrain.sampler, terrain.map);
    await terrainMod.dressGeneratedFeatures(physics, scene, terrain.sampler, spec);
    const m = measure(scene);
    const area = cover.coverArea(mapSpecToCoverage(spec));
    const plantCount = (layer) => spec.features.reduce((n, l) => n + l.pieces.filter((p) => layer(p.piece)).length, 0);
    results.push({
      seed,
      ...m,
      areaM2: Math.round(area),
      featurePieces: plantCount(() => true),
      treesPlanted: plantCount((p) => p.startsWith('tree_')),
    });
  }
  // Print before asserting so a failing run still shows the numbers.
  for (const r of results) console.log(JSON.stringify(r));

  const budget = CONFIG.generatedBudget;
  assert.ok(budget, 'CONFIG.generatedBudget missing');
  const gc = CONFIG.generatedCover;
  assert.ok(gc.grassPerAreaM2 <= budget.grassPerAreaM2Max, 'grass density above its cap');
  assert.ok(gc.treePerAreaM2 <= budget.treePerAreaM2Max, 'tree density above its cap');
  assert.ok(gc.rockPerAreaM2 <= budget.rockPerAreaM2Max, 'rock density above its cap');
  assert.ok(gc.vergePerAreaM2 <= budget.vergePerAreaM2Max, 'verge density above its cap');
  for (const r of results) {
    assert.ok(r.drawCalls <= budget.drawCalls, `seed ${r.seed}: draw calls ${r.drawCalls} > ${budget.drawCalls}`);
    assert.ok(r.triangles <= budget.triangles, `seed ${r.seed}: triangles ${r.triangles} > ${budget.triangles}`);
  }
  console.log(
    `CHECK-GENERATED-BUDGET ok (seeds ${SEEDS.join(',')}: max ${Math.max(...results.map((r) => r.drawCalls))} draw calls, ` +
      `max ${Math.max(...results.map((r) => r.triangles))} triangles)`,
  );
} catch (err) {
  console.log(`CHECK-GENERATED-BUDGET FAIL: ${err.stack}`);
  process.exitCode = 1;
} finally {
  await vite.close();
}
