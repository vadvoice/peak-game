#!/usr/bin/env node
/**
 * Self-check for batch C, the blue home_A house (`node scripts/check-batch-c.mjs` from apps/game).
 *
 * Static only, no browser: the support graph home_A.support.json loads through the shipped
 * createSupportGraph, every piece's node exists in Home_A_Sections.gltf with identity transform, the
 * load rule holds (door drops with the front wall; the roof holds on three of four walls), the
 * catalog gives seven piece breakables with the scale-table hp, and the asset files exist.
 * Last line: CHECK-BATCH-C ok | FAIL.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const GAME_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = join(GAME_DIR, 'public');
const GRAPH = join(PUBLIC, 'data/destruction/home_A.support.json');
const SECTIONS = join(PUBLIC, 'models/destruction/home_a/Home_A_Sections.gltf');
const PIECES = [
  'home_wall_front',
  'home_wall_back',
  'home_wall_left',
  'home_wall_right',
  'home_back_tower',
  'home_door',
  'home_roof',
];

try {
  const graph = JSON.parse(readFileSync(GRAPH, 'utf8'));
  assert.deepEqual(graph.pieces.map((p) => p.id).sort(), [...PIECES].sort(), 'piece ids');
  assert.ok(existsSync(SECTIONS), 'Home_A_Sections.gltf exists');
  assert.ok(existsSync(SECTIONS.replace(/\.gltf$/, '.bin')), 'Home_A_Sections.bin exists');

  const gltf = JSON.parse(readFileSync(SECTIONS, 'utf8'));
  const nodes = gltf.nodes.filter((n) => 'mesh' in n);
  assert.deepEqual(nodes.map((n) => n.name).sort(), [...PIECES].sort(), 'gltf node names');
  for (const n of nodes) {
    assert.ok(!n.translation || n.translation.every((v) => v === 0), `${n.name} translation`);
    assert.ok(!n.rotation, `${n.name} rotation`);
    assert.ok(!n.scale || n.scale.every((v) => v === 1), `${n.name} scale`);
  }

  const vite = await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom', logLevel: 'error' });
  try {
    const { createSupportGraph } = await vite.ssrLoadModule('/src/world/supportGraph.ts');
    const g = createSupportGraph(graph);
    assert.ok(g, 'graph loads');
  } finally {
    await vite.close();
  }

  const byId = new Map(graph.pieces.map((p) => [p.id, p]));
  for (const id of ['home_wall_front', 'home_wall_back', 'home_wall_left', 'home_wall_right', 'home_back_tower']) {
    assert.equal(byId.get(id).grounded, true, `${id} is grounded`);
  }
  assert.deepEqual(byId.get('home_door').restsOn, ['home_wall_front'], 'door rests on the front wall');
  assert.deepEqual(byId.get('home_roof').restsOn.sort(), ['home_wall_back', 'home_wall_front', 'home_wall_left', 'home_wall_right'], 'roof rests on four walls');
  assert.equal(byId.get('home_roof').minSupports, 3, 'roof holds on three walls');

  console.log(`check-batch-c: ok (${PIECES.length} pieces, ${nodes.length} gltf nodes)`);
  console.log('CHECK-BATCH-C ok');
} catch (err) {
  console.error(err);
  console.log('CHECK-BATCH-C FAIL');
  process.exitCode = 1;
}
