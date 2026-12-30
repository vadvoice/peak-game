#!/usr/bin/env node
/**
 * Strip coverage snapshot: proves the strip's landform, river, paint, grass and nature-kit
 * placement are unchanged by a refactor. Headless (no browser). Uses Vite SSR so the real
 * world modules run; only GLB fetching is stubbed (`loadGltf` returns a deterministic box per
 * URL, since GLB decoding needs a browser). Physics is a recording stub.
 *
 * Usage (from apps/game):
 *   node scripts/check-strip-coverage.mjs --record   write the snapshot (run on known-good code)
 *   node scripts/check-strip-coverage.mjs            compare against the snapshot; exit 1 on mismatch
 * Last line: CHECK-STRIP-COVERAGE ok | FAIL: <reason>.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { createServer } from 'vite';

const HERE = dirname(fileURLToPath(import.meta.url));
const SNAPSHOT = join(HERE, 'check-strip-coverage.snapshot.json');
const record = process.argv.includes('--record');

// Canvas stub: the paint grain bakes into a 2d canvas; only the buffer matters here.
globalThis.document ??= {
  createElement() {
    return {
      width: 0,
      height: 0,
      getContext() {
        return {
          createImageData(w, h) {
            return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
          },
          putImageData() {},
        };
      },
    };
  },
};

// Deterministic stand-in for a GLB: one box whose size depends on the URL.
globalThis.__fakeGltf = (url) => {
  let h = 7;
  for (const c of url) h = (h * 31 + c.charCodeAt(0)) % 9973;
  const w = 0.5 + (h % 9) * 0.12;
  const tall = 0.8 + (h % 13) * 0.15;
  const group = new THREE.Group();
  group.add(
    new THREE.Mesh(new THREE.BoxGeometry(w, tall, w), new THREE.MeshStandardMaterial()),
  );
  return { scene: group, animations: [], scenes: [group], cameras: [], asset: {} };
};

/** Recording physics stub: every call returns another stub; heightfield args are kept. */
const recorded = { heights: null, nrows: 0, ncols: 0 };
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
const fakeRapier = new Proxy(
  {},
  {
    get(_t, p) {
      if (p === 'ColliderDesc') {
        return new Proxy(
          {},
          {
            get(_u, q) {
              if (q === 'heightfield') {
                return (nrows, ncols, heights) => {
                  recorded.nrows = nrows;
                  recorded.ncols = ncols;
                  recorded.heights = heights;
                  return chain();
                };
              }
              return chain();
            },
          },
        );
      }
      return chain();
    },
  },
);
const fakePhysics = { rapier: fakeRapier, world: chain() };

const hashBuf = (arr) =>
  createHash('sha256').update(Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength)).digest('hex');

const vite = await createServer({
  server: { middlewareMode: true, ws: false },
  appType: 'custom',
  logLevel: 'error',
  plugins: [
    {
      name: 'strip-coverage-gltf-stub',
      enforce: 'pre',
      transform(code, id) {
        if (!id.endsWith('/src/assets/loadGltf.ts')) return null;
        const head = 'export async function loadGltf(url: string): Promise<GLTF> {';
        if (!code.includes(head)) throw new Error('loadGltf header not found');
        return {
          code: code.replace(head, `${head}\n  return globalThis.__fakeGltf(url) as never;`),
          map: null,
        };
      },
    },
  ],
});

const out = {};
try {
  const landform = await vite.ssrLoadModule('/src/world/landform.ts');
  const foliage = await vite.ssrLoadModule('/src/world/foliage.ts');
  const paint = await vite.ssrLoadModule('/src/world/groundPaint.ts');

  // 1. Height authority: bake the strip heightfield the same way composeStrip does.
  const { CONFIG } = await vite.ssrLoadModule('@peak/game-config');
  const scene = new THREE.Scene();
  const { stripWidthM, stripLengthM, stripCenterZ } = CONFIG.landform;
  const halfW = stripWidthM / 2;
  const halfL = stripLengthM / 2;
  const ctx = { scene, physics: fakePhysics, sun: null, config: CONFIG };
  landform.buildLandformChunk(ctx, {
    minX: -halfW,
    maxX: halfW,
    minZ: stripCenterZ - halfL,
    maxZ: stripCenterZ + halfL,
  });
  const sampler = landform.getStripHeightSampler();
  out.heightfieldRapier = {
    nrows: recorded.nrows,
    ncols: recorded.ncols,
    sha256: hashBuf(recorded.heights),
  };

  // Sampler over a grid wider than the strip (covers the clamp path too).
  const xs = [];
  for (let x = -60; x <= 60.0001; x += 0.5) xs.push(x);
  const zs = [];
  for (let z = -100; z <= 120.0001; z += 0.5) zs.push(z);
  const hs = new Float64Array(xs.length * zs.length);
  let k = 0;
  for (const x of xs) for (const z of zs) hs[k++] = sampler.sampleHeight(x, z);
  out.heightSamples = { count: hs.length, sha256: hashBuf(hs) };

  // 2. River centreline samples (the carve and water both read this).
  const cz = [];
  for (let z = -100; z <= 120.0001; z += 0.25) cz.push(landform.riverCenterX(z));
  out.riverCentreline = { count: cz.length, sha256: hashBuf(Float64Array.from(cz)) };

  // 3. Paint: vertex colours baked on the landform mesh.
  const strip = scene.getObjectByName('landform-strip');
  const colour = strip.geometry.getAttribute('color').array;
  out.paintColours = { count: colour.length, sha256: hashBuf(colour) };

  // 4. Cover density per cell (drives near cover and dust).
  const dens = new Float64Array(xs.length * zs.length);
  k = 0;
  for (const x of xs) for (const z of zs) dens[k++] = paint.nearCoverDensity(x, z);
  out.nearCoverDensity = { count: dens.length, sha256: hashBuf(dens) };

  // 5. Grass clumps: instance matrices and colours of every InstancedMesh.
  const grassScene = new THREE.Scene();
  const grass = await foliage.addGrassClumps(grassScene, sampler);
  grass.updateMatrixWorld(true);
  const grassParts = [];
  grass.traverse((o) => {
    if (o instanceof THREE.InstancedMesh) {
      grassParts.push({
        count: o.count,
        matrices: o.instanceMatrix.array,
        colours: o.instanceColor ? o.instanceColor.array : new Float32Array(0),
      });
    }
  });
  out.grassClumps = {
    families: grassParts.length,
    instances: grassParts.reduce((n, p) => n + p.count, 0),
    matricesSha256: hashBuf(
      Float32Array.from(grassParts.flatMap((p) => Array.from(p.matrices.subarray(0, p.count * 16)))),
    ),
    coloursSha256: hashBuf(
      Float32Array.from(grassParts.flatMap((p) => Array.from(p.colours.subarray(0, p.count * 3)))),
    ),
  };

  // 6. Trees and rocks: world matrices of every placed object under natureKit.
  const natureScene = new THREE.Scene();
  const nature = await foliage.addNatureKitProps(fakePhysics, natureScene, sampler);
  nature.updateMatrixWorld(true);
  const elems = [];
  let objects = 0;
  nature.traverse((o) => {
    if (o === nature) return;
    objects++;
    elems.push(...o.matrixWorld.elements);
  });
  out.natureKit = { objects, sha256: hashBuf(Float64Array.from(elems)) };
} finally {
  await vite.close();
}

const lines = Object.entries(out).map(([name, v]) => `${name} ${JSON.stringify(v)}`);
for (const line of lines) console.log(line);

if (record) {
  writeFileSync(SNAPSHOT, JSON.stringify(out, null, 2) + '\n');
  console.log('CHECK-STRIP-COVERAGE recorded ' + SNAPSHOT);
  process.exit(0);
}
if (!existsSync(SNAPSHOT)) {
  console.log('CHECK-STRIP-COVERAGE FAIL: no snapshot; run with --record on known-good code');
  process.exit(1);
}
const want = JSON.parse(readFileSync(SNAPSHOT, 'utf8'));
const diffs = Object.keys({ ...want, ...out }).filter(
  (key) => JSON.stringify(want[key]) !== JSON.stringify(out[key]),
);
if (diffs.length) {
  console.log(`CHECK-STRIP-COVERAGE FAIL: differs in ${diffs.join(', ')}`);
  process.exit(1);
}
console.log('CHECK-STRIP-COVERAGE ok');
