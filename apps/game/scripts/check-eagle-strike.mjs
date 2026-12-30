// Self-check for the Diving Eagle path (pure math) and the strike gate: `node scripts/check-eagle-strike.mjs`.
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({
  server: { middlewareMode: true, ws: false },
  appType: 'custom',
  logLevel: 'error',
});
try {
  const P = await vite.ssrLoadModule('/src/feel/eaglePath.ts');
  const { EAGLE_TUNING } = await vite.ssrLoadModule('@peak/game-config');
  const S = EAGLE_TUNING.strike;

  const hero = { x: 3, y: 0.5, z: -2 };
  const facing = { x: 0.6, z: 0.8 }; // unit
  const target = { x: 12, y: 0.5, z: 14 };
  const pose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, flapAmp: 0, fold: 0, phase: 'approach' };
  const at = (phase, p) => {
    P.eaglePoseAt(phase, p, hero, facing, target, pose);
    return { ...pose };
  };
  const dist3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  const distXZ = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  const R = S.circleRadiusM;

  // Timeline: phases in order, impact after the last one.
  const phases = [];
  const out = { phase: 'approach', progress: 0 };
  for (let t = 0; t < P.EAGLE_STRIKE_SEC + 0.2; t += 0.01) {
    const ph = P.phaseAt(t, out);
    if (phases.at(-1) !== ph) phases.push(ph);
  }
  assert.deepEqual(phases, ['approach', 'circle', 'climb', 'fold', 'dive', 'impact']);
  assert.ok(Math.abs(P.EAGLE_STRIKE_SEC - (S.approachSec + S.circleSec + S.climbSec + S.foldSec + S.diveSec)) < 1e-9);

  // Approach: flies in from approachFromM out and ends at the circle start, distance shrinking to 0.
  const circleStart = at('circle', 0);
  assert.ok(Math.abs(distXZ(circleStart, hero) - R) < 1e-6, 'circle starts R from the hero');
  const origin = at('approach', 0);
  assert.ok(Math.abs(distXZ(origin, hero) - S.approachFromM) < 1e-6, 'approach starts approachFromM out');
  assert.ok(Math.abs(origin.y - (hero.y + S.approachAltM)) < 1e-6, 'approach starts at approachAltM');
  let prev = Infinity;
  for (let i = 0; i <= 100; i++) {
    const d = dist3(at('approach', i / 100), circleStart);
    assert.ok(d <= prev + 1e-9, `approach distance must not grow (p=${i / 100})`);
    prev = d;
  }
  assert.ok(prev < 1e-9, 'approach ends at the circle start');
  // Approach heading points at the hero (travel is -entry, facing is +facing).
  const mid = at('approach', 0.5);
  assert.ok(Math.abs(mid.yaw - Math.atan2(facing.x, facing.z)) < 1e-3, 'approach yaw: flies toward the hero');

  // Circle: one loop, stays R from the hero at circleAltM, and returns to its start within 1%.
  const loopEnd = at('circle', 1);
  assert.ok(Math.abs(dist3(loopEnd, circleStart)) <= 0.01 * R, 'circle closes within 1% of R');
  for (let i = 0; i <= 20; i++) {
    const q = at('circle', i / 20);
    assert.ok(Math.abs(distXZ(q, hero) - R) < 1e-6, 'circle keeps radius R');
    assert.ok(Math.abs(q.y - (hero.y + S.circleAltM)) < 1e-6, 'circle at circleAltM');
  }

  // Climb: rapid rise, ends at climbAltM above the hero.
  const climbEnd = at('climb', 1);
  assert.ok(Math.abs(climbEnd.y - (hero.y + S.climbAltM)) < 1e-6, 'climb ends at climbAltM');
  assert.ok(distXZ(climbEnd, hero) < 1e-6, 'climb ends over the hero');

  // Fold: hovers at the apex, t goes 0 -> 1.
  assert.equal(at('fold', 0).fold, 0, 'fold starts open');
  assert.equal(at('fold', 1).fold, 1, 'fold ends folded');
  const apex = at('fold', 0.5);
  assert.ok(Math.abs(apex.y - (hero.y + S.climbAltM)) < 1e-6, 'fold hovers at the apex');

  // Dive: from the apex to the target, ends at the target; beak points down; yaw along travel.
  const apexPt = { x: hero.x, y: hero.y + S.climbAltM, z: hero.z };
  const diveEnd = at('dive', 1);
  assert.ok(dist3(diveEnd, target) < 1e-9, 'dive ends at the target point');
  const diveMid = at('dive', 0.5);
  assert.ok(diveMid.pitch > 0, 'beak pitched down (nose-down positive)');
  const travelYaw = Math.atan2(target.x - apexPt.x, target.z - apexPt.z);
  assert.ok(Math.abs(diveMid.yaw - travelYaw) < 1e-3, 'dive yaw points along travel');
  // Ease-in: the dive starts slow and covers less than half the path by the midpoint.
  const diveStart = at('dive', 0);
  assert.ok(dist3(diveStart, apexPt) < 1e-9, 'dive starts at the apex');
  assert.ok(dist3(diveMid, apexPt) < 0.5 * dist3(target, apexPt), 'dive accelerates (ease-in)');
  assert.equal(at('dive', 0.5).flapAmp, 0, 'wings tucked on the dive');

  // Hero facing given as zero must not produce NaN.
  P.eaglePoseAt('approach', 0.3, hero, { x: 0, z: 0 }, target, pose);
  assert.ok(Number.isFinite(pose.x) && Number.isFinite(pose.yaw) && Number.isFinite(pose.pitch));

  // Strike gate: one cast at a time; cooldown starts when the blast lands and ticks down.
  const g = P.createStrikeGate();
  assert.equal(P.canStrike(g), true);
  assert.equal(P.beginStrike(g), true, 'first cast starts');
  assert.equal(P.beginStrike(g), false, 'refused while busy');
  assert.equal(P.canStrike(g), false);
  P.landStrike(g, S.cooldownSec);
  assert.equal(P.beginStrike(g), false, 'refused on cooldown');
  P.tickStrikeGate(g, S.cooldownSec - 0.01);
  assert.equal(P.canStrike(g), false, 'still cooling');
  P.tickStrikeGate(g, 0.02);
  assert.equal(P.canStrike(g), true, 'ready after cooldown');
  assert.equal(P.beginStrike(g), true, 'casts again after cooldown');

  console.log('check-eagle-strike: ok');
} finally {
  await vite.close();
}
