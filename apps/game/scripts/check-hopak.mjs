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
  const { COMBO_MOVES } = await vite.ssrLoadModule('@peak/game-config');
  const DT = 1 / 60;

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
    phys.begin(move, 0, 1);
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
    swing(COMBO_MOVES.hopakSweep);
    assert.equal(front.hits.length, 2);
    assert.equal(behind.hits.length, 1);
    swing(COMBO_MOVES.vault);
    assert.equal(front.hits.length, 2);
  }
  console.log('hopak check ok');
} finally {
  await vite.close();
}
