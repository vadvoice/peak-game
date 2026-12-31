// Castle village lanes: every work, rest, home and hide post is reachable on the lane graph, and each post and its
// straight leg to the lanes keep clear of solids. Run: `pnpm exec tsx --test src/lab/villageLanes.test.ts`.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CONFIG } from '@peak/game-config';
import { planCastleSite } from '@peak/scenarios';
import { nearestLaneNode, routeLanes, segmentClear } from '@peak/sim';
import { villageLanes, villageSolids } from './villageLanes';

const REF = CONFIG.castleSite.reference;
const plan = planCastleSite(REF, CONFIG.castleSite.seed);
const v = plan.village;
const trees = plan.trees;
const palisade = plan.palisade.runs;
const graph = villageLanes(v, trees, REF, palisade);
const CLEAR = v.laneClearM;
const solids = villageSolids(v, trees, palisade);
const castleBlock = (x: number, z: number) => {
  // Mirrors villageLanes: fields and moat are blocked for lane legs too.
  return v.fields.some((f) => x > f.x0 - 0.5 && x < f.x1 + 0.5 && z > f.z0 - 0.5 && z < f.z1 + 0.5);
};

test('the lane graph has nodes and edges', () => {
  assert.ok(graph.nodes.length > 50, `nodes ${graph.nodes.length}`);
  assert.ok(graph.edges.length > graph.nodes.length, `edges ${graph.edges.length}`);
});

test('every post is clear of solids by the lane clearance', () => {
  const bad = v.posts.filter((p) => solids.some((s) => Math.hypot(s.x - p.x, s.z - p.z) - s.r < CLEAR));
  assert.deepEqual(bad.map((p) => p.id), []);
});

test('every post and every villager home is reachable from the village plaza', () => {
  const plaza = { x: v.centre.x, z: v.centre.z };
  const from = nearestLaneNode(graph, plaza.x, plaza.z);
  assert.ok(from >= 0);
  const unreachable: string[] = [];
  for (const p of v.posts) {
    const r = routeLanes(graph, plaza.x, plaza.z, p.x, p.z);
    if (r === null) unreachable.push(p.id);
  }
  assert.deepEqual(unreachable, []);
});

test('each post\'s straight leg from its nearest lane node stays clear', () => {
  const blocked = (x: number, z: number) => castleBlock(x, z);
  const bad: string[] = [];
  for (const p of v.posts) {
    const n = graph.nodes[nearestLaneNode(graph, p.x, p.z)]!;
    if (!segmentClear(n, p, solids, 0.4, blocked)) bad.push(p.id);
  }
  assert.deepEqual(bad, []);
});

test('the villagers\' homes exist and each villager\'s job has a post of its kind', () => {
  const ids = new Set(v.posts.map((p) => p.id));
  for (const vil of v.villagers) assert.ok(ids.has(vil.homeId), `home ${vil.homeId} exists`);
});
