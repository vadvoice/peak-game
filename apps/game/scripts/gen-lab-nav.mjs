/**
 * Writes `public/data/destruction/lab-nav.json`: the lab's solid colliders (town, walls, cannon)
 * as world-space boxes, measured by running the browser's own collider code.
 *
 * The browser builds these colliders from the loaded GLBs at runtime. This script runs the same
 * modules through Vite's SSR loader, with a recording stand-in for Rapier: every cuboid the
 * browser would create is captured with its body pose. Nothing is simulated and no browser starts.
 *
 * Usage (from repo root): node apps/game/scripts/gen-lab-nav.mjs
 */
import * as THREE from 'three';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const gameDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outPath = join(gameDir, 'public/data/destruction/lab-nav.json');

// Headless shims: GLTFLoader wants `self`, ProgressEvent and a Request/fetch pair for files.
if (typeof globalThis.self === 'undefined') globalThis.self = globalThis;
if (typeof globalThis.ProgressEvent === 'undefined') {
  globalThis.ProgressEvent = class ProgressEvent extends Event {
    constructor(type, init = {}) {
      super(type);
      this.lengthComputable = !!init.lengthComputable;
      this.loaded = init.loaded ?? 0;
      this.total = init.total ?? 0;
    }
  };
}
const NativeRequest = globalThis.Request;
globalThis.Request = class extends NativeRequest {
  constructor(input, init) {
    const url = typeof input === 'string' && input.startsWith('/') ? `file://${join(gameDir, 'public')}${input}` : input;
    super(url, init);
  }
};
globalThis.fetch = async (input) => {
  const url = typeof input === 'string' ? input : input.url;
  const path = url.startsWith('/') ? join(gameDir, 'public', url) : url.startsWith('file:') ? fileURLToPath(url) : null;
  if (!path) throw new Error(`gen-lab-nav: no network access (${url})`);
  return new Response(readFileSync(path));
};

/** Recording stand-in for the Rapier objects the collider code touches. */
function recorder() {
  const bodies = [];
  const makeDesc = (shape, half) => {
    const d = { shape, half, center: [0, 0, 0] };
    const desc = {
      _d: d,
      setTranslation(x, y, z) {
        d.center = [x, y, z];
        return desc;
      },
      setFriction: () => desc,
      setCollisionGroups: () => desc,
    };
    return desc;
  };
  const rapier = {
    RigidBodyDesc: {
      fixed() {
        const d = { t: [0, 0, 0], q: [0, 0, 0, 1] };
        const desc = {
          _d: d,
          setTranslation(x, y, z) {
            d.t = [x, y, z];
            return desc;
          },
          setRotation(q) {
            d.q = [q.x, q.y, q.z, q.w];
            return desc;
          },
        };
        return desc;
      },
    },
    ColliderDesc: {
      cuboid: (hx, hy, hz) => makeDesc('cuboid', [hx, hy, hz]),
      capsule: (halfHeight, radius) => makeDesc('capsule', [halfHeight, radius]),
    },
    Ball: class {},
    Cuboid: class {},
  };
  const world = {
    createRigidBody(desc) {
      const body = { ...desc._d, cuboids: [], handle: bodies.length, setEnabled() {}, setTranslation() {}, setRotation() {} };
      bodies.push(body);
      return body;
    },
    createCollider(desc, body) {
      const c = { handle: -1, setEnabled() {} };
      if (desc._d.shape === 'cuboid' && body) body.cuboids.push({ half: desc._d.half, center: desc._d.center });
      return c;
    },
    propagateModifiedBodyPositionsToColliders() {},
  };
  return { bodies, physics: { rapier, world } };
}

/** Yaw of a unit quaternion about +y; asserts the pose is yaw-only (the boxes are not tilted). */
function yawOf(q) {
  const [x, y, z, w] = q;
  if (Math.abs(x) > 1e-6 || Math.abs(z) > 1e-6) throw new Error(`gen-lab-nav: tilted body pose ${q}`);
  return 2 * Math.atan2(y, w);
}

const round = (v) => Number(v.toFixed(4));

/** Body-local cuboids of one recorder run, placed in world space as `{x,y,z,hx,hy,hz,yaw}`. */
function worldBoxes(bodies, poseOf = (b) => b) {
  const out = [];
  for (const body of bodies) {
    const pose = poseOf(body);
    const yaw = yawOf(pose.q);
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    for (const cu of body.cuboids) {
      const [lx, ly, lz] = cu.center;
      out.push({
        x: round(pose.t[0] + lx * c + lz * s),
        y: round(pose.t[1] + ly),
        z: round(pose.t[2] - lx * s + lz * c),
        hx: round(cu.half[0]),
        hy: round(cu.half[1]),
        hz: round(cu.half[2]),
        yaw: round(yaw),
      });
    }
  }
  return out;
}

const vite = await createServer({
  root: gameDir,
  server: { middlewareMode: true, ws: false, hmr: false },
  appType: 'custom',
  logLevel: 'error',
});

try {
  const { LAB_SCENES } = await vite.ssrLoadModule('/src/lab/config.ts');
  const { placeLabTown } = await vite.ssrLoadModule('/src/lab/placeLabTown.ts');
  const { createCollapseWall } = await vite.ssrLoadModule('/src/world/collapseWall.ts');
  const { createCannonRig } = await vite.ssrLoadModule('/src/lab/destruction/cannon.ts');
  const { loadCannonAssets } = await vite.ssrLoadModule('/src/lab/destruction/cannonModel.ts');
  const { loadGunPostAssets } = await vite.ssrLoadModule('/src/lab/destruction/gunPost.ts');

  const scene = LAB_SCENES.destruction;
  // Flat lab ground, as in the browser (placePilotProps and the cannon use a zero sampler).
  // Seating only moves Y; the nav uses the XZ footprint, so the sampler does not change the output.
  const flat = { sampleHeight: () => 0 };
  // Debris only runs on a break; creation needs its methods to exist.
  const stubDebris = new Proxy({}, { get: () => () => {} });

  // Town: the well, the market and the cover props, through the browser's placeLabTown.
  const town = recorder();
  await placeLabTown(town.physics, new THREE.Scene(), scene.town, flat);
  const townBoxes = worldBoxes(town.bodies);

  // Walls: each support-graph piece collider, through the browser's createCollapseWall.
  const walls = [];
  const wallGraph = JSON.parse(readFileSync(join(gameDir, 'public/data/destruction/wall.support.json'), 'utf8'));
  for (const at of scene.walls) {
    const rec = recorder();
    await createCollapseWall({
      physics: rec.physics,
      parent: new THREE.Group(),
      graph: wallGraph,
      debris: stubDebris,
      origin: { x: at.x, y: 0, z: at.z },
    });
    walls.push(...worldBoxes(rec.bodies));
  }

  // Cannon: carriage, barrel, cheeks, wheels, the ball pile and the gun post, through createCannonRig.
  // The browser's cannon body starts at identity and takes its unit yaw on the first update;
  // that spawn yaw is applied here (body at the cannon point, identity pose).
  const cannon = recorder();
  await createCannonRig(
    new THREE.Scene(),
    cannon.physics,
    scene.cannons ?? [],
    () => {},
    await loadGunPostAssets(),
    await loadCannonAssets(),
    stubDebris,
    undefined,
    () => 0,
  );
  const cannonPoints = scene.cannons ?? [];
  const cannonBoxes = worldBoxes(cannon.bodies, (b) => {
    const at = cannonPoints.find((p) => p.x === b.t[0] && p.z === b.t[2] && b.q.every((v, i) => v === (i === 3 ? 1 : 0)));
    if (!at) return b;
    const half = (at.yaw ?? 0) / 2;
    return { t: b.t, q: [0, Math.sin(half), 0, Math.cos(half)] };
  });

  const doc = {
    version: 1,
    generatedBy: 'apps/game/scripts/gen-lab-nav.mjs',
    note: 'Generated. Do not edit; rerun the script after a collider or layout change. World metres, ground at y = 0. Yaw is about +y.',
    scene: 'destruction',
    groups: { town: townBoxes, walls, cannon: cannonBoxes },
  };
  writeFileSync(outPath, `${JSON.stringify(doc, null, 2)}\n`);
  console.log(`lab-nav: town ${townBoxes.length}, walls ${walls.length}, cannon ${cannonBoxes.length} -> ${outPath}`);
} finally {
  await vite.close();
}
