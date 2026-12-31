import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CONFIG } from '../config';
import { SCALE_TABLE } from '../scaleTable';
import { OBJECT_LIBRARY, assertObjectLibrary, objectDefProblems } from './index';
import { STRUCTURE_OBJECTS } from './structures';
import type { ObjectDef } from './types';

const STRUCTURES: Record<string, ObjectDef> = STRUCTURE_OBJECTS;

const PUBLIC = fileURLToPath(new URL('../../../../apps/game/public', import.meta.url));
const publicExists = (url: string) => existsSync(`${PUBLIC}${url}`);

test('every collapse graph file exists, and house uses the house graph', () => {
  for (const [id, def] of Object.entries(STRUCTURES)) {
    if (def.breakage?.mode !== 'collapse') continue;
    const file = `/data/destruction/${def.breakage.graph}.support.json`;
    assert.ok(publicExists(file), `${id}: missing ${file}`);
  }
  assert.equal(STRUCTURES.house!.breakage?.mode === 'collapse' && STRUCTURES.house!.breakage.graph, 'house');
});

test('every model and ground layer model exists under apps/game/public', () => {
  for (const [id, def] of Object.entries(STRUCTURES)) {
    for (const url of [def.model, def.groundLayer?.model]) {
      if (url) assert.ok(publicExists(url), `${id}: missing ${url}`);
    }
  }
});

test('every breakage collider is a destructible prop-destruction-* with hp > 0', () => {
  for (const [id, def] of Object.entries(STRUCTURES)) {
    if (!def.breakage || !('collider' in def.breakage)) continue;
    const c = def.breakage.collider;
    assert.ok(c.startsWith('prop-destruction-'), `${id}: ${c} is not a prop-destruction-* collider`);
    const row = SCALE_TABLE.colliders[c];
    assert.ok(row, `${id}: collider ${c} not in scale-table`);
    assert.equal(row.destructible, true, `${id}: ${c} is not destructible`);
    assert.ok((row.hp ?? 0) > 0, `${id}: ${c} has no hp`);
  }
});

test('each castle kit unit is a solid, non-breakable model that exists', () => {
  const units = ['castle_wall_straight', 'castle_wall_corner', 'castle_wall_gate', 'castle_tower_square'];
  for (const id of units) {
    const def = STRUCTURES[id];
    assert.ok(def, `${id}: missing from STRUCTURE_OBJECTS`);
    assert.ok(def.model && publicExists(def.model), `${id}: missing model ${def.model}`);
    assert.equal(def.solid, true, `${id}: must be solid`);
    assert.equal(def.breakable, false, `${id}: must not be breakable`);
  }
});

test('the object library passes its rules', () => {
  assert.doesNotThrow(() => assertObjectLibrary(OBJECT_LIBRARY));
});

// Scale rows and glb files for the fell trees and castle units.
const FELL_TREE_IDS = ['oak', 'tree_thin', 'tree_cone', 'tree_fat', 'tree_tall', 'tree_simple', 'tree_detailed', 'tree_kaykit_a', 'tree_kaykit_b', 'tree_kaykit_c'];
const CASTLE_UNIT_IDS = ['castle_wall_straight', 'castle_wall_corner', 'castle_wall_gate', 'castle_tower_square'];
const SCALE_TOLERANCE = 1e-3;
const CASTLE_NATIVE_HEIGHT = 1.31;

/** Reads a GLB header and JSON chunk; throws on a short or non-GLB file. */
function readGlbJson(file: string): { magic: string; version: number; json: { nodes?: { name?: string }[] } } {
  const buf = readFileSync(file);
  const magic = buf.toString('ascii', 0, 4);
  const version = buf.readUInt32LE(4);
  const chunkLength = buf.readUInt32LE(12);
  const chunkType = buf.readUInt32LE(16);
  assert.equal(chunkType, 0x4e4f534a, `${file}: first chunk must be JSON`);
  return { magic, version, json: JSON.parse(buf.toString('utf8', 20, 20 + chunkLength)) };
}

test('every fell tree is a breakable fell with a cut model that exists', () => {
  for (const id of FELL_TREE_IDS) {
    const def = STRUCTURES[id];
    assert.ok(def, `${id}: missing from STRUCTURE_OBJECTS`);
    assert.equal(def.breakage?.mode, 'fell', `${id}: must break by fell`);
    assert.equal(def.breakable, true, `${id}: must be breakable`);
    assert.equal(def.solid, true, `${id}: must be solid`);
    assert.ok(def.model && publicExists(def.model), `${id}: missing intact model ${def.model}`);
    const fellModel = def.breakage?.mode === 'fell' ? def.breakage.fellModel : '';
    assert.ok(fellModel && publicExists(fellModel), `${id}: missing cut model ${fellModel}`);
  }
});

test('every tree_* height asset has a scale row targeting a CONFIG.world key', () => {
  for (const id of FELL_TREE_IDS.filter((x) => x.startsWith('tree_'))) {
    const height = STRUCTURES[id]!.height;
    assert.ok(height && 'asset' in height, `${id}: height must be a scale-table asset`);
    const row = SCALE_TABLE.assets[height.asset];
    assert.ok(row, `${id}: scale row ${height.asset} missing`);
    assert.ok(row.targetKey in CONFIG.world, `${id}: targetKey ${row.targetKey} is not a CONFIG.world key`);
  }
});

test('oak keeps its canopy height key and no scale-table asset', () => {
  const oak = STRUCTURES.oak!;
  assert.deepEqual(oak.height, { key: 'treeCanopyMin' });
  assert.ok(oak.height && 'key' in oak.height && oak.height.key in CONFIG.world);
});

test('every fell tree runtimeScale equals targetHeight / nativeHeight', () => {
  for (const id of FELL_TREE_IDS.filter((x) => x.startsWith('tree_'))) {
    const height = STRUCTURES[id]!.height;
    if (!height || !('asset' in height)) continue;
    const row = SCALE_TABLE.assets[height.asset]!;
    const target = CONFIG.world[row.targetKey];
    assert.ok(
      Math.abs(row.runtimeScale - target / row.nativeHeight) < SCALE_TOLERANCE,
      `${id}: runtimeScale ${row.runtimeScale} != ${target}/${row.nativeHeight}`,
    );
  }
});

test('each castle unit has a scale row with the castle native height', () => {
  for (const id of CASTLE_UNIT_IDS) {
    const height = STRUCTURES[id]!.height;
    assert.ok(height && 'asset' in height, `${id}: height must be a scale-table asset`);
    const row = SCALE_TABLE.assets[height.asset];
    assert.ok(row, `${id}: scale row ${height.asset} missing`);
    assert.equal(row.nativeHeight, CASTLE_NATIVE_HEIGHT, `${id}: nativeHeight`);
  }
});

test('castle wall units target castleWallHeight and the tower targets castleTowerHeight', () => {
  for (const id of CASTLE_UNIT_IDS) {
    const height = STRUCTURES[id]!.height as { asset: string };
    const row = SCALE_TABLE.assets[height.asset]!;
    const expected = id === 'castle_tower_square' ? 'castleTowerHeight' : 'castleWallHeight';
    assert.equal(row.targetKey, expected, `${id}: targetKey`);
  }
});

test('castle unit runtimeScale equals target / 1.31 within tolerance', () => {
  for (const id of CASTLE_UNIT_IDS) {
    const height = STRUCTURES[id]!.height as { asset: string };
    const row = SCALE_TABLE.assets[height.asset]!;
    const target = CONFIG.world[row.targetKey as 'castleWallHeight' | 'castleTowerHeight'];
    assert.ok(
      Math.abs(row.runtimeScale - target / CASTLE_NATIVE_HEIGHT) < SCALE_TOLERANCE,
      `${id}: runtimeScale ${row.runtimeScale} != ${target}/${CASTLE_NATIVE_HEIGHT}`,
    );
  }
});

test('each fell cut model is a glTF 2 file with stump, log and canopy nodes', () => {
  const dir = `${PUBLIC}/models/destruction`;
  const cut = readdirSync(dir).filter((f) => /^fell_.*\.glb$/.test(f) || f === 'oak_fell.glb');
  assert.ok(cut.length >= 10, `expected the fell set, found ${cut.length}`);
  for (const file of cut) {
    const glb = readGlbJson(`${dir}/${file}`);
    assert.equal(glb.magic, 'glTF', `${file}: magic`);
    assert.equal(glb.version, 2, `${file}: version`);
    const names = (glb.json.nodes ?? []).map((n) => n.name);
    for (const part of ['stump', 'log', 'canopy']) {
      assert.ok(names.includes(part), `${file}: missing node ${part}`);
    }
  }
});

test('each castle unit GLB is a glTF 2 file with at least one node', () => {
  for (const id of CASTLE_UNIT_IDS) {
    const glb = readGlbJson(`${PUBLIC}${STRUCTURES[id]!.model}`);
    assert.equal(glb.magic, 'glTF', `${id}: magic`);
    assert.equal(glb.version, 2, `${id}: version`);
    assert.ok((glb.json.nodes ?? []).length > 0, `${id}: no nodes`);
  }
});

test('a fell def with its cut model passes the rule check', () => {
  assert.deepEqual(objectDefProblems('oak', STRUCTURES.oak!), []);
});

test('a breakable def with no breakage spec fails the rule check', () => {
  const bad: ObjectDef = { model: '/models/nature/tree_oak_fall.glb', height: { key: 'treeCanopyMin' }, solid: true, breakable: true };
  assert.ok(objectDefProblems('bad', bad).some((p) => p.includes('breakable but no breakage spec')));
});

test('known gap: a fell def without fellModel is not rejected by the validator', () => {
  // The type requires fellModel, but objectDefProblems does not check it at runtime. Pinned so a fix shows up here.
  const noCut = { model: '/models/nature/tree_oak_fall.glb', height: { key: 'treeCanopyMin' }, solid: true, breakable: true, breakage: { mode: 'fell', collider: 'prop-destruction-oak' } } as unknown as ObjectDef;
  assert.deepEqual(objectDefProblems('noCut', noCut), []);
});
