// Self-check for the shared break budget and keg blast: `node scripts/check-chaos.mjs`.
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({
  server: { middlewareMode: true, ws: false },
  appType: 'custom',
  logLevel: 'error',
});

try {
  const { createChaosBudget, blast } = await vite.ssrLoadModule(
    '/src/world/chaosBudget.ts',
  );
  const { CONFIG } = await vite.ssrLoadModule('@peak/game-config');
  const { collapseReleasesPerFrame: cap, chaos, keg } = CONFIG.destructionPilot;
  const DT = 1 / 60;
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`);

  // Hard cap, near-first, nothing lost.
  {
    const b = createChaosBudget();
    const ran = [];
    for (let i = 19; i >= 0; i -= 1) b.request(i, 0, () => ran.push(i));
    b.update(DT, 0, 0);
    assert.equal(ran.length, cap);
    assert.equal(b.takeSlot(), false, 'breaks and walls share one cap');
    for (let f = 0; f < 20; f += 1) b.update(DT, 0, 0);
    assert.deepEqual(ran, Array.from({ length: 20 }, (_, i) => i));
    assert.equal(b.pending(), 0);
    for (let i = 0; i < cap; i += 1) assert.equal(b.takeSlot(), true);
    assert.equal(b.takeSlot(), false, 'idle queue leaves walls the full cap');
  }

  // Ageing: a far job beats an endless stream of near ones once overdue.
  {
    const b = createChaosBudget();
    let waited = 0;
    let done = false;
    b.request(500, 0, () => (done = true));
    while (!done && waited < 1000) {
      for (let i = 0; i < cap; i += 1) b.request(1, 0, () => {});
      b.update(DT, 0, 0);
      waited += 1;
    }
    assert.ok(waited * DT > chaos.maxDelaySec, 'near jobs go first until overdue');
    assert.ok(waited * DT < chaos.maxDelaySec + 3 * DT, `waited ${waited} frames`);
  }

  // Fairness: long queue + hungry walls both progress every frame, cap fully used.
  {
    const b = createChaosBudget();
    let ran = 0;
    for (let i = 0; i < 500; i += 1) b.request(i, 0, () => (ran += 1));
    for (let f = 0; f < 20; f += 1) {
      const before = ran;
      b.update(DT, 0, 0);
      let walls = 0;
      while (b.takeSlot()) walls += 1;
      assert.equal(ran - before + walls, cap);
      assert.equal(walls, f === 0 ? 0 : Math.floor(cap / 2));
    }
    b.update(DT, 0, 0); // walls went quiet: their share is held for this frame only
    const before = ran;
    b.update(DT, 0, 0);
    assert.equal(ran - before, cap, 'unused wall share returns to breaks');
  }

  // clear() mid-run drops the rest; a request made after it waits a frame.
  {
    const b = createChaosBudget();
    const ran = [];
    b.request(0, 0, () => {
      ran.push('first');
      b.clear();
      b.request(0, 0, () => ran.push('later'));
    });
    b.request(1, 0, () => ran.push('dropped'));
    b.update(DT, 0, 0);
    assert.deepEqual(ran, ['first']);
    assert.equal(b.pending(), 1);
    b.update(DT, 0, 0);
    assert.deepEqual(ran, ['first', 'later']);
  }

  // isFar follows the viewer.
  {
    const b = createChaosBudget();
    b.update(DT, 100, 0);
    assert.equal(b.isFar(100 + chaos.farM - 1, 0), false);
    assert.equal(b.isFar(100 + chaos.farM + 1, 0), true);
  }

  const dummy = (x, z, half = 0) => {
    const t = {
      team: 'neutral',
      alive: true,
      hits: [],
      flashMaterials: [],
      position: () => ({ x, y: 0, z }),
      smashBounds: () =>
        half
          ? { minX: x - half, maxX: x + half, minY: 0, maxY: 1, minZ: z - 0.1, maxZ: z + 0.1 }
          : null,
      takeHit(hit) {
        t.hits.push(hit);
        return { hit: true, killed: false };
      },
    };
    return t;
  };

  // Falloff, direction, reach by bounds, and the alive re-check.
  {
    const b = createChaosBudget();
    const centre = dummy(0, 0);
    const mid = dummy(0, -keg.radiusM / 2);
    const edge = dummy(keg.radiusM, 0);
    const outside = dummy(keg.radiusM + 0.1, 0);
    const wide = dummy(-keg.radiusM - 1, 0, 2);
    const dies = dummy(1, 0);
    const all = [centre, mid, edge, outside, wide, dies];
    blast(b, all, 0, 0);
    dies.alive = false;
    b.update(DT, 0, 0);
    near(centre.hits[0].damage, keg.damage);
    near(Math.hypot(centre.hits[0].dirX, centre.hits[0].dirZ), 1);
    near(mid.hits[0].damage, keg.damage * 0.625);
    near(mid.hits[0].dirZ, -1);
    near(edge.hits[0].damage, keg.damage * 0.25);
    near(edge.hits[0].impulse, keg.impulse * 0.25);
    near(edge.hits[0].dirX, 1);
    assert.equal(edge.hits[0].stagger, true);
    assert.equal(outside.hits.length, 0);
    assert.equal(wide.hits.length, 1, 'range uses the nearest point on the bounds');
    near(wide.hits[0].dirX, -1);
    assert.equal(dies.hits.length, 0);
  }

  // 30 kegs in a 6 x 5 cluster, first one lit.
  {
    const b = createChaosBudget();
    const kegs = [];
    let broken = 0;
    for (let i = 0; i < 30; i += 1) {
      const t = dummy((i % 6) * 1.5, Math.floor(i / 6) * 1.5);
      t.breaks = 0;
      t.takeHit = () => {
        t.alive = false;
        t.breaks += 1;
        broken += 1;
        const { x, z } = t.position();
        blast(b, kegs, x, z);
        return { hit: true, killed: true, propBreak: true };
      };
      kegs.push(t);
    }
    kegs[0].takeHit();
    let frames = 0;
    while (broken < 30 && frames < 1000) {
      const before = broken;
      b.update(DT, 0, 0);
      assert.ok(broken - before <= cap, 'chain stays under the cap');
      frames += 1;
    }
    assert.ok(kegs.every((k) => k.breaks === 1));
    b.update(DT, 0, 0);
    assert.equal(b.pending(), 0, 'stale hits on dead kegs cost no slots');
    console.log(`check-chaos: 30-keg chain took ${frames} frames`);
  }

  console.log('check-chaos: ok');
} finally {
  await vite.close();
}
