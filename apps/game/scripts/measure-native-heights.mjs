/**
 * One-shot: measure shipped kit Y AABB heights and update scale-table.json.
 *
 * Usage (from repo root):
 *   node apps/game/scripts/measure-native-heights.mjs
 */
import { Box3, Group, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Headless shims so three GLTFLoader can parse meshes without a browser DOM.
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
const origFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url =
    typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.href
        : input.url;
  if (url.startsWith('file:')) {
    const buf = readFileSync(fileURLToPath(url));
    return new Response(buf);
  }
  return origFetch(input, init);
};

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '../../..');
const tablePath = join(
  repoRoot,
  'packages/game-config/src/scale-table.json',
);
const configPath = join(repoRoot, 'packages/game-config/src/config.ts');

/** Parse world heights from config.ts (no TS import needed). */
function readWorldHeights() {
  const src = readFileSync(configPath, 'utf8');
  const pick = (key) => {
    const m = src.match(new RegExp(`${key}:\\s*([0-9.]+)`));
    if (!m) throw new Error(`Could not parse world.${key} from config.ts`);
    return Number(m[1]);
  };
  return {
    humanHeight: pick('humanHeight'),
    allyHeight: pick('allyHeight'),
    fenceHeight: pick('fenceHeight'),
    treeCanopyMin: pick('treeCanopyMin'),
    treeCanopyMax: pick('treeCanopyMax'),
    rockHeight: pick('rockHeight'),
    doorClearance: pick('doorClearance'),
    houseHeight: pick('houseHeight'),
    watchtowerHeight: pick('watchtowerHeight'),
    propHeight: pick('propHeight'),
    coinPileHeight: pick('coinPileHeight'),
    grassHeight: pick('grassHeight'),
    vergeFenceHeight: pick('vergeFenceHeight'),
    swordLength: pick('swordLength'),
    bannerHeight: pick('bannerHeight'),
  };
}

async function loadScene(absPath) {
  const loader = new GLTFLoader();
  const data = readFileSync(absPath);
  const ab = data.buffer.slice(
    data.byteOffset,
    data.byteOffset + data.byteLength,
  );
  const resourcePath = pathToFileURL(dirname(absPath) + '/').href;
  const gltf = await new Promise((resolve, reject) => {
    loader.parse(ab, resourcePath, resolve, reject);
  });
  return gltf.scene;
}

function measureHeight(root) {
  const box = new Box3().setFromObject(root);
  const size = new Vector3();
  box.getSize(size);
  return size.y;
}

function measureScaledAabb(root, scale, rotY) {
  const g = new Group();
  const clone = root.clone(true);
  clone.scale.setScalar(scale);
  clone.rotation.y = rotY;
  g.add(clone);
  let box = new Box3().setFromObject(g);
  const center = new Vector3();
  box.getCenter(center);
  clone.position.x -= center.x;
  clone.position.z -= center.z;
  clone.position.y -= box.min.y;
  box = new Box3().setFromObject(g);
  const size = new Vector3();
  box.getSize(size);
  return { size, box };
}

async function main() {
  const world = readWorldHeights();
  const table = JSON.parse(readFileSync(tablePath, 'utf8'));

  console.log('World targets:', world);

  for (const [id, entry] of Object.entries(table.assets)) {
    const abs = join(repoRoot, entry.path);
    if (!existsSync(abs)) {
      throw new Error(`Missing asset file for ${id}: ${abs}`);
    }
    const scene = await loadScene(abs);
    const height = measureHeight(scene);
    const target = world[entry.targetKey];
    if (!(target > 0)) {
      throw new Error(`No world target for ${entry.targetKey}`);
    }
    entry.nativeHeight = Number(height.toFixed(4));
    entry.runtimeScale = Number((target / height).toFixed(4));
    entry.notes = `native Y=${entry.nativeHeight}m → ${entry.targetKey}=${target}m (scale ${entry.runtimeScale})`;
    console.log(
      `${id}: native=${entry.nativeHeight} target=${target} scale=${entry.runtimeScale}`,
    );
  }

  const fenceId = 'shipped-fence-wood-straight';
  const gateId = 'shipped-fence-wood-straight-gate';
  const fenceScene = await loadScene(join(repoRoot, table.assets[fenceId].path));
  const gateScene = await loadScene(join(repoRoot, table.assets[gateId].path));
  const fenceScale = table.assets[fenceId].runtimeScale;
  const gateScale = table.assets[gateId].runtimeScale;
  const faceApproach = Math.PI / 2;

  const fenceAabb = measureScaledAabb(fenceScene, fenceScale, faceApproach);
  const gateAabb = measureScaledAabb(gateScene, gateScale, faceApproach);

  console.log('Scaled fence AABB size:', fenceAabb.size.toArray());
  console.log('Scaled gate AABB size:', gateAabb.size.toArray());

  const fw = fenceAabb.size.x;
  const fh = fenceAabb.size.y;
  const fd = Math.max(fenceAabb.size.z, 0.4);
  const wingHalfX = Number((fw * 0.35).toFixed(3));
  const wingHalfY = Number((fh / 2).toFixed(3));
  const wingHalfZ = Number((Math.max(fd, 0.5) / 2).toFixed(3));
  const wingY = wingHalfY;
  const lintelHalfY = Number(Math.max(0.35, fh * 0.12).toFixed(3));
  const lintelY = Number((fh - lintelHalfY).toFixed(3));
  const lintelHalfX = Number(
    (Math.max(gateAabb.size.x, fw * 1.2) / 2).toFixed(3),
  );
  const sideHalfX = Number((Math.max(fd, 0.6) / 2 + 0.15).toFixed(3));
  const sideHalfY = Number((fh * 0.42).toFixed(3));
  const sideHalfZ = 4;
  const sideY = sideHalfY;

  if (gateAabb.size.y + 1e-3 < world.doorClearance) {
    console.warn(
      `WARN: scaled gate height ${gateAabb.size.y} < doorClearance ${world.doorClearance}`,
    );
  } else {
    console.log(
      `Gate height ${gateAabb.size.y.toFixed(2)}m >= doorClearance ${world.doorClearance}m`,
    );
  }

  const sideHalfZLong = 8;
  const rearHalfX = 6;

  /**
   * Local box template at prop feet: halfExtents + center [0, hy, 0].
   * Optional footprintY / xzScale shrink building AABBs (eaves inflate XZ).
   */
  function localBoxFromAabb(size, notes, { footprintY, xzScale = 1 } = {}) {
    const hx = Number(((size.x / 2) * xzScale).toFixed(3));
    const hz = Number(((size.z / 2) * xzScale).toFixed(3));
    const hy = Number(
      (footprintY != null ? footprintY / 2 : size.y / 2).toFixed(3),
    );
    return {
      shape: 'box',
      halfExtents: [hx, hy, hz],
      position: [0, hy, 0],
      rotationY: 0,
      notes,
    };
  }

  async function measureAssetAabb(assetId) {
    const entry = table.assets[assetId];
    const scene = await loadScene(join(repoRoot, entry.path));
    return measureScaledAabb(scene, entry.runtimeScale, 0);
  }

  const barrelAabb = await measureAssetAabb('shipped-barrel');
  const crateAabb = await measureAssetAabb('shipped-crate-wooden');
  const wagonAabb = await measureAssetAabb('shipped-prop-wagon');
  const houseAabb = await measureAssetAabb('shipped-house');
  const towerAabb = await measureAssetAabb('shipped-watchtower');
  const thinTreeAabb = await measureAssetAabb('shipped-tree-thin-fall');

  const FOOTPRINT_Y = 1.4;
  /** Buildings: shrink XZ so roof eaves don't jam the gate throat. */
  const BUILDING_XZ_SCALE = 0.65;
  const trunkRadius = Number(
    Math.min(
      0.35,
      Math.max(0.22, Math.min(thinTreeAabb.size.x, thinTreeAabb.size.z) / 5),
    ).toFixed(3),
  );
  const trunkHalf = Number(
    Math.min(1.1, Math.max(0.55, thinTreeAabb.size.y * 0.12)).toFixed(3),
  );
  const trunkCenterY = Number((trunkHalf + trunkRadius).toFixed(3));

  console.log('Prop AABB sizes:', {
    barrel: barrelAabb.size.toArray(),
    crate: crateAabb.size.toArray(),
    wagon: wagonAabb.size.toArray(),
    house: houseAabb.size.toArray(),
    tower: towerAabb.size.toArray(),
    thinTree: thinTreeAabb.size.toArray(),
  });

  Object.assign(table.colliders, {
    'gate-wing-left': {
      halfExtents: [wingHalfX, wingHalfY, wingHalfZ],
      position: [-3.2, wingY, -24],
      rotationY: 0,
      notes: `from fence AABB @ scale ${fenceScale}`,
    },
    'gate-wing-right': {
      halfExtents: [wingHalfX, wingHalfY, wingHalfZ],
      position: [3.2, wingY, -24],
      rotationY: 0,
      notes: `from fence AABB @ scale ${fenceScale}`,
    },
    'gate-lintel': {
      halfExtents: [lintelHalfX, lintelHalfY, wingHalfZ],
      position: [0, lintelY, -24],
      rotationY: 0,
      notes: `from gate/fence AABB @ scale ${gateScale}`,
    },
    'gate-floor': {
      halfExtents: [1.75, 0.25, 2],
      position: [0, 0.25, -22],
      rotationY: 0,
      notes: 'approach slab under gate opening',
    },
    'palisade-left': {
      halfExtents: [sideHalfX, wingHalfY, sideHalfZLong],
      position: [-8.5, wingY, -20],
      rotationY: 0.08,
      notes: `continuous side wall @ scale ${fenceScale}`,
    },
    'palisade-right': {
      halfExtents: [sideHalfX, wingHalfY, sideHalfZLong],
      position: [8.5, wingY, -20],
      rotationY: -0.08,
      notes: `continuous side wall @ scale ${fenceScale}`,
    },
    'palisade-rear-left': {
      halfExtents: [rearHalfX, wingHalfY, wingHalfZ + 0.15],
      position: [-8, wingY, -34],
      rotationY: 0,
      notes: `rear Sich wall left @ scale ${fenceScale}`,
    },
    'palisade-rear-right': {
      halfExtents: [rearHalfX, wingHalfY, wingHalfZ + 0.15],
      position: [8, wingY, -34],
      rotationY: 0,
      notes: `rear Sich wall right @ scale ${fenceScale}`,
    },
    'prop-barrel': localBoxFromAabb(
      barrelAabb.size,
      `local barrel @ propHeight scale ${table.assets['shipped-barrel'].runtimeScale}`,
    ),
    'prop-crate': localBoxFromAabb(
      crateAabb.size,
      `local crate @ propHeight scale ${table.assets['shipped-crate-wooden'].runtimeScale}`,
    ),
    'prop-wagon': localBoxFromAabb(
      wagonAabb.size,
      `local wagon @ propHeight scale ${table.assets['shipped-prop-wagon'].runtimeScale}`,
    ),
    'prop-house': localBoxFromAabb(
      houseAabb.size,
      `local house footprint Y=${FOOTPRINT_Y}m xz*${BUILDING_XZ_SCALE} @ houseHeight`,
      { footprintY: FOOTPRINT_Y, xzScale: BUILDING_XZ_SCALE },
    ),
    'prop-watchtower': localBoxFromAabb(
      towerAabb.size,
      `local watchtower footprint Y=${FOOTPRINT_Y}m xz*${BUILDING_XZ_SCALE} @ watchtowerHeight`,
      { footprintY: FOOTPRINT_Y, xzScale: BUILDING_XZ_SCALE },
    ),
    'prop-tree-trunk': {
      shape: 'capsule',
      capsuleHalfHeight: trunkHalf,
      capsuleRadius: trunkRadius,
      position: [0, trunkCenterY, 0],
      rotationY: 0,
      notes: `local trunk from thin-tree AABB @ treeCanopyMin (r=${trunkRadius})`,
    },
  });

  writeFileSync(tablePath, `${JSON.stringify(table, null, 2)}\n`);
  console.log(`Wrote ${tablePath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
