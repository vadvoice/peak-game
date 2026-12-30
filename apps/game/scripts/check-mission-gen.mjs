// Self-check for the seeded mission generator: `node apps/game/scripts/check-mission-gen.mjs`.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const vite = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)),
  server: { middlewareMode: true, ws: false },
  appType: 'custom',
  logLevel: 'error',
});

try {
  const { missionGen, DEFAULT_MISSION_SEED } = await vite.ssrLoadModule('/src/world/missionGen.ts');
  const { CONFIG, assertGameConfig } = await vite.ssrLoadModule('@peak/game-config');

  const quiet = () => {};
  const gen = (seed) => missionGen(seed, quiet);
  const asConfig = (o) => ({
    ...CONFIG,
    landform: { ...CONFIG.landform, aps: o.landform.aps },
    fort: o.fort,
    overlook: { ...CONFIG.overlook, trigger: o.overlook.trigger },
    hub: { ...CONFIG.hub, houses: o.hub.houses },
  });

  // 1. Default seed reproduces the hand-authored config exactly.
  {
    const o = gen(DEFAULT_MISSION_SEED);
    assert.deepStrictEqual(o.fort, CONFIG.fort, 'default: fort');
    assert.deepStrictEqual(o.landform.aps, CONFIG.landform.aps, 'default: landform.aps');
    assert.deepStrictEqual(o.overlook.trigger, CONFIG.overlook.trigger, 'default: overlook.trigger');
    assert.deepStrictEqual(o.hub.houses, CONFIG.hub.houses, 'default: hub.houses');
  }

  // 2. 300 seeds all pass the real validator, with no rejected sub-seed.
  const SEEDS = 300;
  const outputs = [];
  let dropped = 0;
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    const rejects = [];
    const o = missionGen(seed, (r) => rejects.push(r));
    assert.deepEqual(rejects, [], `seed ${seed} needed a sub-seed retry: ${rejects[0]}`);
    assertGameConfig(asConfig(o));
    outputs.push(JSON.stringify(o));
    if (o.hub.houses.length < CONFIG.hub.houses.length) dropped += 1;
  }
  assert.ok(dropped > 0 && dropped < SEEDS, 'house drop should vary across seeds');

  // 3. Same seed, same output.
  for (const seed of [1, 7, 4242]) {
    assert.equal(JSON.stringify(gen(seed)), JSON.stringify(gen(seed)), `seed ${seed} not deterministic`);
  }

  // 4. Different seeds differ.
  assert.equal(new Set(outputs).size, SEEDS, 'seeds must produce distinct layouts');

  // 5. Gate stays on the road axis x=0, and the front wings leave the throat clear.
  // 6. No palisade piece enters the backdoor gap.
  const halfLen = (p, len) => ((p.runScale ?? 1) * len) / 2;
  const { fenceLenM, gateLenM } = CONFIG.fort.spacing;
  const throat = CONFIG.landform.pathHalfWidthM;
  for (let seed = 0; seed <= SEEDS; seed += 1) {
    const o = gen(seed);
    const gateZ = o.fort.entryGate.z;
    const gate = o.fort.palisade.find((p) => p.kind === 'gate');
    assert.equal(gate.x, 0, `seed ${seed}: gate off x=0`);
    assert.equal(o.fort.entryGate.x, 0, `seed ${seed}: entryGate off x=0`);
    assert.equal(o.fort.backdoor.x, 0, `seed ${seed}: backdoor off x=0`);
    assert.equal(o.landform.aps.hireHub.x, 0, `seed ${seed}: hub off road`);
    assert.equal(o.landform.aps.fortYard.x, 0, `seed ${seed}: fort yard off road`);
    const gapHalf = o.fort.backdoor.clearWidthM / 2;
    for (const p of o.fort.palisade) {
      if (p.kind === 'fence' && p.z === gateZ) {
        assert.ok(Math.abs(p.x) - halfLen(p, fenceLenM) >= throat, `seed ${seed}: front wing in throat`);
      }
      if (p.z === o.fort.backdoor.z) {
        const h = halfLen(p, fenceLenM);
        assert.ok(p.x - h >= gapHalf || p.x + h <= -gapHalf, `seed ${seed}: rear piece ${p.x} in backdoor gap`);
      }
    }
    // Overlook stays on the west side of the strip, inside the strip edge.
    const ot = o.overlook.trigger;
    assert.ok(ot.minX >= -CONFIG.landform.stripWidthM / 2 && ot.maxX < 0, `seed ${seed}: overlook off west ridge`);
  }

  // 7. Fixed garrison, duty posts and patrol points stay inside the palisade with body clearance.
  //    The generator's ranges only move walls outward from them; this catches a future range that would not.
  {
    const CLEAR_M = 0.3;
    const actors = [...CONFIG.encounter.hostiles, ...CONFIG.enemy.duty.posts];
    for (let seed = 0; seed <= SEEDS; seed += 1) {
      const f = gen(seed).fort;
      const half = f.spacing.fenceThickM / 2;
      const gateZ = CONFIG.landform.aps.fortYard.z + f.gateSouthOffsetM;
      const rearZ = CONFIG.landform.aps.fortYard.z - f.yardDepthM;
      const maxX = f.sideInsetM - half - CLEAR_M;
      for (const a of actors) {
        const name = a.id ?? a.homePostId;
        assert.ok(
          Math.abs(a.x) <= maxX && a.z >= rearZ + half + CLEAR_M && a.z <= gateZ - half - CLEAR_M,
          `seed ${seed}: ${name} at (${a.x}, ${a.z}) outside the palisade`,
        );
      }
    }
  }

  console.log(`check-mission-gen: ok (default seed exact, ${SEEDS} seeds valid, ${dropped} with a dropped house)`);
} finally {
  await vite.close();
}
