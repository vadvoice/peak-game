// Self-check for the house furniture layout: `pnpm --filter @peak/game check-house-layout`.
// Footprints come from the glTF bounds x the scale-table runtimeScale (the same uniform scale placeProp applies).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = new URL('..', import.meta.url);
const read = (rel) => JSON.parse(readFileSync(new URL(rel, root), 'utf8'));

const scale = read('../../packages/game-config/src/scale-table.json').assets;
const layout = read('public/data/destruction/house.furniture.json');

// Interior of the 4 x 6 m house (walls at x = ±2, z = ±3, about 0.2 m thick).
const ROOM = { minX: -1.8, maxX: 1.8, minZ: -2.8, maxZ: 2.8 };
// Clear walkway from the door (x = -1, z = 3) to the middle of the room.
const PATH = { minX: -1.4, maxX: -0.5, minZ: -0.3, maxZ: 2.8 };

/** glTF extents from POSITION accessor min/max, with node scale applied. */
function nativeSize(assetUrl) {
  const g = read(`public${assetUrl}`);
  // Only node scale is folded in; a kit with a matrix, rotation or translation fails loudly.
  let sc = [1, 1, 1];
  for (const node of g.nodes ?? []) {
    for (const k of ['matrix', 'translation', 'rotation']) {
      assert.ok(!(k in node), `${assetUrl}: node "${node.name}" has ${k}`);
    }
    if (node.scale) sc = sc.map((v, i) => v * node.scale[i]);
  }
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const mesh of g.meshes ?? []) {
    for (const prim of mesh.primitives ?? []) {
      const acc = g.accessors[prim.attributes.POSITION];
      for (let i = 0; i < 3; i++) {
        min[i] = Math.min(min[i], acc.min[i]);
        max[i] = Math.max(max[i], acc.max[i]);
      }
    }
  }
  return max.map((v, i) => (v - min[i]) * sc[i]);
}

const boxes = [];
for (const item of layout.items) {
  const entry = scale[item.scaleId];
  assert.ok(entry, `${item.id}: unknown scaleId ${item.scaleId}`);
  const [sx, sy, sz] = nativeSize(item.asset).map((v) => v * entry.runtimeScale);
  assert.ok(sy > 0, `${item.id}: empty bounds`);
  // Odd quarter turns swap the footprint axes.
  const turns = item.yaw / (Math.PI / 2);
  assert.ok(Math.abs(turns - Math.round(turns)) < 1e-3, `${item.id}: yaw is not a quarter turn`);
  const quarter = Math.round(turns) % 2 !== 0;
  const hx = (quarter ? sz : sx) / 2;
  const hz = (quarter ? sx : sz) / 2;
  boxes.push({ id: item.id, solid: item.solid, minX: item.x - hx, maxX: item.x + hx, minZ: item.z - hz, maxZ: item.z + hz });
}

const overlaps = (a, b) => a.minX < b.maxX && b.minX < a.maxX && a.minZ < b.maxZ && b.minZ < a.maxZ;
for (const b of boxes) {
  assert.ok(
    b.minX >= ROOM.minX && b.maxX <= ROOM.maxX && b.minZ >= ROOM.minZ && b.maxZ <= ROOM.maxZ,
    `${b.id}: footprint outside the room`,
  );
  if (b.solid) assert.ok(!overlaps(b, { ...PATH, solid: true }), `${b.id}: blocks the door path`);
}
for (let i = 0; i < boxes.length; i++) {
  for (let j = i + 1; j < boxes.length; j++) {
    if (!boxes[i].solid || !boxes[j].solid) continue;
    assert.ok(!overlaps(boxes[i], boxes[j]), `${boxes[i].id} overlaps ${boxes[j].id}`);
  }
}
console.log(`check-house-layout: ok (${boxes.length} items)`);
