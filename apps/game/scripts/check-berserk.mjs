// Self-check for berserk state, meter, guards and bare-hand routing: `pnpm --filter @peak/game check-berserk`.
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({
  server: { middlewareMode: true, ws: false },
  appType: 'custom',
  logLevel: 'error',
});
try {
  const S = await vite.ssrLoadModule('/src/player/berserkState.ts');
  const { createCombatAnimator, pickSeries, isBareMove } = await vite.ssrLoadModule(
    '/src/player/CombatAnimator.ts',
  );
  const { COMBAT_TUNING, COMBO_MOVES } = await vite.ssrLoadModule('@peak/game-config');
  const B = COMBAT_TUNING.berserk;
  const DT = 1 / 60;
  const ticks = (s, sec) => {
    let out = s;
    for (let t = 0; t < sec; t += DT) out = S.tickBerserk(out, DT);
    return out;
  };
  const full = (phase = 'armed') => ({ phase, meter: B.meterMax, timer: 0 });

  // Fresh state is armed, empty, and not berserk.
  const fresh = S.createBerserkState();
  assert.deepEqual(fresh, { phase: 'armed', meter: 0, timer: 0 });
  assert.equal(S.isBerserk(fresh), false);
  assert.equal(S.damageMul(fresh), 1);
  assert.equal(S.speedMul(fresh), 1);

  // R2 plant guard: needs armed, grounded, free, and a full meter.
  assert.equal(S.canPlant(fresh, true, false), false, 'empty meter');
  assert.equal(S.canPlant(full(), true, false), true);
  assert.equal(S.canPlant(full(), false, false), false, 'airborne');
  assert.equal(S.canPlant(full(), true, true), false, 'committed move live');
  assert.equal(S.canPlant(full('unarmed'), true, false), false, 'already berserk');
  assert.equal(S.canPlant(full('planting'), true, false), false, 'mid plant');

  // Plant: planting holds the meter, completion spends exactly meterMax.
  const planting = S.startPlant(full());
  assert.equal(planting.phase, 'planting');
  assert.equal(planting.meter, B.meterMax, 'no spend at Q');
  assert.equal(S.isBerserk(planting), false);
  const mid = ticks(planting, B.plantSec * 0.5);
  assert.equal(mid.phase, 'planting');
  const done = ticks(planting, B.plantSec + 0.05);
  assert.equal(done.phase, 'unarmed');
  assert.equal(done.meter, 0, 'spend at meterMax');
  assert.equal(S.isBerserk(done), true);
  assert.equal(S.damageMul(done), B.damageMul);
  assert.equal(S.speedMul(done), B.speedMul);

  // Interrupt: hit during planting goes back to armed, keeps the meter, no spend.
  const cut = S.interruptPlant(S.startPlant(full()));
  assert.deepEqual(cut, { phase: 'armed', meter: B.meterMax, timer: 0 });
  assert.equal(S.interruptPlant(full('unarmed')).phase, 'unarmed', 'hits do not end berserk');
  assert.equal(S.interruptPlant(fresh), fresh);

  // Berserk timer: unarmed -> recalling -> armed, all timed.
  const unarmedEnd = ticks(done, B.durationSec + 0.05);
  assert.equal(unarmedEnd.phase, 'recalling', 'duration ends into recall');
  assert.equal(S.isBerserk(unarmedEnd), false);
  const armedAgain = ticks(unarmedEnd, B.recallSec + 0.05);
  assert.equal(armedAgain.phase, 'armed');
  assert.equal(armedAgain.meter, 0);

  // Recall guard: unarmed, planted known, inside radius.
  assert.equal(S.canRecall(done, 0), true);
  assert.equal(S.canRecall(done, B.recallRadiusM), true);
  assert.equal(S.canRecall(done, B.recallRadiusM + 0.01), false, 'outside radius');
  assert.equal(S.canRecall(done, null), false, 'unknown plant spot');
  assert.equal(S.canRecall(fresh, 0), false, 'armed cannot recall');
  assert.equal(S.canRecall(S.startPlant(full()), 0), false, 'planting cannot recall');
  const recalling = S.startRecall(done);
  assert.equal(recalling.phase, 'recalling');
  assert.equal(ticks(recalling, B.recallSec + 0.05).phase, 'armed');

  // R3 meter: gain on hits, capped, only while armed, never negative.
  let m = S.createBerserkState();
  m = S.addHitGain(m, 1);
  assert.equal(m.meter, B.hitGain);
  m = S.addHitGain(m, 0);
  assert.equal(m.meter, B.hitGain, 'zero landed is no gain');
  m = S.addHitGain(m, 1000);
  assert.equal(m.meter, B.meterMax, 'capped');
  assert.equal(S.addHitGain(done, 5).meter, 0, 'no gain while berserk');
  assert.equal(S.addHitGain(planting, 5).meter, B.meterMax, 'no gain while planting');
  for (const phase of ['armed', 'planting', 'unarmed', 'recalling']) {
    for (const s of [full(phase), { phase, meter: 0, timer: 0.01 }]) {
      const after = S.tickBerserk(s, 1);
      assert.ok(after.meter >= 0, `meter never negative in ${phase}`);
    }
  }
  // Plant from a barely-full meter still spends to zero, not below.
  assert.equal(S.tickBerserk({ phase: 'planting', meter: B.meterMax, timer: 0.001 }, 0.01).meter, 0);

  // Damage on bare moves scales by damageMul; saber/kick moves are untouched.
  const jab = COMBO_MOVES.berserkJab;
  const scaled = S.berserkMove(jab);
  assert.equal(scaled.hit.damage, jab.hit.damage * B.damageMul);
  assert.equal(S.berserkMove(jab), scaled, 'cached per move');
  assert.equal(jab.hit.damage, COMBO_MOVES.berserkJab.hit.damage, 'source move untouched');

  // Bare-hand routing: F starts the bare series, walks it, never leaks into kicks.
  assert.equal(pickSeries(null, false, false, true), 'berserk');
  assert.equal(pickSeries(COMBO_MOVES.hopakKick, false, false, true), 'berserk');
  assert.equal(pickSeries(null, false, true), 'kicks', 'default unchanged');
  assert.equal(isBareMove('berserkJab'), true);
  assert.equal(isBareMove('hopakKick'), false);
  assert.equal(isBareMove(null), false);

  const rig = () => {
    const clips = [];
    const combat = createCombatAnimator({
      crossFadeFull: (name) => clips.push(name),
      setFullTimeScale() {},
      releaseFullBodyOneShot() {},
      setActivity() {},
    });
    const ctx = { grounded: true, canStart: true };
    return {
      combat,
      clips,
      until(done, mash) {
        for (let i = 0; i < 600; i += 1) {
          if (mash) combat.press(mash);
          combat.tick(DT, ctx, 'dodgeForward');
          if (done()) return;
        }
        assert.fail(`stuck in ${combat.moveId()} at ${combat.progress()}`);
      },
      tick: (airborne = false) =>
        combat.tick(DT, { grounded: !airborne, canStart: true }, 'dodgeForward'),
    };
  };

  {
    const r = rig();
    r.combat.setBerserk(true);
    r.combat.press('attack');
    r.tick();
    assert.equal(r.combat.moveId(), 'berserkJab', 'berserk F opens with the jab');
    r.until(() => !r.combat.active());
    assert.deepEqual(r.clips, ['chop'], 'only the jab ran (no mash)');
  }
  {
    // One press in the jab's cancel window walks into the spin, then the string ends.
    const r = rig();
    r.combat.setBerserk(true);
    const seen = [];
    r.combat.press('attack');
    let pressed = false;
    for (let i = 0; i < 600 && (i === 0 || r.combat.active()); i += 1) {
      if (!pressed && r.combat.moveId() === 'berserkJab' && r.combat.progress() >= 0.6) {
        r.combat.press('attack');
        pressed = true;
      }
      r.tick();
      if (seen.at(-1) !== r.combat.moveId() && r.combat.moveId()) seen.push(r.combat.moveId());
    }
    assert.deepEqual(seen, ['berserkJab', 'berserkSpin'], 'jab walks to spin, then the string ends');
    assert.equal(r.combat.active(), false, 'spin has no next: string ends');
  }
  {
    // Bare moves ignore jump and air starts while berserk is on.
    const r = rig();
    r.combat.setBerserk(true);
    r.combat.press('attack');
    r.tick(true);
    assert.equal(r.combat.moveId(), null, 'no air bare attack');
    const j = rig();
    j.combat.setBerserk(true);
    j.combat.press('jump');
    j.tick();
    assert.equal(j.combat.moveId(), null, 'no launcher from bare hands');
  }
  {
    // Berserk off: the saber kick routing is unchanged.
    const r = rig();
    r.combat.press('attack');
    r.tick();
    assert.equal(r.combat.moveId(), 'hopakKick');
  }

  console.log('check-berserk: all assertions passed');
} finally {
  await vite.close();
}
