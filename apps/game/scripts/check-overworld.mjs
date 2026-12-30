// Self-check for the overworld map data: `pnpm --filter @peak/game check-overworld`.
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({
  server: { middlewareMode: true, ws: false },
  appType: 'custom',
  logLevel: 'error',
});
try {
  const { OVERWORLD_TUNING: T } = await vite.ssrLoadModule('@peak/game-config');
  const G = await vite.ssrLoadModule('/src/overworld/geo.ts');

  // Projection: the origin is the map centre; north is -z; longitude shrinks with cos(lat).
  const o = G.project(G.MAP_ORIGIN[0], G.MAP_ORIGIN[1]);
  assert.ok(Math.abs(o.x) < 1e-9 && Math.abs(o.z) < 1e-9, 'origin projects to (0,0)');
  assert.ok(G.project(G.MAP_ORIGIN[0], G.MAP_ORIGIN[1] + 1).z < 0, 'north is -z');
  assert.ok(G.project(G.MAP_ORIGIN[0] + 1, G.MAP_ORIGIN[1]).x > 0, 'east is +x');

  // Point-in-ring: simple square and a point outside.
  const sq = [[0, 0], [2, 0], [2, 2], [0, 2]];
  assert.equal(G.pointInRing(1, 1, sq), true, 'inside square');
  assert.equal(G.pointInRing(3, 1, sq), false, 'outside square');

  // Rings are real polygons with enough vertices.
  for (const ring of G.GREATER_UKRAINE) assert.ok(ring.length >= 3, 'territory ring has vertices');
  assert.ok(G.BLACK_SEA.length >= 3, 'sea ring has vertices');

  // Every signal lies inside the territory, within the walkable disc, and ids are unique.
  const ids = new Set();
  for (const s of G.DISTRESS_SIGNALS) {
    assert.ok(!ids.has(s.id), `unique id ${s.id}`);
    ids.add(s.id);
    const inside = G.GREATER_UKRAINE.some((ring) => G.pointInRing(s.lon, s.lat, ring));
    assert.ok(inside, `${s.name} sits inside the territory`);
    const p = G.signalPlane(s);
    assert.ok(Math.hypot(p.x, p.z) < T.map.worldRadius, `${s.name} is reachable inside the world radius`);
  }
  assert.ok(G.DISTRESS_SIGNALS.length >= 6, 'enough distress signals to explore');
  assert.equal(G.DISTRESS_SIGNALS.length, 11, 'eleven signals: nine hand-built and two generated (wild field, Inhul ford)');

  // The generated signals route to world.html; the others keep the strip.
  const wild = G.DISTRESS_SIGNALS.find((s) => s.id === 'wild-field');
  assert.ok(wild, 'wild-field signal exists');
  assert.equal(G.missionUrl(wild), '/world.html?mission=wild-field', 'wild-field routes to world.html');
  const ford = G.DISTRESS_SIGNALS.find((s) => s.id === 'ford-ambush');
  assert.ok(ford, 'ford-ambush signal exists');
  assert.equal(G.missionUrl(ford), '/world.html?mission=ford-ambush', 'ford-ambush routes to world.html');
  const fp = G.signalPlane(ford);
  const wp = G.signalPlane(wild);
  assert.ok(Math.hypot(fp.x - wp.x, fp.z - wp.z) > 5, 'ford-ambush sits apart from wild-field');
  assert.equal(G.missionUrl(G.DISTRESS_SIGNALS.find((s) => s.id === 'lviv')), '/strip.html?mission=lviv', 'lviv keeps the strip route');

  // Hot fronts (red) lie on the northern, eastern or southern border, and there are several.
  const hot = G.DISTRESS_SIGNALS.filter((x) => x.hot);
  assert.ok(hot.length >= 3, 'several signals are burning fronts');
  for (const s of hot) {
    const onFront = s.lat > 50.5 || s.lon > 35 || s.lat < 46.5;
    assert.ok(onFront, `${s.name} is on the north, east or south front`);
  }

  // Walkable disc sits inside the surrounding lands; dark matter lies beyond.
  assert.ok(T.map.worldRadius < T.map.surroundRadius, 'walkable disc inside surrounding lands');
  assert.ok(T.darkMatter.radius > T.map.surroundRadius, 'dark matter beyond the lands');
  assert.ok(T.answerRange < T.hero.walkSpeed * 2, 'answer range is a few steps');

  // Liberation: records once per known id, drops unknown ids, survives corrupt storage.
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
  };
  const L = await vite.ssrLoadModule('/src/overworld/liberation.ts');
  assert.equal(L.readLiberated().size, 0, 'nothing answered at first');
  assert.equal(L.markLiberated('lviv'), true, 'first win is new');
  assert.equal(L.markLiberated('lviv'), false, 'second win is not new');
  assert.equal(L.markLiberated('nowhere'), false, 'unknown id is refused');
  assert.deepEqual([...L.readLiberated()], ['lviv'], 'only the known id is stored');
  store.set(L.LIBERATED_KEY, '{not json');
  assert.equal(L.readLiberated().size, 0, 'corrupt storage reads as empty');
  store.set(L.LIBERATED_KEY, JSON.stringify(['kyiv', 42, 'bogus']));
  assert.deepEqual([...L.readLiberated()], ['kyiv'], 'bad entries are dropped');

  console.log('check-overworld: ok');
} finally {
  await vite.close();
}
