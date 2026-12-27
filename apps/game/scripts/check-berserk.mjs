// Self-check for berserk state, meter, guards and berserk kick routing: `pnpm --filter @peak/game check-berserk`.
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import fs from 'node:fs';
import * as THREE from 'three';

const vite = await createServer({
  server: { middlewareMode: true, ws: false },
  appType: 'custom',
  logLevel: 'error',
});
try {
  const S = await vite.ssrLoadModule('/src/player/berserkState.ts');
  const { createCombatAnimator } = await vite.ssrLoadModule(
    '/src/player/CombatAnimator.ts',
  );
  const { COMBAT_TUNING, COMBO_MOVES, CONFIG } = await vite.ssrLoadModule('@peak/game-config');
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

  // Summon: Q starts the ritual; the meter is not spent yet and the saber is not planted.
  const summoning = S.startPlant(full());
  assert.equal(summoning.phase, 'summoning');
  assert.equal(summoning.meter, B.meterMax, 'no spend at Q');
  assert.equal(S.isBerserk(summoning), false);
  assert.equal(ticks(summoning, B.summonSec * 0.5).phase, 'summoning');
  const summonEnd = ticks(summoning, B.summonSec + 0.01);
  assert.equal(summonEnd.phase, 'planting', 'summon hands over to the plant');
  assert.equal(summonEnd.meter, B.meterMax, 'still no spend after the summon');
  assert.equal(S.canPlant(summoning, true, false), false, 'no second Q during summon');
  assert.equal(S.interruptPlant(summoning).phase, 'armed', 'hit cancels the summon');
  assert.equal(S.interruptPlant(summoning).meter, B.meterMax, 'summon cancel keeps meter');

  // Plant: planting holds the meter, completion spends exactly meterMax.
  const planting = S.tickBerserk(summoning, B.summonSec + 0.01);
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

  // Berserk timer: unarmed -> returning -> armed, all timed by revertSec.
  const unarmedEnd = ticks(done, B.durationSec + 0.05);
  assert.equal(unarmedEnd.phase, 'returning', 'duration ends into the return');
  assert.equal(unarmedEnd.timer > 0, true, 'return timer runs');
  assert.equal(S.isBerserk(unarmedEnd), false);
  assert.equal(ticks(unarmedEnd, B.revertSec * 0.5).phase, 'returning', 'return holds until revertSec');
  const armedAgain = ticks(unarmedEnd, B.revertSec + 0.05);
  assert.equal(armedAgain.phase, 'armed');
  assert.equal(armedAgain.meter, 0);

  // Recall guard: unarmed, planted known, inside radius.
  assert.equal(S.canRecall(done, 0), true);
  assert.equal(S.canRecall(done, B.recallRadiusM), true);
  assert.equal(S.canRecall(done, B.recallRadiusM + 0.01), false, 'outside radius');
  assert.equal(S.canRecall(done, null), false, 'unknown plant spot');
  assert.equal(S.canRecall(fresh, 0), false, 'armed cannot recall');
  assert.equal(S.canRecall(S.startPlant(full()), 0), false, 'planting cannot recall');
  const returning = S.startReturn(done);
  assert.equal(returning.phase, 'returning');
  assert.equal(returning.timer, B.revertSec, 'return timer is revertSec');
  assert.equal(ticks(returning, B.revertSec + 0.05).phase, 'armed');
  assert.equal(S.canRecall(returning, 0), false, 'returning cannot be re-recalled');
  assert.equal(S.canPlant(returning, true, false), false, 'returning cannot plant');
  assert.equal(S.interruptPlant(returning), returning, 'hits do not cut the return');

  // Hero hide: only from the full spirit rise through unarmed; reveal on return, interrupt, downed.
  assert.equal(S.heroHidden('summoning', false, false), false, 'hero visible until the spirit has risen');
  assert.equal(S.heroHidden('summoning', true, false), true, 'hidden once the spirit has risen');
  assert.equal(S.heroHidden('planting', true, false), true);
  assert.equal(S.heroHidden('unarmed', true, false), true, 'hidden for the whole berserk window');
  assert.equal(S.heroHidden('returning', true, false), false, 'revealed on the return');
  assert.equal(S.heroHidden('armed', true, false), false);
  assert.equal(S.heroHidden(S.interruptPlant(S.startPlant(full())).phase, true, false), false, 'interrupt reveals');
  assert.equal(S.heroHidden('unarmed', true, true), false, 'downed reveals');
  assert.equal(S.heroHidden('planting', true, true), false, 'downed reveals mid plant');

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
  assert.equal(S.addHitGain(summoning, 5).meter, B.meterMax, 'no gain while summoning');
  for (const phase of ['armed', 'summoning', 'planting', 'unarmed', 'returning']) {
    for (const s of [full(phase), { phase, meter: 0, timer: 0.01 }]) {
      const after = S.tickBerserk(s, 1);
      assert.ok(after.meter >= 0, `meter never negative in ${phase}`);
    }
  }
  // Plant from a barely-full meter still spends to zero, not below.
  assert.equal(S.tickBerserk({ phase: 'planting', meter: B.meterMax, timer: 0.001 }, 0.01).meter, 0);

  // Damage on berserk kicks scales by damageMul; the source move is untouched and the result is cached.
  const kick = COMBO_MOVES.hopakKick;
  const scaled = S.berserkMove(kick);
  assert.equal(scaled.hit.damage, kick.hit.damage * B.damageMul);
  assert.equal(S.berserkMove(kick), scaled, 'cached per move');
  assert.equal(kick.hit.damage, COMBO_MOVES.hopakKick.hit.damage, 'source move untouched');


  const rig = (random = Math.random) => {
    const clips = [];
    const combat = createCombatAnimator({
      crossFadeFull: (name) => clips.push(name),
      setFullTimeScale() {},
      releaseFullBodyOneShot() {},
      setActivity() {},
    }, { random });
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

  // Berserk F rolls one swing per press: random < horizontalChance → spiritSlash (cut), else spiritSlam (combo).
  const seq = (values) => {
    let i = 0;
    return () => values[i++ % values.length];
  };
  const H = COMBAT_TUNING.berserkSpirit.horizontalChance;
  {
    const { pickSwingMove } = await vite.ssrLoadModule('/src/feel/berserkClipTiming.ts');
    assert.equal(pickSwingMove(() => 0, H), 'spiritSlash', 'roll below chance is the cut');
    assert.equal(pickSwingMove(() => 0.999999, H), 'spiritSlam', 'roll above chance is the combo');
    assert.equal(pickSwingMove(() => 0.5, 1), 'spiritSlash', 'chance 1 is always the cut');
    assert.equal(pickSwingMove(() => 0.5, 0), 'spiritSlam', 'chance 0 is always the combo');
  }
  {
    // Forced rolls: each press follows the roll, and the hero's own clip follows the same pick.
    const r = rig(seq([0.1, 0.9, 0.2, 0.7]));
    r.combat.setBerserk(true);
    const picks = [];
    for (let i = 0; i < 4; i += 1) {
      r.combat.press('attack');
      r.tick();
      picks.push(r.combat.moveId());
      r.until(() => !r.combat.active());
    }
    assert.deepEqual(picks, ['spiritSlash', 'spiritSlam', 'spiritSlash', 'spiritSlam']);
    assert.deepEqual(
      r.clips,
      ['berserkHorizontalAttack', 'berserkComboAttack', 'berserkHorizontalAttack', 'berserkComboAttack'],
      'hero clip rides the same roll as the spirit',
    );
  }
  {
    // A press during a live swing is dropped: the swing has no chain, so the string ends after one.
    assert.equal(COMBO_MOVES.spiritSlash.next, undefined, 'no chain on the cut');
    assert.equal(COMBO_MOVES.spiritSlam.next, undefined, 'no chain on the combo');
    const r = rig(seq([0.1]));
    r.combat.setBerserk(true);
    const seen = [];
    r.combat.press('attack');
    let pressed = false;
    for (let i = 0; i < 600 && (i === 0 || r.combat.active()); i += 1) {
      if (!pressed && r.combat.moveId() === 'spiritSlash' && r.combat.progress() >= 0.6) {
        r.combat.press('attack');
        pressed = true;
      }
      r.tick();
      if (seen.at(-1) !== r.combat.moveId() && r.combat.moveId()) seen.push(r.combat.moveId());
    }
    assert.deepEqual(seen, ['spiritSlash'], 'buffered press in a live swing does not chain');
    assert.equal(r.combat.active(), false);
  }
  {
    // 50/50 with the real Math.random source replaced by a seeded LCG: both branches reachable, share in band.
    let seed = 12345;
    const lcg = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    let cut = 0;
    const N = 1000;
    for (let i = 0; i < N; i += 1) {
      const r = rig(lcg);
      r.combat.setBerserk(true);
      r.combat.press('attack');
      r.tick();
      if (r.combat.moveId() === 'spiritSlash') cut += 1;
      r.until(() => !r.combat.active());
    }
    const share = cut / N;
    assert.ok(share > 0.44 && share < 0.56, `50/50 band, got ${share}`);
    assert.ok(cut > 0 && cut < N, 'both branches reachable');
  }
  {
    // Berserk kicks stay on the ground: no air start and no launcher while berserk is on.
    const r = rig();
    r.combat.setBerserk(true);
    r.combat.press('attack');
    r.tick(true);
    assert.equal(r.combat.moveId(), null, 'no air swing while berserk');
    const j = rig();
    j.combat.setBerserk(true);
    j.combat.press('jump');
    j.tick();
    assert.equal(j.combat.moveId(), null, 'no launcher while berserk');
  }
  {
    // Berserk F routes to the spirit swings; off berserk the opener rolls kick or sword.
    const bers = rig(() => 0.9);
    bers.combat.setBerserk(true);
    bers.combat.press('attack');
    bers.until(() => bers.combat.active());
    assert.ok(['spiritSlash', 'spiritSlam'].includes(bers.combat.moveId()), 'berserk F routes to spirit swings');
    const kick = rig(() => 0.1);
    kick.combat.press('attack');
    kick.until(() => kick.combat.active());
    assert.equal(kick.combat.moveId(), 'hopakKick', 'roll below 0.5 is the kick string');
    const sword = rig(() => 0.9);
    sword.combat.press('attack');
    sword.until(() => sword.combat.active());
    assert.equal(sword.combat.moveId(), 'saberSlice', 'roll above 0.5 is the sword string');
  }

  // Principles: impulse decay, visual-root spring, layer masks, root strip, taunt fit, blend, clip timing.
  const DT_ = 1 / 60;
  const Lp = await vite.ssrLoadModule('/src/player/CombatPhysics.ts');
  const { Spring3D } = await vite.ssrLoadModule('/src/feel/springUtils.ts');
  const CM = await vite.ssrLoadModule('/src/units/clipMask.ts');
  const CA = await vite.ssrLoadModule('/src/units/characterAnimator.ts');
  const { createHeroBlend } = await vite.ssrLoadModule('/src/player/heroBlend.ts');
  const CT = await vite.ssrLoadModule('/src/feel/berserkClipTiming.ts');
  {
    // Impulse: launch speed is lungeM·k, decay is monotonic, total reach equals lungeM, and it settles to zero.
    const cp = Lp.createCombatPhysics(
      { enableSnapToGround() {}, disableSnapToGround() {} },
      new THREE.Object3D(),
      false,
    );
    const move = COMBO_MOVES.spiritSlash;
    cp.launchImpulse(move, 0, 1);
    const k = COMBAT_TUNING.impulseDampPerSec;
    assert.ok(Math.abs(cp.impulse.length() - move.lungeM * k) < 1e-9, 'launch speed = lungeM * k');
    assert.equal(cp.lunge(move, 0, 0.5), 0, 'impulse moves carry no curve lunge');
    let reach = 0;
    let prev = Infinity;
    let monotonic = true;
    for (let i = 0; i < 1200; i += 1) {
      const step = cp.stepImpulse(DT_);
      reach += Math.hypot(step.x, step.y);
      const len = cp.impulse.length();
      if (len > prev + 1e-12) monotonic = false;
      prev = len;
    }
    assert.ok(monotonic, 'impulse decays monotonically');
    assert.ok(cp.impulse.length() < 1e-3, 'impulse reaches ~0');
    assert.ok(Math.abs(reach - move.lungeM) < 1e-6, `total reach = lungeM, got ${reach}`);
    cp.launchImpulse(move, 1, 0);
    cp.stopImpulse();
    assert.equal(cp.impulse.length(), 0, 'stopImpulse clears at once');
    // A non-impulse move keeps its curve lunge (regression guard for the other combat moves).
    assert.ok(cp.lunge(COMBO_MOVES.hopakKick, 0, 0.5) > 0, 'other moves keep the curve lunge');
  }
  {
    // Visual root: a kick settles to zero and a snap clears it at once (teleport, respawn).
    const v = new Spring3D(0, 0, 0, COMBAT_TUNING.visualRoot.omega);
    v.velocity.x = -1;
    let peak = 0;
    for (let i = 0; i < 600; i += 1) {
      v.update(DT_);
      peak = Math.max(peak, Math.abs(v.value.x));
    }
    assert.ok(peak > 0, 'the kick moves the mesh');
    assert.ok(Math.abs(v.value.x) < 1e-6, 'visual root settles to zero');
    v.velocity.x = -1;
    v.update(DT_);
    v.snap(0, 0, 0);
    assert.deepEqual([v.value.x, v.velocity.x], [0, 0], 'snap clears offset and velocity');
  }
  {
    // Layer mask keeps only bones in the set, and returns a new clip with its own name.
    const T = THREE;
    const clip = new T.AnimationClip('probe', 1, [
      new T.VectorKeyframeTrack('hips.position', [0, 1], [0, 1, 0, 0.5, 1.2, 0.3]),
      new T.QuaternionKeyframeTrack('spine.quaternion', [0, 1], [0, 0, 0, 1, 0, 0, 0, 1]),
      new T.QuaternionKeyframeTrack('upperarml.quaternion', [0, 1], [0, 0, 0, 1, 0, 0, 0, 1]),
    ]);
    const lower = CM.maskClip(clip, 'probe:lower', (b) => CA.LOWER_BONES.has(b));
    assert.deepEqual(lower.tracks.map((t) => t.name), ['hips.position'], 'mask keeps only hips');
    const upper = CM.maskClip(clip, 'probe:upper', (b) => !CA.LOWER_BONES.has(b));
    assert.deepEqual(upper.tracks.map((t) => t.name).sort(), ['spine.quaternion', 'upperarml.quaternion']);
    assert.equal(lower.name, 'probe:lower');
    assert.equal(clip.tracks.length, 3, 'source clip untouched');
    // Root strip: x/z pinned to the first key, y kept.
    const strip = CM.stripHorizontalTranslation(clip, 'hips');
    const hv = strip.tracks[0].values;
    assert.deepEqual([hv[3], hv[5]], [0, 0], 'horizontal pinned');
    assert.ok(Math.abs(hv[4] - 1.2) < 1e-6, 'vertical kept');
  }
  let tauntClipSec = 0;
  {
    // Real retargeted GLB: after the strip the hips carry no horizontal motion.
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
    const buf = fs.readFileSync(new URL('../public/models/animations/berserk-mixamo.glb', import.meta.url));
    const gltf = await new Promise((res, rej) =>
      new GLTFLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '', res, rej),
    );
    for (const name of ['BerserkTaunt', 'BerserkComboAttack', 'BerserkHorizontalAttack']) {
      const raw = gltf.animations.find((a) => a.name === name);
      const stripped = CM.stripHorizontalTranslation(raw, 'hips');
      const tr = stripped.tracks.find((t) => t.name === 'hips.position');
      let spread = 0;
      for (let i = 0; i < tr.values.length; i += 3) {
        spread = Math.max(spread, Math.abs(tr.values[i] - tr.values[0]), Math.abs(tr.values[i + 2] - tr.values[2]));
      }
      assert.equal(spread, 0, `${name}: no horizontal hips motion`);
      const rawTr = raw.tracks.find((t) => t.name === 'hips.position');
      assert.ok(rawTr.values.length > 0 && tr.times.length === rawTr.times.length, 'vertical track kept');
    }
    // Taunt fits the summon window at its playback rate.
    const taunt = gltf.animations.find((a) => a.name === 'BerserkTaunt');
    assert.ok(taunt.duration / COMBAT_TUNING.berserk.tauntTimeScale <= COMBAT_TUNING.berserk.summonSec + 1e-6, 'taunt fits summonSec');
    tauntClipSec = taunt.duration;
  }
  {
    // Hero blend: taunt enters at the configured rate and holds; attack and leave move the state.
    const calls = [];
    const blend = createHeroBlend({ crossFadeFull: (name, o) => calls.push([name, o]), playUpper: () => {} }, tauntClipSec);
    assert.equal(blend.state(), 'idle');
    blend.enterTaunt();
    assert.equal(blend.state(), 'taunt');
    assert.equal(calls[0][0], 'berserkTaunt');
    assert.equal(calls[0][1].timeScale, COMBAT_TUNING.berserk.tauntTimeScale);
    assert.equal(calls[0][1].hold, true, 'taunt holds until the plant replaces it');
    blend.noteAttack();
    assert.equal(blend.state(), 'attack');
    blend.leave();
    assert.equal(blend.state(), 'idle');
  }
  {
    // Return blend: the reverse taunt is the same clip played backwards over revertSec, on the upper body only.
    const tauntSec = tauntClipSec;
    const ret = [];
    const blendBack = createHeroBlend({
      crossFadeFull: () => {},
      playUpper: (name, o) => ret.push([name, o]),
    }, tauntSec);
    blendBack.enterReturn();
    assert.equal(blendBack.state(), 'return');
    assert.equal(ret[0][0], 'berserkTaunt');
    assert.ok(ret[0][1].timeScale < 0, 'reverse timeScale is negative');
    assert.equal(ret[0][1].startAt, tauntSec, 'reverse starts at the clip end');
    assert.equal(ret[0][1].hold, true, 'reverse is released by the state, never by the forward end');
    assert.ok(Math.abs(tauntSec / -ret[0][1].timeScale - B.revertSec) < 1e-9, 'reverse plays the clip in revertSec');
    // Three's own mixer: negative timeScale runs back from startAt and clamps at the first frame.
    const rootObj = new THREE.Object3D();
    const mixerR = new THREE.AnimationMixer(rootObj);
    const clipR = new THREE.AnimationClip('rev', 2, [new THREE.NumberKeyframeTrack('.position[x]', [0, 2], [0, 1])]);
    const actR = mixerR.clipAction(clipR);
    actR.setLoop(THREE.LoopOnce, 1);
    actR.clampWhenFinished = true;
    actR.time = 2;
    actR.setEffectiveTimeScale(-1);
    actR.play();
    mixerR.update(0.5);
    assert.ok(Math.abs(actR.time - 1.5) < 1e-6, 'negative timeScale plays backwards');
    mixerR.update(2);
    assert.equal(actR.time, 0, 'clamped at the first frame');
    assert.equal(actR.paused, true, 'clamped, not looped');

    // Spirit timing: sidecar parses, contact frame maps to strike time, sheet validation rejects bad input.
    const sheet = CT.parseClipSheet(JSON.parse(fs.readFileSync(new URL('../public/models/berserk/spirit.json', import.meta.url), 'utf8')));
    assert.ok(sheet.clips.taunt && sheet.clips.swingCombo && sheet.clips.swingHorizontal, 'spirit clip names');
    const h = sheet.clips.swingHorizontal;
    const contact = CT.contactSec(h);
    assert.ok(Math.abs(contact - h.contactFrame / h.fps) < 1e-12, 'contact = frame / fps');
    const strikeU = COMBO_MOVES.spiritSlash.hit.activeWindow[0];
    assert.ok(Math.abs(CT.clipTime(strikeU, strikeU, contact, h.duration) - contact) < 1e-9, 'strike lands on contact');
    assert.equal(CT.clipTime(0, strikeU, contact, h.duration), 0);
    assert.ok(Math.abs(CT.clipTime(1, strikeU, contact, h.duration) - h.duration) < 1e-9);
    assert.throws(() => CT.parseClipSheet({ clips: { x: { duration: 0, fps: 30 } } }));
    assert.throws(() => CT.contactSec({ duration: 1, fps: 30 }));
    assert.equal(COMBO_MOVES.spiritSlash.clip, 'berserkHorizontalAttack');
    assert.equal(COMBO_MOVES.spiritSlam.clip, 'berserkComboAttack');
    assert.equal(COMBO_MOVES.spiritSlash.impulse, true);
  }
  {
    // Spirit pose graph: rise -> loop -> swing -> loop, second F dropped, downed -> loop, hidden -> rise.
    const G = await vite.ssrLoadModule('/src/feel/berserkSpiritGraph.ts');
    const ev = (over = {}) => ({ downed: false, returning: false, presence: 1, newMove: null, heroMove: null, ...over });
    const rise = { pose: 'rise', swing: null };
    const loop = { pose: 'loop', swing: null };
    assert.deepEqual(G.stepSpiritPose(rise, ev({ presence: 0.5 })), rise, 'rising stays on the taunt');
    assert.deepEqual(G.stepSpiritPose(rise, ev({ presence: 1 })), loop, 'rise -> loop at full presence');
    assert.deepEqual(G.stepSpiritPose(loop, ev({ presence: 0.4 })), loop, 'recall fade keeps the loop');
    const swing = G.stepSpiritPose(loop, ev({ newMove: 'spiritSlam', heroMove: 'spiritSlam' }));
    assert.deepEqual(swing, { pose: 'swing', swing: 'spiritSlam' }, 'loop -> swing on a hero move');
    const cut = G.stepSpiritPose(swing, ev({ newMove: 'spiritSlash', heroMove: 'spiritSlash' }));
    assert.deepEqual(cut, swing, 'second F during a live swing is dropped');
    assert.deepEqual(G.stepSpiritPose(swing, ev({ heroMove: 'spiritSlam' })), swing, 'swing holds while the hero move is live');
    assert.deepEqual(G.stepSpiritPose(swing, ev({ heroMove: null })), loop, 'swing -> loop when the hero move clears');
    assert.deepEqual(G.stepSpiritPose(swing, ev({ downed: true })), loop, 'downed -> loop at once');
    assert.deepEqual(G.stepSpiritPose(loop, ev({ downed: true, presence: 0 })), loop, 'downed holds the loop');
    assert.deepEqual(G.stepSpiritPose(loop, ev({ presence: 0 })), rise, 'hidden -> rise: next summon starts from the taunt');
    assert.deepEqual(G.stepSpiritPose(loop, ev({ newMove: 'spiritSlash', heroMove: 'spiritSlash' })), { pose: 'swing', swing: 'spiritSlash' }, 'new swing from the loop takes the new move');
    // Return: the spirit sinks back into the taunt from any pose; a live swing is dropped, no new swing starts.
    assert.deepEqual(G.stepSpiritPose(swing, ev({ returning: true, presence: 0.8, heroMove: 'spiritSlam' })), rise, 'return cuts a live swing to the rise');
    assert.deepEqual(G.stepSpiritPose(loop, ev({ returning: true, presence: 1 })), rise, 'return sinks from the loop');
    assert.deepEqual(G.stepSpiritPose(loop, ev({ returning: true, presence: 0.5, newMove: 'spiritSlam', heroMove: 'spiritSlam' })), rise, 'return starts no new swing');
    assert.deepEqual(G.stepSpiritPose(rise, ev({ returning: true, presence: 0.5 })), rise, 'return holds the rise while presence falls');
    assert.deepEqual(G.stepSpiritPose(rise, ev({ returning: true, presence: 0 })), rise, 'return ends hidden on the rise');
    // Locomotion lives in the blend (spiritLocomotion.ts), not the graph: the graph keeps the loop through moves.
    assert.deepEqual(G.stepSpiritPose(swing, ev({ heroMove: null })), loop, 'swing ends on the loop, the blend picks the walk');

    // Locomotion blend (feel/spiritLocomotion.ts): weights sum to 1, facing picks the walk, strafe blends to idle.
    const L = await vite.ssrLoadModule('/src/feel/spiritLocomotion.ts');
    const sum = (b) => b.idle + b.walk + b.walkBack;
    const fwd = L.locoTarget(3, 1, 3, 2.2);
    assert.ok(Math.abs(sum(fwd) - 1) < 1e-9 && fwd.walk === 1 && fwd.walkBack === 0, 'forward at walk pace: walk');
    const back = L.locoTarget(2.2, -1, 3, 2.2);
    assert.ok(Math.abs(sum(back) - 1) < 1e-9 && back.walkBack === 1 && back.walk === 0, 'back at back pace: walkBack');
    const strafe = L.locoTarget(3, 0, 3, 2.2);
    assert.ok(strafe.idle === 1 && strafe.walk === 0 && strafe.walkBack === 0, 'strafe blends to idle, no flip');
    const slow = L.locoTarget(1.5, 1, 3, 2.2);
    assert.ok(Math.abs(slow.walk - 0.5) < 1e-9 && Math.abs(sum(slow) - 1) < 1e-9, 'half pace is half walk');
    let b = L.LOCO_IDLE;
    for (let i = 0; i < 300; i += 1) {
      b = L.easeLoco(b, i % 2 ? fwd : back, 1 / 60, 3);
      assert.ok(Math.abs(sum(b) - 1) < 1e-9 && b.idle >= 0 && b.walk >= 0 && b.walkBack >= 0, 'eased weights stay a blend');
    }
    // Shared gait phase: one loop per loopM metres, wraps into [0, 1).
    assert.ok(Math.abs(L.advanceGait(0, 1.753, 1.753, 1) - 0) < 1e-9, 'one loop of distance wraps to 0');
    assert.ok(Math.abs(L.advanceGait(0.9, 1, 2, 0.4) - 0.1) < 1e-9, 'phase wraps past 1');
    assert.equal(L.advanceGait(0.3, 0, 1.7, 1), 0.3, 'standing still holds the phase');
    assert.ok(Math.abs(L.loopTime(0, 1.4, -0.262) - (1 - 0.262) * 1.4) < 1e-9, 'phase 0 is the left contact');
    // Footfalls: a contact fires once per crossing, including across the wrap.
    assert.ok(L.footfallCrossed(0.2, 0.3, 0.25) && !L.footfallCrossed(0.3, 0.4, 0.25), 'crossing fires once');
    assert.ok(L.footfallCrossed(0.95, 0.05, 0.0) && L.footfallCrossed(0.95, 0.02, 0.01), 'wrap crossing fires');
    // Stride in world metres: the walk loop (model metres, spirit.json) times the rig scale must be a plausible
    // giant stride. A missing rig scale ran the legs ~1.7x too fast in round 1.
    const sheet = JSON.parse(fs.readFileSync(new URL('../public/models/berserk/spirit.json', import.meta.url), 'utf8'));
    const rigScale = (COMBAT_TUNING.berserkSpirit.heightMul * CONFIG.world.humanHeight) / 1.899;
    const worldLoopM = sheet.clips.walk.loopM * rigScale;
    assert.ok(worldLoopM > 2.5 && worldLoopM < 3.4, `walk loop ${worldLoopM.toFixed(2)} m in world units is a plausible giant stride`);
    assert.ok(sheet.clips.walkBack.loopM * rigScale > 1.8, 'walk-back loop is a stride too');
    // Heavy body: hips turn toward a strafe (clamped), not on a pure back-step; lean follows acceleration.
    assert.ok(Math.abs(L.hipYawTarget(1, 0, 0.785) - 0.785) < 1e-9, 'strafe turns the hips to the clamp');
    assert.equal(L.hipYawTarget(0, -1, 0.785), 0, 'a pure back-step does not turn the hips');
    assert.ok(L.leanTarget(3, 3, 0.1) > 0.099 && L.leanTarget(-9, 3, 0.1) === -0.1, 'lean is clamped and signed');
    // Impulse kick: opposite the lunge, scaled by gain, zero for non-impulse moves.
    const k = G.impulseKick(true, 0.5, 9, 0.5, 0);
    assert.ok(Math.abs(k.z + 0.5 * 9 * 0.5) < 1e-9 && Math.abs(k.x) < 1e-9, 'kick opposite facing, z at yaw 0');
    assert.deepEqual(G.impulseKick(false, 0.5, 9, 0.5, 0), { x: 0, z: 0 }, 'no kick without impulse');
  }
  {
    // Spirit follow spring: a launch kick lags, settles onto the anchor, and a snap clears it at once.
    const { Spring3D } = await vite.ssrLoadModule('/src/feel/springUtils.ts');
    const f = new Spring3D(0, 0, 0, COMBAT_TUNING.berserkSpirit.followOmega);
    f.setTarget(0, 0, 0);
    f.velocity.z = -2;
    let peak = 0;
    for (let i = 0; i < 600; i += 1) {
      f.update(DT_);
      peak = Math.max(peak, Math.abs(f.value.z));
    }
    assert.ok(peak > 0, 'the kick moves the spirit');
    assert.ok(Math.abs(f.value.z) < 1e-6, 'follow spring settles onto the anchor');
    f.velocity.z = -2;
    f.update(DT_);
    f.snap(3, 0, 4);
    assert.deepEqual([f.value.x, f.value.z, f.velocity.z], [3, 4, 0], 'snap clears offset and velocity');
    assert.ok(COMBAT_TUNING.berserkSpirit.idleCrossFadeSec > 0 && COMBAT_TUNING.berserkSpirit.impulseGain >= 0);
  }
  {
    // Idle loops: the sheet says so, and the GLB carries the clip with the sidecar duration.
    const sheetIdle = JSON.parse(fs.readFileSync(new URL('../public/models/berserk/spirit.json', import.meta.url), 'utf8')).clips.idle;
    assert.equal(sheetIdle.loop, true, 'idle.loop true in spirit.json');
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
    const buf = fs.readFileSync(new URL('../public/models/berserk/spirit.glb', import.meta.url));
    const gltf = await new Promise((res, rej) =>
      new GLTFLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '', res, rej),
    );
    const clip = gltf.animations.find((a) => a.name === 'idle');
    assert.ok(clip, 'spirit.glb has the idle clip');
    assert.ok(Math.abs(clip.duration - sheetIdle.duration) < 0.01, 'idle duration matches sheet');
  }

  {
    // Summon blood (berserkBlood.ts): config-driven capacity, two pools, spray lifetime and recycle,
    // reduced motion keeps only splats, and the splash ends before the hide.
    const R = COMBAT_TUNING.berserkRitual;
    const { createBloodFx } = await vite.ssrLoadModule('/src/feel/berserkBlood.ts');
    const scene = new THREE.Scene();
    const blood = createBloodFx({ scene, reduced: false });
    const cap = blood.counts();
    assert.equal(
      cap.dropletCapacity,
      Math.ceil(R.sprayCount * 2 + R.dripPerSec * R.dripLifeSec + R.mistPerSec * R.mistLifeSec),
      'droplet pool capacity comes from config',
    );
    assert.equal(cap.splatCapacity, R.splatCount * 2, 'splat pool capacity comes from config');
    assert.equal(scene.children.filter((o) => o.isInstancedMesh).length, 2, 'two blood pools, one draw each');
    blood.spray(0, 1, 0);
    assert.equal(blood.counts().droplets, R.sprayCount, 'one burst fills sprayCount');
    for (let s = 0; s < R.sprayLifeSec * 1.2 + 0.05; s += DT) blood.update(DT, null);
    assert.equal(blood.counts().droplets, 0, 'spray lifetime ends');
    for (let i = 0; i < 10; i += 1) blood.spray(0, 1, 0);
    assert.ok(blood.counts().droplets <= cap.dropletCapacity, 'spray recycles at capacity, never grows');
    blood.dispose();

    const quiet = createBloodFx({ scene: new THREE.Scene(), reduced: true });
    quiet.spray(0, 1, 0);
    for (let s = 0; s < B.summonSec; s += DT) quiet.update(DT, { x: 0, y: 0, z: 0, drip: true });
    assert.equal(quiet.counts().droplets, 0, 'reduced motion: zero droplets (spray, drip, mist)');
    quiet.splats(0, 0, 0);
    assert.equal(quiet.counts().splats, R.splatCount, 'reduced motion keeps the ground splats');
    for (let s = 0; s < R.splatLifeSec + 0.05; s += DT) quiet.update(DT, null);
    assert.equal(quiet.counts().splats, 0, 'splats fade out after splatLifeSec');
    quiet.dispose();

    // The blood lands inside the summon, so the spirit's emerge gate opens before the hide.
    assert.ok(
      R.dropStartSec + R.dropFallSec <= B.summonSec,
      'blood lands inside summonSec (COMBAT_TUNING.berserkRitual.dropStartSec + dropFallSec)',
    );
  }

  console.log('check-berserk: all assertions passed');
} finally {
  await vite.close();
}
