// Self-check for the hopak move machine: `pnpm --filter @peak/game check-hopak`.
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({
  server: { middlewareMode: true, ws: false },
  appType: 'custom',
  logLevel: 'error',
});
try {
  const { createCombatAnimator } = await vite.ssrLoadModule(
    '/src/player/CombatAnimator.ts',
  );
  const { createCombatPhysics } = await vite.ssrLoadModule(
    '/src/player/CombatPhysics.ts',
  );
  const { COMBO_MOVES, COMBAT_TUNING } = await vite.ssrLoadModule('@peak/game-config');
  const DT = 1 / 60;

  // F opener: roll below 0.5 is the kick string, above it the sword string (axe when heavy).
  {
    const opener = (roll, heavy = false) => {
      const combat = createCombatAnimator(
        { crossFadeFull() {}, setFullTimeScale() {}, releaseFullBodyOneShot() {}, setActivity() {} },
        { random: () => roll },
      );
      combat.setWeapon(heavy, 1);
      combat.press('attack');
      combat.tick(DT, { grounded: true, canStart: true }, 'dodgeForward');
      return combat.moveId();
    };
    assert.equal(opener(0.1), 'hopakKick');
    assert.equal(opener(0.9), 'saberSlice');
    assert.equal(opener(0.9, true), 'axeSlice');
  }

  // Sword string: mash walks slice → spin → chop, the finisher ends it, the next press restarts.
  {
    const combat = createCombatAnimator(
      { crossFadeFull() {}, setFullTimeScale() {}, releaseFullBodyOneShot() {}, setActivity() {} },
      { random: () => 0.9 },
    );
    const ctx = { grounded: true, canStart: true };
    const seen = [];
    for (let i = 0; i < 600 && seen.length < 4; i += 1) {
      combat.press('attack');
      combat.tick(DT, ctx, 'dodgeForward');
      const id = combat.moveId();
      if (id && seen.at(-1) !== id) seen.push(id);
    }
    assert.deepEqual(seen, ['saberSlice', 'saberSpin', 'saberChop', 'saberSlice']);
  }

  const rig = () => {
    const clips = [];
    const combat = createCombatAnimator({
      crossFadeFull: (name) => clips.push(name),
      setFullTimeScale() {},
      releaseFullBodyOneShot() {},
      setActivity() {},
    }, { random: () => 0.1 });
    const ctx = { grounded: true, canStart: true };
    return {
      combat,
      ctx,
      clips,
      tick: () => combat.tick(DT, ctx, 'dodgeForward'),
      /** Tick until `done`, failing instead of hanging. */
      until(done, mash) {
        for (let i = 0; i < 600; i += 1) {
          if (mash) combat.press(mash);
          combat.tick(DT, ctx, 'dodgeForward');
          if (done()) return;
        }
        assert.fail(`stuck in ${combat.moveId()} at ${combat.progress()}`);
      },
    };
  };

  // Mash walks the ground string, never repeats an action, and does not loop.
  {
    const r = rig();
    const seen = [];
    r.until(() => {
      const id = r.combat.moveId();
      if (id && seen.at(-1) !== id) seen.push(id);
      return seen.length === 5;
    }, 'attack');
    assert.deepEqual(seen, [
      'hopakKick',
      'hopakSweep',
      'spinKick',
      'butterflyKick',
      'hopakKick',
    ]);
    r.clips.forEach((c, i) => assert.notEqual(c, r.clips[i + 1]));
  }

  // A press older than the 150 ms buffer is dropped; one inside it fires.
  {
    const r = rig();
    r.combat.press('attack');
    r.tick();
    r.combat.press('attack');
    r.until(() => !r.combat.active());
    assert.equal(r.clips.length, 1);

    r.combat.press('attack');
    r.tick();
    r.until(() => r.combat.progress() > 0.45);
    r.combat.press('attack');
    r.until(() => r.combat.moveId() === 'hopakSweep');
  }

  // Dodge outranks a later attack press and grants i-frames.
  {
    const r = rig();
    r.combat.press('attack');
    r.until(() => r.combat.progress() > 0.45);
    r.combat.press('dodge');
    r.combat.press('attack');
    r.until(() => r.combat.moveId() === 'vault');
    assert.equal(r.combat.invulnerable(), true);
    r.until(() => r.combat.progress() > 0.52);
    assert.equal(r.combat.invulnerable(), false);
  }

  // Jump → launcher → two air kicks → slam that holds until touchdown.
  {
    const r = rig();
    r.combat.press('attack');
    r.until(() => r.combat.progress() > 0.45);
    r.combat.press('jump');
    r.until(() => r.combat.moveId() === 'launcher');
    r.until(() => r.combat.tick(DT, r.ctx, 'dodgeForward').strikeBegan);
    r.ctx.grounded = false;
    r.until(() => r.combat.moveId() === 'airKick', 'attack');
    r.until(() => r.combat.moveId() === 'airSpinKick', 'attack');
    r.until(() => r.combat.moveId() === 'airSlam', 'attack');
    for (let i = 0; i < 120; i += 1) r.tick();
    assert.equal(r.combat.progress(), COMBO_MOVES.airSlam.strikeEnd);
    r.ctx.grounded = true;
    assert.equal(r.combat.noteLanded(), true);
    r.until(() => !r.combat.active());
  }

  // Lunge sums to its authored distance; an interrupted flip ends upright.
  {
    const THREE = await import('three');
    let snap = true;
    const root = new THREE.Group();
    const phys = createCombatPhysics(
      {
        enableSnapToGround: () => (snap = true),
        disableSnapToGround: () => (snap = false),
      },
      root,
      false,
    );
    const move = COMBO_MOVES.airSlam;
    phys.begin(move, 0, 1, false);
    assert.equal(snap, false);
    let total = 0;
    for (let i = 0; i < 100; i += 1) {
      total += phys.lunge(move, i / 100, (i + 1) / 100);
    }
    assert.ok(Math.abs(total - move.lungeM) < 1e-9);

    root.quaternion.identity();
    phys.applyStunt(DT, move, 0.26, 0);
    assert.ok(root.quaternion.angleTo(new THREE.Quaternion()) > 1);
    phys.end();
    assert.equal(snap, true);
    for (let i = 0; i < 60; i += 1) {
      root.quaternion.identity();
      phys.applyStunt(DT, null, 0, 0);
    }
    assert.ok(root.quaternion.angleTo(new THREE.Quaternion()) < 0.01);
  }
  // Vault: dust spacing is a tunable, the hop climbs to liftM and lands level, snap waits.
  {
    const THREE = await import('three');
    const { COMBAT_TUNING: T } = await vite.ssrLoadModule('@peak/game-config');
    const vault = COMBO_MOVES.vault;
    assert.ok(T.juice.vault.dustEveryM > 0, 'vault dust spacing');
    assert.equal(vault.stunt.liftM, 0.9);
    let snap = true;
    const root = new THREE.Group();
    const phys = createCombatPhysics(
      {
        enableSnapToGround: () => (snap = true),
        disableSnapToGround: () => (snap = false),
      },
      root,
      false,
    );
    phys.begin(vault, 0, 1, true);
    assert.equal(snap, false);
    let y = 0;
    let peak = 0;
    for (let i = 0; i < 60; i += 1) {
      const u0 = i / 60;
      const u1 = (i + 1) / 60;
      const vy = phys.lift(vault, u0, u1, DT);
      assert.notEqual(vy, null);
      y += vy * DT;
      peak = Math.max(peak, y);
    }
    assert.ok(Math.abs(peak - vault.stunt.liftM) < 0.05, `peak ${peak}`);
    assert.ok(Math.abs(y) < 1e-9, `lands level ${y}`);
    phys.end();
    assert.equal(snap, true);
    phys.begin(vault, 0, 1, false);
    assert.equal(phys.lift(vault, 0, 0.2, DT), null);
    phys.end();

    // Touchdown and dust are pushed by the controller; guard that the calls stay wired.
    const fs = await import('node:fs');
    const src = fs.readFileSync(
      new URL('../src/player/mainCharacterController.ts', import.meta.url),
      'utf8',
    );
    assert.ok(
      src.includes("pushGroundBurst(events, 'impact', undefined, undefined, 1)"),
      'touchdown impact at full power',
    );
    assert.ok(src.includes("'impact', -moveDir.x, -moveDir.z"), 'route dust');
  }
  // Kicks connect once per swing, only in the active window, only in the arc.
  {
    const { createCombatSystem } = await vite.ssrLoadModule(
      '/src/combat/CombatSystem.ts',
    );
    const { createPhysicsWorld } = await vite.ssrLoadModule(
      '/src/physics/world.ts',
    );
    const { Layers, groups } = await vite.ssrLoadModule('/src/physics/layers.ts');
    const physics = await createPhysicsWorld();
    const { rapier, world } = physics;
    const unit = (z) => {
      const body = world.createRigidBody(
        rapier.RigidBodyDesc.fixed().setTranslation(0, 1, z),
      );
      const collider = world.createCollider(
        rapier.ColliderDesc.capsule(0.4, 0.3).setCollisionGroups(
          groups(Layers.DUMMY, 0xffff),
        ),
        body,
      );
      const hits = [];
      return {
        team: 'hostile',
        alive: true,
        collider,
        hits,
        flashMaterials: [],
        position: () => body.translation(),
        takeHit(hit) {
          hits.push(hit);
          return { hit: true, killed: false };
        },
      };
    };
    const front = unit(1.2);
    const behind = unit(-1);
    world.step();
    const system = createCombatSystem(physics);
    const emitted = [];
    const events = { push: (ev) => emitted.push(ev) };
    const swing = (move) => {
      const at = [];
      system.beginSwing();
      for (let i = 0; i < 100; i += 1) {
        const n = system.sweep(
          move, i / 100, (i + 1) / 100, 0, 1, 0, 0, [front, behind], events,
        );
        if (n > 0) at.push((i + 1) / 100);
      }
      return at;
    };
    const kick = COMBO_MOVES.hopakKick;
    const at = swing(kick);
    assert.equal(front.hits.length, 1);
    assert.equal(behind.hits.length, 0);
    assert.equal(front.hits[0].damage, kick.hit.damage);
    assert.ok(
      at[0] >= kick.hit.activeWindow[0] && at[0] <= kick.hit.activeWindow[1],
    );
    assert.equal(emitted.length, 1);
    // The burst sits on the near side of the body (capsule radius 0.3).
    assert.equal(emitted[0].weight, kick.hit.weight);
    assert.ok(Math.abs(emitted[0].z - 0.9) < 0.01, `contact ${emitted[0].z}`);
    swing(COMBO_MOVES.hopakSweep);
    assert.equal(front.hits.length, 2);
    assert.equal(behind.hits.length, 1);
    swing(COMBO_MOVES.vault);
    assert.equal(front.hits.length, 2);
  }
  // Squash keeps volume and planted feet, holds, then springs back to rest.
  {
    const THREE = await import('three');
    const { createProceduralMotion } = await vite.ssrLoadModule(
      '/src/feel/proceduralMotion.ts',
    );
    const { COMBAT_TUNING } = await vite.ssrLoadModule('@peak/game-config');
    const { squash } = COMBAT_TUNING.juice;
    const root = new THREE.Group();
    const FOOT = 0.8;
    const motion = createProceduralMotion(root, new THREE.Vector3(1, 1, 1), 0, {
      tactile: true,
      footOffsetM: FOOT,
    });
    const input = { speed: 0, yawRate: 0, grounded: true, sprinting: false };
    const near = (a, b, eps) => assert.ok(Math.abs(a - b) < eps, `${a} vs ${b}`);
    const { x: sx, y: sy } = root.scale;
    assert.deepEqual([sx, sy], [1, 1]);
    motion.impulseLand(100);
    let held = 0;
    for (let i = 0; i < 90; i += 1) {
      motion.update(DT, input);
      const s = root.scale;
      // 0.03 leaves room for the idle breath layered on top.
      near(s.x * s.y * s.z, 1, 0.03);
      near(root.position.y - FOOT * s.y, -FOOT, 0.02);
      if (s.y < squash.slamY + 0.02) held += DT;
    }
    assert.ok(held >= squash.holdSec, `held ${held}`);
    near(root.scale.y, 1, 0.03);
    motion.impulseJump();
    motion.update(DT, { ...input, grounded: false, vy: 5 });
    assert.ok(root.scale.y > 1.15 && root.scale.x < 0.95);
  }

  // The torso trails a spin, then swings past centre when it stops.
  {
    const THREE = await import('three');
    const { createClaySpringRig } = await vite.ssrLoadModule(
      '/src/player/ClaySpringRig.ts',
    );
    const body = new THREE.Group();
    const chest = new THREE.Object3D();
    chest.name = 'chest';
    body.add(chest);
    const spin = new THREE.Vector3();
    const rig = createClaySpringRig(body, spin);
    const feel = {
      vx: 0, vz: 0, vy: 0, yaw: 0, moveDirX: 0, moveDirZ: 1, grounded: true,
      accel: 0, launched: false, landed: false, impactSpeed: 0,
    };
    const twist = () => {
      rig.undo();
      rig.lateUpdate(DT, feel, false);
      return chest.rotation.y;
    };
    spin.y = -40;
    let lag = 0;
    for (let i = 0; i < 12; i += 1) lag = Math.max(lag, twist());
    assert.ok(lag > 0.2, `lag ${lag}`);
    spin.y = 0;
    let past = 0;
    let last = 0;
    for (let i = 0; i < 90; i += 1) past = Math.min(past, (last = twist()));
    assert.ok(past < -0.05, `overshoot ${past}`);
    assert.ok(Math.abs(last) < 0.01);
  }

  // Overfilled pools reuse their slots; expired particles free them.
  {
    const THREE = await import('three');
    const { createParticlePool } = await vite.ssrLoadModule(
      '/src/feel/CombatJuice.ts',
    );
    const pool = createParticlePool(
      new THREE.PlaneGeometry(),
      new THREE.MeshBasicMaterial(),
      4,
    );
    const seen = new Set();
    const spawn = (life) => {
      const p = pool.take();
      seen.add(p);
      Object.assign(p, { size: 1, age: 0, life });
    };
    for (let i = 0; i < 11; i += 1) spawn(i % 2 ? 0.05 : 0.5);
    pool.update(DT, 1, 0, null);
    assert.equal(pool.mesh.count, 4);
    for (let i = 0; i < 6; i += 1) pool.update(DT, 1, 0, null);
    assert.ok(pool.live() > 0 && pool.live() < 4);
    for (let i = 0; i < 60; i += 1) pool.update(DT, 1, 0, null);
    assert.equal(pool.mesh.count, 0);
    for (let i = 0; i < 9; i += 1) spawn(0.1);
    assert.equal(seen.size, 4);
  }
  // Recoil follows the blow in world space and is home in about 100 ms.
  {
    const THREE = await import('three');
    const { HitRecoil } = await vite.ssrLoadModule('/src/feel/hitRecoil.ts');
    const { COMBAT_TUNING } = await vite.ssrLoadModule('@peak/game-config');
    const { distanceM, settleSec } = COMBAT_TUNING.recoil;
    const unit = new THREE.Group();
    unit.rotation.y = 0.7;
    const root = new THREE.Group();
    unit.add(root);
    const recoil = new HitRecoil();
    recoil.kick(1, 0, unit.rotation.y);
    recoil.apply(root);
    const at = root.getWorldPosition(new THREE.Vector3());
    assert.ok(at.distanceTo(new THREE.Vector3(distanceM, 0, 0)) < 1e-6);
    for (let t = 0; t < settleSec; t += DT) recoil.update(DT);
    recoil.apply(root);
    assert.ok(root.position.length() < distanceM * 0.1);
  }

  // Floating numbers: pooled, projected, culled, recycled oldest-first.
  {
    const THREE = await import('three');
    const made = [];
    const node = () => {
      const el = { style: {}, children: [], textContent: '' };
      el.setAttribute = () => {};
      el.appendChild = (c) => el.children.push(c);
      el.remove = () => (el.removed = true);
      made.push(el);
      return el;
    };
    globalThis.document = { createElement: node };
    globalThis.window = {
      innerWidth: 1000,
      innerHeight: 500,
      matchMedia: () => ({ matches: false }),
      addEventListener() {},
      removeEventListener() {},
    };
    const { CombatTextSystem, popScale } = await vite.ssrLoadModule(
      '/src/ui/CombatTextSystem.ts',
    );
    const { COMBAT_TUNING } = await vite.ssrLoadModule('@peak/game-config');
    const cfg = COMBAT_TUNING.text;
    assert.equal(popScale(0), 0);
    assert.ok(Math.abs(popScale(cfg.popSec * 0.6) - cfg.popPeak) < 1e-9);
    assert.equal(popScale(cfg.popSec), 1);

    const camera = new THREE.PerspectiveCamera(55, 2, 0.1, 100);
    camera.position.set(0, 0, 10);
    const parent = node();
    const text = new CombatTextSystem(parent);
    const layer = parent.children[0];
    const spans = layer.children;
    assert.equal(spans.length, cfg.pool);
    const spawn = (z, amount = 12.4, type = 'normal') =>
      text.spawn({ position: { x: 0, y: 0, z }, amount, type });
    const shown = () => spans.filter((s) => s.style.visibility === 'visible');

    spawn(0, 12.4, 'weak');
    spawn(20); // behind the camera
    text.update(DT, camera);
    assert.equal(shown().length, 1);
    assert.equal(spans[0].textContent, '12');
    assert.equal(spans[0].style.color, cfg.types.weak.color);
    const x = Number(/translate3d\(([-\d.]+)px/.exec(spans[0].style.transform)[1]);
    assert.ok(Math.abs(x - 500) <= cfg.jitterPx + 0.1, `x ${x}`);
    for (let t = 0; t < cfg.lifeSec; t += DT) text.update(DT, camera);
    assert.equal(shown().length, 0);

    for (let i = 0; i < cfg.pool; i += 1) {
      spawn(0, i + 1);
      text.update(0.001, camera);
    }
    spawn(0, 999);
    assert.equal(spans[0].textContent, '999');
    assert.equal(made.length, cfg.pool + 2);
    text.dispose();
    assert.equal(layer.removed, true);
    delete globalThis.document;
    delete globalThis.window;
  }

  // Air tuck: folds while airborne, springs past rest on landing (the bounce), undo restores the mixer pose.
  {
    const THREE = await vite.ssrLoadModule('three');
    const { createAirTuck } = await vite.ssrLoadModule('/src/player/airTuck.ts');
    const root = new THREE.Group();
    const spine = new THREE.Object3D();
    spine.name = 'spine';
    root.add(spine);
    const rest = new THREE.Quaternion(0.1, 0, 0, 1).normalize();
    spine.quaternion.copy(rest);
    const tuck = createAirTuck(root);

    tuck.setTarget(1);
    for (let i = 0; i < 60; i++) {
      tuck.undo();
      tuck.lateUpdate(DT);
    }
    assert.ok(tuck.amount() > 0.95, `tucked amount ${tuck.amount()}`);
    assert.ok(!spine.quaternion.equals(rest), 'tuck applies an offset to the spine');

    tuck.undo();
    assert.ok(spine.quaternion.equals(rest), 'undo restores the mixer pose');

    // Landing: release to rest; an underdamped spring must dip below zero before it settles.
    tuck.setTarget(0);
    let minAmount = 0;
    for (let i = 0; i < 120; i++) {
      tuck.undo();
      tuck.lateUpdate(DT);
      minAmount = Math.min(minAmount, tuck.amount());
    }
    assert.ok(minAmount < -0.02, `landing overshoot ${minAmount}`);
    assert.ok(Math.abs(tuck.amount()) < 0.01, `settles to rest ${tuck.amount()}`);
  }

  // Combo blend: openers blend in short, links longer; the animator passes each move's own fade.
  {
    const openers = ['hopakKick', 'saberSlice', 'axeSlice', 'airKick', 'vault'];
    const links = ['hopakSweep', 'spinKick', 'butterflyKick', 'saberSpin', 'saberChop', 'axeSpin', 'axeChop', 'launcher', 'airSpinKick', 'airSlam'];
    for (const id of openers) assert.equal(COMBO_MOVES[id].fadeSec, 0.06, `${id} opener fadeSec`);
    for (const id of links) assert.equal(COMBO_MOVES[id].fadeSec, 0.1, `${id} link fadeSec`);
    const fades = [];
    const combat = createCombatAnimator(
      { crossFadeFull: (_name, opts) => fades.push(opts), setFullTimeScale() {}, releaseFullBodyOneShot() {}, setActivity() {} },
      { random: () => 0.1 },
    );
    combat.press('attack');
    combat.tick(DT, { grounded: true, canStart: true }, 'dodgeForward');
    assert.equal(combat.moveId(), 'hopakKick');
    assert.equal(fades[0].fadeIn, COMBO_MOVES.hopakKick.fadeSec);
    assert.equal(fades[0].fadeSec, COMBO_MOVES.hopakKick.fadeSec);
  }

  // Landing impact: a lifted plume that throws puffs up; the ring forces stay flat.
  {
    const ground = COMBAT_TUNING.juice.ground;
    assert.ok(ground.impact.lift > 0, 'impact plume must lift');
    assert.ok(COMBAT_TUNING.juice.strikeDustPower > 0 && COMBAT_TUNING.juice.strikeDustPower <= 1, 'strikeDustPower in (0, 1]');
    for (const [force, g] of Object.entries(ground)) {
      if (force !== 'impact') assert.ok(!g.lift, `${force} must stay a ring`);
    }
  }
  console.log('hopak check ok');
} finally {
  await vite.close();
}
