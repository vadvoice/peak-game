// Self-check for the support-graph load rule and data: `pnpm --filter @peak/game check-support-graph`.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'vite';

const vite = await createServer({
  server: { middlewareMode: true, ws: false },
  appType: 'custom',
  logLevel: 'error',
});

const ground = (id) => ({ id, grounded: true, asset: '', position: [0, 0, 0] });
const on = (id, restsOn, minSupports) => ({
  id,
  grounded: false,
  restsOn,
  minSupports,
  asset: '',
  position: [0, 0, 0],
});

try {
  const { createSupportGraph } = await vite.ssrLoadModule(
    '/src/world/supportGraph.ts',
  );
  const graph = (...pieces) => createSupportGraph({ id: 'test', pieces });
  const lost = (g, id) => g.removePiece(id).sort();

  // Cascade, authored top first; repeated, already-lost and unknown ids are harmless.
  {
    const g = graph(on('T', ['M']), on('M', ['G']), ground('G'));
    assert.deepEqual(lost(g, 'G'), ['M', 'T']);
    assert.deepEqual(lost(g, 'G'), []);
    assert.deepEqual(lost(g, 'M'), ['T']);
    assert.deepEqual(lost(g, 'T'), []);
    assert.deepEqual(lost(g, 'nope'), []);
  }

  // Breaking a top piece leaves its carriers.
  assert.deepEqual(lost(graph(ground('G'), on('T', ['G'])), 'T'), []);

  // minSupports threshold: 2 of 3 holds, 1 of 3 falls; reset restores it.
  {
    const g = graph(ground('A'), ground('B'), ground('C'), on('R', ['A', 'B', 'C'], 2));
    for (let round = 0; round < 2; round += 1) {
      assert.deepEqual(lost(g, 'A'), []);
      assert.deepEqual(lost(g, 'B'), ['R']);
      assert.equal(g.isBroken('A'), true);
      g.reset();
      assert.equal(g.isBroken('A'), false);
    }
  }

  // Default minSupports: only the last support matters.
  {
    const g = graph(ground('A'), ground('B'), on('R', ['A', 'B']));
    assert.deepEqual(lost(g, 'A'), []);
    assert.deepEqual(lost(g, 'B'), ['R']);
  }

  // Standing side neighbours, below or above, do not carry load.
  {
    const g = graph(ground('A'), ground('B'), on('UA', ['A']), on('UB', ['B']), on('F', ['UA', 'UB']));
    assert.deepEqual(lost(g, 'A'), ['UA']);
  }

  // Stagger: farther pieces release later, mapped into [min, max]; links go both ways.
  {
    const g = graph(ground('G'), ground('H'), on('M', ['G', 'H'], 2), on('T', ['M']));
    const delays = (origin, ids) =>
      g.staggerDelays(origin, ids, 0.25, 0.75).map((d) => [d.id, d.delaySec]);
    assert.deepEqual(delays('G', ['T', 'M']), [['T', 0.75], ['M', 0.5]]);
    assert.deepEqual(delays('G', ['G', 'H']), [['G', 0.25], ['H', 0.75]]);
    assert.deepEqual(delays('G', []), []);
  }

  // Bad data throws at creation.
  assert.throws(() => graph(ground('G'), on('T', ['typo'])), /unknown piece typo/);
  assert.throws(() => graph(on('A', ['B']), on('B', ['A'])), /cycle/);
  assert.throws(() => graph(on('A', undefined)), /never stand/);
  assert.throws(() => graph(ground('G'), ground('G')), /duplicate/);
  assert.throws(() => graph(ground('G'), on('A', ['G', 'G'], 2)), /twice/);
  assert.throws(() => graph(ground('G'), on('A', ['G'], 2)), /never stand/);

  // Shipped data: creating each graph validates it.
  const dir = new URL('../public/data/destruction/', import.meta.url);
  const files = readdirSync(dir).filter((f) => f.endsWith('.support.json'));
  const shipped = new Map(
    files.map((f) => [f, createSupportGraph(JSON.parse(readFileSync(new URL(f, dir), 'utf8')))]),
  );

  // Shipped assets: files and node names exist, and openings leave wall on both sides
  // (one that reaches the edge is skipped silently and the doorway stays solid).
  for (const f of files) {
    for (const piece of JSON.parse(readFileSync(new URL(f, dir), 'utf8')).pieces) {
      const gltf = JSON.parse(readFileSync(new URL(`../public${piece.asset}`, import.meta.url), 'utf8'));
      if (piece.node) assert.ok(gltf.nodes.some((n) => n.name === piece.node), `${piece.id}: no node ${piece.node}`);
      if (!piece.opening) continue;
      const pos = gltf.meshes.flatMap((m) => m.primitives.map((p) => gltf.accessors[p.attributes.POSITION]));
      const minX = Math.min(...pos.map((a) => a.min[0]));
      const maxX = Math.max(...pos.map((a) => a.max[0]));
      assert.ok(piece.opening.min[0] > minX + 0.08 && piece.opening.max[0] < maxX - 0.08, `${f} ${piece.id}: opening too wide`);
    }
  }

  const wall = shipped.get('wall.support.json');
  assert.ok(wall, 'wall.support.json is missing');
  const doorLoad = ['floor_l1', 'g_door_leaf', 'g_door_trim', 'u_window'];
  assert.deepEqual(lost(wall, 'g_door'), doorLoad);
  for (const id of doorLoad) wall.removePiece(id);
  assert.deepEqual(lost(wall, 'g_corner_l'), ['u_corner_l']);
  wall.reset();
  assert.deepEqual(lost(wall, 'g_door_trim'), ['g_door_leaf']);
  wall.reset();
  for (const id of ['g_door_leaf', 'g_skirt_r']) {
    assert.deepEqual(lost(wall, id), [], `${id} must not carry load`);
  }
  assert.deepEqual(lost(wall, 'g_wall_r'), ['floor_l1', 'u_window_r']);

  // Watchtower: one missing base wedge holds; two adjacent ones drop their stacks and the parapet.
  {
    const tower = () =>
      createSupportGraph(JSON.parse(readFileSync(new URL('watchtower.support.json', dir), 'utf8')));
    const upper = ['tower_m1_0', 'tower_m1_1', 'tower_m2_0', 'tower_m2_1', 'tower_top'];
    assert.deepEqual(lost(tower(), 'tower_b_0'), [], 'one base wedge gone: the tower holds');
    const g = tower();
    assert.deepEqual(lost(g, 'tower_b_0'), []);
    assert.deepEqual(lost(g, 'tower_b_1'), upper, 'two adjacent base wedges: their stacks and the parapet fall');
    g.reset();
    assert.equal(g.isBroken('tower_top'), false, 'reset restores the tower');
    assert.deepEqual(lost(g, 'tower_b_1'), [], 'reset: one base wedge holds again');
    const all = tower();
    for (const id of ['tower_b_0', 'tower_b_1', 'tower_b_2']) lost(all, id);
    // removePiece reports every piece not standing so far, so the last call holds the whole fall.
    assert.deepEqual(lost(all, 'tower_b_3'), [
      'tower_m1_0', 'tower_m1_1', 'tower_m1_2', 'tower_m1_3',
      'tower_m2_0', 'tower_m2_1', 'tower_m2_2', 'tower_m2_3', 'tower_top',
    ], 'all four base wedges: all 13 pieces are down');
  }

  // Well (pilot): the frame's uprights carry the roof; the ring is ground-level and the base never breaks.
  {
    const wellText = readFileSync(new URL('well.support.json', dir), 'utf8');
    const data = JSON.parse(wellText);
    assert.equal(data.id, 'well_pilot');
    assert.equal(data.pieces.length, 3, 'well: 3 pieces (the ground base is not in the graph)');
    const gltf = JSON.parse(readFileSync(new URL('../public/models/destruction/well/Well_Sections.gltf', import.meta.url), 'utf8'));
    for (const piece of data.pieces) {
      assert.ok(gltf.nodes.some((n) => n.name === piece.id), `well ${piece.id}: no node ${piece.id} in ${piece.asset}`);
    }
    assert.ok(gltf.nodes.some((n) => n.name === 'well_base'), 'well: static base node exported');

    const g = createSupportGraph(data);
    assert.deepEqual(lost(g, 'well_ring'), [], 'ring gone: the frame still holds the roof');
    g.reset();
    assert.deepEqual(lost(g, 'well_frame'), ['well_roof'], 'frame gone: the roof falls');
  }

  // Market (pilot): the back posts and wall, with the front posts, carry the roof (any two); the canopy rests on the stand and crates.
  {
    const marketText = readFileSync(new URL('market.support.json', dir), 'utf8');
    const data = JSON.parse(marketText);
    assert.equal(data.id, 'market_pilot');
    assert.equal(data.pieces.length, 8, 'market: 8 pieces (the ground base is not in the graph)');
    const gltf = JSON.parse(readFileSync(new URL('../public/models/destruction/market/Market_Sections.gltf', import.meta.url), 'utf8'));
    for (const piece of data.pieces) {
      assert.ok(gltf.nodes.some((n) => n.name === piece.id), `market ${piece.id}: no node ${piece.id} in ${piece.asset}`);
    }
    assert.ok(gltf.nodes.some((n) => n.name === 'market_base'), 'market: static base node exported');

    const g = createSupportGraph(data);
    assert.deepEqual(lost(g, 'market_posts_back'), [], 'one back post group gone: the roof holds on two supports');
    assert.deepEqual(lost(g, 'market_wall_back'), ['market_roof'], 'back wall and back posts gone: one support left, the roof falls');
    g.reset();
    assert.deepEqual(lost(g, 'market_crates_front'), [], 'front crates gone: the canopy holds on the stand');
    assert.deepEqual(lost(g, 'market_stand'), ['market_canopy'], 'stand gone too: the canopy falls');
  }

  // Lumbermill (pilot): walls carry the cabin and tower, posts and a wall carry the shed, the tower carries the cap.
  {
    const millText = readFileSync(new URL('lumbermill.support.json', dir), 'utf8');
    const mill = () => createSupportGraph(JSON.parse(millText));
    const data = JSON.parse(millText);
    assert.equal(data.id, 'lumbermill_pilot');
    assert.equal(data.pieces.length, 13, 'lumbermill: 13 pieces');
    const gltfs = new Map();
    for (const piece of data.pieces) {
      if (!gltfs.has(piece.asset)) {
        gltfs.set(piece.asset, JSON.parse(readFileSync(new URL(`../public${piece.asset}`, import.meta.url), 'utf8')));
      }
      const gltf = gltfs.get(piece.asset);
      assert.ok(gltf.nodes.some((n) => n.name === piece.id), `lumbermill ${piece.id}: no node ${piece.id} in ${piece.asset}`);
    }

    const g = mill();
    assert.deepEqual(lost(g, 'mill_wall_front'), [], 'one wall gone: the cabin and tower hold');
    g.reset();
    assert.deepEqual(lost(g, 'mill_wall_front'), []);
    assert.deepEqual(lost(g, 'mill_wall_back'), ['mill_cap', 'mill_roof_cabin', 'mill_tower'], 'two opposite walls: cabin, tower and cap fall');
    g.reset();
    assert.deepEqual(lost(g, 'mill_post_front'), [], 'one post gone: the shed holds');
    assert.deepEqual(lost(g, 'mill_post_back'), ['mill_roof_shed'], 'both posts gone: the shed falls');
    g.reset();
    assert.deepEqual(lost(g, 'mill_post_front'), []);
    assert.deepEqual(lost(g, 'mill_wall_right'), ['mill_roof_shed'], 'post and side wall gone: the shed falls');
    g.reset();
    assert.deepEqual(lost(g, 'mill_tower'), ['mill_cap'], 'tower gone: only the cap falls');
    g.reset();
    assert.deepEqual(lost(g, 'mill_wall_front'), [], 'reset restores the mill');
    assert.equal(g.isBroken('mill_cap'), false);
  }

  const house = shipped.get('house.support.json');
  assert.ok(house, 'house.support.json is missing');
  assert.deepEqual(lost(house, 'left_1'), [], 'one side panel gone: the roof holds');
  assert.deepEqual(lost(house, 'left_0').sort(), ['roof_l_0', 'roof_l_1']);
  house.reset();
  assert.deepEqual(lost(house, 'front_door'), ['door_leaf', 'door_trim', 'lantern_front']);
  assert.deepEqual(lost(house, 'corner_fl').filter((id) => !id.startsWith('door')), ['gable_front', 'lantern_front']);

  console.log(`check-support-graph: ok (${files.join(', ')})`);
} finally {
  await vite.close();
}
