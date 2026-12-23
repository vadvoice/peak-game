// Self-check for the cannon ballistic step, barrel direction and impact pick: `node scripts/check-cannon.mjs`.
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({
  server: { middlewareMode: true, ws: false },
  appType: 'custom',
  logLevel: 'error',
});

try {
  const { stepBall, barrelDir, pickImpactTargets, stepHand, createHandState, stepElevation, stepTurn, pushStep, rearPoint } =
    await vite.ssrLoadModule('/src/lab/destruction/cannon.ts');
  const { CONFIG } = await vite.ssrLoadModule('@peak/game-config');
  const { pickHeroSpeed } = await vite.ssrLoadModule('/src/player/heroSpeed.ts');
  const { InputActions } = await vite.ssrLoadModule('/src/input/actions.ts');
  const DT = CONFIG.physics.timestep;
  const g = CONFIG.physics.gravity;

  // Flat-ground range at 45 degrees matches v^2 / |g| within the Euler error.
  {
    const v = 20;
    const a = Math.PI / 4;
    const b = { x: 0, y: 0, z: 0, vx: v * Math.cos(a), vy: v * Math.sin(a), vz: 0 };
    let prev = { ...b };
    for (let i = 0; i < 10000 && b.y >= 0; i += 1) {
      prev = { ...b };
      stepBall(b, DT);
    }
    const analytic = (v * v) / -g;
    const range = prev.x + (b.x - prev.x) * (prev.y / (prev.y - b.y));
    // Semi-implicit Euler at the fixed step lands ~1% short of the closed form.
    assert.ok(Math.abs(range - analytic) < analytic * 0.02, `range ${range} vs ${analytic}`);
  }

  // Barrel basis: yaw 0 points +Z, elevation lifts +Y, direction is unit length.
  {
    const flat = barrelDir(0, 0);
    assert.ok(Math.abs(flat.z - 1) < 1e-9 && Math.abs(flat.x) < 1e-9 && Math.abs(flat.y) < 1e-9);
    const up = barrelDir(Math.PI / 2, Math.PI / 3);
    assert.ok(Math.abs(up.x - Math.cos(Math.PI / 3)) < 1e-9, 'yaw pi/2 turns barrel to +X');
    assert.ok(Math.abs(up.y - Math.sin(Math.PI / 3)) < 1e-9);
    for (const yaw of [0.3, 2.1, -1.7]) {
      const d = barrelDir(yaw, 0.5);
      assert.ok(Math.abs(Math.hypot(d.x, d.y, d.z) - 1) < 1e-9);
    }
  }

  // Impact pick: alive targets within radius on XZ, dead ones skipped.
  {
    const prop = (x, z, alive = true, bounds = null) => ({
      team: 'neutral',
      alive,
      flashMaterials: [],
      position: () => ({ x, y: 0.5, z }),
      smashBounds: () => bounds,
      takeHit: () => ({ hit: false, killed: false }),
    });
    const near = prop(0, 0);
    const far = prop(3, 0);
    const dead = prop(0.2, 0, false);
    const wall = prop(5, 0, true, { minX: 2.5, maxX: 4, minZ: -1, maxZ: 1, minY: 0, maxY: 2 });
    const picked = pickImpactTargets([near, far, dead, wall], 0, 0, 1.6);
    assert.deepEqual(
      picked.map((p) => p.target),
      [near],
    );
    const edge = pickImpactTargets([wall], 0, 0, 2.6);
    assert.equal(edge.length, 1, 'box edge within radius counts');
    assert.ok(Math.abs(edge[0].x - 2.5) < 1e-9, 'impact point is the nearest box point');
  }

  // Hand state table. One assert per row of the plan table, then one per interrupt.
  const LOAD = 1.2;
  const ev = (over = {}) => ({
    dt: 1 / 60,
    loadSec: LOAD,
    tap: false,
    fire: false,
    interrupt: false,
    anyMove: false,
    sideMove: false,
    nearPile: false,
    nearCannon: false,
    nearRear: false,
    cannonLoaded: false,
    ...over,
  });
  const hand = (over = {}) => Object.assign(createHandState(), { cannon: 0 }, over);

  // Row: free, at pile, cannon empty, E -> pick up a ball.
  {
    const s = hand();
    stepHand(s, ev({ tap: true, nearPile: true }));
    assert.equal(s.ball, true, 'row: free at pile, E picks up a ball');
  }
  // Row: carrying, at empty cannon, E -> load (timed action starts).
  {
    const s = hand({ ball: true });
    stepHand(s, ev({ tap: true, nearCannon: true }));
    assert.equal(s.mode, 'loading', 'row: carrying at cannon, E starts loading');
  }
  // Row: loading completes after loadSec in reach -> ball seated, cannon loaded.
  {
    const s = hand({ ball: true, mode: 'loading' });
    let loaded = false;
    for (let i = 0; i < Math.ceil(LOAD * 60) + 2; i += 1) {
      if (stepHand(s, ev({ dt: 1 / 60, nearCannon: true })).loaded) loaded = true;
    }
    assert.equal(loaded, true, 'row: load completes after loadSec');
    assert.equal(s.ball, false, 'row: loaded ball leaves the hands');
  }
  // Row: free, at empty cannon rear, E -> attach and push.
  {
    const s = hand();
    stepHand(s, ev({ tap: true, nearCannon: true, nearRear: true }));
    assert.equal(s.mode, 'pushing', 'row: E at rear of empty cannon attaches');
  }
  // Row: loaded cannon cannot be pushed.
  {
    const s = hand();
    stepHand(s, ev({ tap: true, nearCannon: true, nearRear: true, cannonLoaded: true }));
    assert.equal(s.mode, 'aiming', 'row: loaded cannon is not pushable (E at rear takes aim instead)');
  }
  // Row: free, at loaded cannon, E -> aiming.
  {
    const s = hand();
    stepHand(s, ev({ tap: true, nearCannon: true, cannonLoaded: true }));
    assert.equal(s.mode, 'aiming', 'row: E at loaded cannon takes aim');
  }
  // Row: aiming, LMB -> fire, back to free.
  {
    const s = hand({ mode: 'aiming' });
    const out = stepHand(s, ev({ fire: true, nearCannon: true, cannonLoaded: true }));
    assert.equal(out.fired, true, 'row: LMB fires while aiming');
    assert.equal(s.mode, 'free', 'row: fire releases the aim');
  }
  // Row: pushing with W only keeps pushing (W is not an interrupt).
  {
    const s = hand({ mode: 'pushing' });
    stepHand(s, ev({ nearCannon: true, anyMove: true }));
    assert.equal(s.mode, 'pushing', 'row: W alone keeps the push');
  }
  // Row: fire outside aim does nothing.
  {
    const s = hand();
    const out = stepHand(s, ev({ fire: true, nearCannon: true, cannonLoaded: true }));
    assert.equal(out.fired, false, 'row: LMB outside aim does not fire');
  }

  // Interrupts.
  {
    const s = hand({ ball: true });
    stepHand(s, ev({ interrupt: true, nearCannon: true }));
    assert.equal(s.ball, false, 'interrupt: carrying + jump/attack/dash/horn/order returns ball to pile');
  }
  {
    const s = hand({ ball: true, mode: 'loading' });
    stepHand(s, ev({ interrupt: true, nearCannon: true }));
    assert.equal(s.mode, 'free', 'interrupt: loading + action cancels the load');
    assert.equal(s.ball, false, 'interrupt: loading + action returns the ball');
  }
  {
    const s = hand({ ball: true, mode: 'loading' });
    stepHand(s, ev({ anyMove: true, nearCannon: true }));
    assert.equal(s.mode, 'free', 'interrupt: loading + movement cancels the load');
    assert.equal(s.ball, true, 'interrupt: loading + movement keeps the ball in hand');
  }
  {
    const s = hand({ ball: true, mode: 'loading' });
    stepHand(s, ev({ nearCannon: false }));
    assert.equal(s.mode, 'free', 'interrupt: stepping away cancels the load');
    assert.equal(s.ball, true, 'interrupt: stepping away keeps the ball');
  }
  {
    const s = hand({ mode: 'pushing' });
    stepHand(s, ev({ sideMove: true, nearCannon: true }));
    assert.equal(s.mode, 'free', 'interrupt: pushing + A/S/D releases the cannon');
  }
  {
    const s = hand({ mode: 'pushing' });
    stepHand(s, ev({ interrupt: true, nearCannon: true }));
    assert.equal(s.mode, 'free', 'interrupt: pushing + jump/attack/dash/horn/order releases');
  }
  {
    const s = hand({ mode: 'pushing' });
    stepHand(s, ev({ tap: true, nearCannon: true }));
    assert.equal(s.mode, 'free', 'interrupt: pushing + E releases');
  }
  {
    const s = hand({ mode: 'aiming' });
    stepHand(s, ev({ anyMove: true, nearCannon: true, cannonLoaded: true }));
    assert.equal(s.mode, 'free', 'interrupt: aiming + WASD leaves aim');
  }
  {
    const s = hand({ mode: 'aiming' });
    const out = stepHand(s, ev({ interrupt: true, nearCannon: true, cannonLoaded: true }));
    assert.equal(s.mode, 'free', 'interrupt: aiming + jump/attack/dash/horn/order leaves aim');
    assert.equal(out.fired, false, 'interrupt: aiming interrupt does not fire');
  }
  {
    const s = hand({ mode: 'aiming' });
    stepHand(s, ev({ tap: true, nearCannon: true, cannonLoaded: true }));
    assert.equal(s.mode, 'free', 'interrupt: aiming + E leaves aim');
  }
  {
    const s = hand({ ball: true });
    stepHand(s, ev({ tap: true, nearCannon: false }));
    assert.equal(s.ball, false, 'interrupt: E away from cannon puts the ball back');
  }
  {
    const s = hand({ mode: 'aiming' });
    stepHand(s, ev({ nearCannon: true, cannonLoaded: true }));
    assert.equal(s.mode, 'aiming', 'aiming holds with no input');
  }

  // Elevation: mouse up raises, clamped to the configured band.
  {
    assert.ok(stepElevation(30, -10, 0.5, 5, 70) > 30, 'mouse up raises barrel');
    assert.equal(stepElevation(30, 1e6, 0.5, 5, 70), 5, 'elevation clamps at min');
    assert.equal(stepElevation(30, -1e6, 0.5, 5, 70), 70, 'elevation clamps at max');
  }
  // Turn: capped per step, shortest arc.
  {
    const rate = Math.PI / 2;
    const next = stepTurn(0, 3, rate, DT);
    assert.ok(Math.abs(next - rate * DT) < 1e-12, 'turn capped at rate*dt');
    assert.equal(stepTurn(0, 0.001, rate, DT), 0.001, 'turn reaches a near target');
    const wrap = stepTurn(Math.PI - 0.01, -Math.PI + 0.01, rate, DT);
    assert.ok(wrap > Math.PI - 0.01, 'turn goes the short way across pi');
  }
  // Push: along the barrel flat direction, clamped to speed*dt, refused when blocked.
  {
    const SPEED = 1.2;
    const fwd = pushStep(0, SPEED, DT, false);
    assert.ok(Math.abs(fwd.z - SPEED * DT) < 1e-12 && Math.abs(fwd.x) < 1e-12, 'push moves along barrel');
    const side = pushStep(Math.PI / 2, SPEED, DT, false);
    assert.ok(Math.abs(side.x - SPEED * DT) < 1e-12 && Math.abs(side.z) < 1e-12, 'push follows yaw');
    assert.deepEqual(pushStep(0, SPEED, DT, true), { x: 0, z: 0 }, 'push refused when blocked');
  }
  // Rear stand point sits behind the cannon on the barrel axis.
  {
    const r = rearPoint(0, 0, 0);
    assert.ok(r.z < 0 && Math.abs(r.x) < 1e-12, 'rear point is behind the barrel');
  }

  // Carrying a ball: sprint does not raise speed; speed 1 keeps the normal pick.
  {
    const SP = CONFIG.player.sprintSpeed;
    const WK = CONFIG.player.walkSpeed;
    assert.equal(pickHeroSpeed(true, 1, SP, WK), SP, 'free sprint uses sprint speed');
    assert.equal(pickHeroSpeed(false, 1, SP, WK), WK, 'free walk uses walk speed');
    assert.equal(
      pickHeroSpeed(true, CONFIG.cannon.carrySpeedMul, SP, WK),
      WK * CONFIG.cannon.carrySpeedMul,
      'carry sprint is walk speed scaled',
    );
  }

  // F is an interrupt, not a fire: only LMB (locked) feeds consumeLmb.
  {
    const canvas = { addEventListener() {}, removeEventListener() {} };
    globalThis.window = { addEventListener() {}, removeEventListener() {} };
    globalThis.document = {
      addEventListener() {},
      removeEventListener() {},
      pointerLockElement: canvas,
    };
    const input = new InputActions(canvas);
    input.onPointerLockChange();
    input.onKeyDown({ code: 'KeyF', repeat: false });
    assert.equal(input.hasActionPress(), true, 'F counts as an interrupt');
    assert.equal(input.consumeLmb(), false, 'F does not fire');
    // Same expression as cannon.ts update(): fire only while aiming.
    const aimingFire = (mode) => mode === 'aiming' && input.consumeLmb();
    const s = hand({ mode: 'aiming' });
    const outF = stepHand(s, ev({ interrupt: true, fire: aimingFire('aiming'), nearCannon: true, cannonLoaded: true }));
    assert.equal(outF.fired, false, 'F while aiming does not fire');
    assert.equal(s.mode, 'free', 'F while aiming leaves aim');
    input.endFrame();

    input.onMouseDown({ button: 0 });
    assert.equal(input.consumeLmb(), true, 'LMB fires');
    input.onMouseDown({ button: 0 });
    assert.equal(input.consumeShove(), true, 'LMB is still a melee press for the hero');
    assert.equal(input.consumeLmb(), false, 'a consumed shove does not also fire');
    input.onMouseDown({ button: 0 });
    assert.equal(input.consumeLmb(), true);
    assert.equal(input.consumeShove(), false, 'a consumed LMB does not also melee');
    input.onMouseDown({ button: 0 });
    const s2 = hand({ mode: 'aiming' });
    const outL = stepHand(s2, ev({ fire: aimingFire('aiming'), nearCannon: true, cannonLoaded: true }));
    assert.equal(outL.fired, true, 'LMB fires while aiming');
  }

  console.log('check-cannon: ok');
} finally {
  await vite.close();
}
