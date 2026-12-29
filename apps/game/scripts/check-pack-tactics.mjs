// Self-check for hostile pack tactics: flank bearings spread across the pack, knockdown token bonus,
// and combo tables (3+ beats, one knockdown finisher on the brute). Pure logic, no browser.
// Run: `pnpm --filter @peak/game check-pack-tactics`.
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({
  server: { middlewareMode: true, ws: false },
  appType: 'custom',
  logLevel: 'error',
});
try {
  const { createAttackTokens } = await vite.ssrLoadModule('/src/ai/enemyBrain.ts');
  const { CONFIG } = await vite.ssrLoadModule('@peak/game-config');
  const deg = (r) => Math.round((r * 180) / Math.PI);
  const PI = Math.PI;

  // Flank bearings: each attacker on one target gets its own side, nearest to its preference.
  const hero = { isMainCharacter: true, alive: true, position: () => ({ x: 0, y: 0, z: 0 }) };
  const t = createAttackTokens();
  const guardA = t.flankBearing(1, hero, PI / 2);
  const guardB = t.flankBearing(2, hero, -PI / 2);
  assert.equal(deg(guardA), 90, 'first guard takes its preferred flank');
  assert.equal(deg(guardB), -90, 'second guard takes the opposite flank');
  const raider = t.flankBearing(3, hero, PI);
  assert.equal(deg(raider), 180, 'raider goes behind when free');
  const raider2 = t.flankBearing(4, hero, PI);
  assert.ok(Math.abs(raider2 - raider) >= 0.2 * PI - 1e-9, 'second raider does not stack on the first');
  assert.equal(t.flankBearing(3, hero, -PI / 2), raider, 'bearing is sticky per target');
  t.release(3);
  assert.notEqual(t.flankBearing(3, hero, -PI / 2), undefined);

  // Token cap: a knocked-down hero takes the bonus attacker; a standing one does not.
  const cap = CONFIG.enemy.maxAttackersOnMainCharacter;
  const tokens = createAttackTokens();
  const standing = { isMainCharacter: true, alive: true, position: () => ({ x: 0, y: 0, z: 0 }) };
  for (let i = 0; i < cap; i++) assert.ok(tokens.tryClaim(100 + i, standing));
  assert.equal(tokens.tryClaim(200, standing), false, 'standing hero keeps the normal cap');
  const down = { isMainCharacter: true, knockedDown: true, alive: true, position: () => ({ x: 0, y: 0, z: 0 }) };
  for (let i = 0; i < cap + CONFIG.enemy.knockdownAttackerBonus; i++) {
    assert.ok(tokens.tryClaim(300 + i, down), `knocked-down hero takes attacker ${i + 1}`);
  }
  assert.equal(tokens.tryClaim(400, down), false, 'knockdown cap is capped too');

  // Combo tables: every archetype strings 3+ beats, damage sums near 1, one knockdown finisher on the brute.
  for (const [name, row] of Object.entries(CONFIG.enemy.archetypes)) {
    const steps = row.meleeSteps;
    assert.ok(steps.length >= 3, `${name} has a 3+ beat string`);
    const sum = steps.reduce((a, s) => a + s.damageScale, 0);
    assert.ok(Math.abs(sum - 1) < 0.05, `${name} damage scales sum to ~1 (got ${sum.toFixed(2)})`);
    for (const s of steps) {
      assert.ok(s.clipTimeScale > 0 && s.clipStrikeAt > 0, `${name}/${s.id} has clip timing`);
    }
  }
  const finishers = Object.entries(CONFIG.enemy.archetypes).flatMap(([name, row]) =>
    row.meleeSteps.filter((s) => s.knockdown).map((s) => `${name}/${s.id}`),
  );
  assert.deepEqual(finishers, ['twoHandBrute/chop2h'], 'only the brute finisher knocks down');

  console.log('check-pack-tactics: ok');
} finally {
  await vite.close();
}
