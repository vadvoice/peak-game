// Self-check for the cannon rules (hand state, push/pull, turn, elevation, drive), ballistics and input: `node scripts/check-cannon.mjs`.
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({
  server: { middlewareMode: true, ws: false },
  appType: 'custom',
  logLevel: 'error',
});

try {
  const { stepBall, barrelDir, pickImpactTargets } = await vite.ssrLoadModule('/src/lab/destruction/cannon.ts');
  const {
    stepHand,
    createHandState,
    stepElevation,
    stepTurn,
    stepPush,
    rearPoint,
    driveFor,
    aimCamYaw,
  } = await vite.ssrLoadModule('/src/lab/destruction/cannonRules.ts');
  const { CONFIG } = await vite.ssrLoadModule('@peak/game-config');
  const { pickHeroSpeed } = await vite.ssrLoadModule('/src/player/heroSpeed.ts');
  const { InputActions } = await vite.ssrLoadModule('/src/input/actions.ts');
  const DT = CONFIG.physics.timestep;
  const g = CONFIG.physics.gravity;
  const C = CONFIG.cannon;
  const REAR = 1.5;
  const DEG = Math.PI / 180;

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

  // Hand state. Every input is a per-step event; `ev` defaults to nothing happening.
  const ev = (over = {}) => ({
    dt: 1 / 60,
    pickupSec: C.pickupSec,
    loadSec: C.loadSec,
    tap: false,
    held: false,
    interrupt: false,
    moving: false,
    fwd: 0,
    nearPile: false,
    nearCannon: false,
    nearRear: false,
    loaded: false,
    downed: false,
    ...over,
  });
  const hand = (over = {}) => Object.assign(createHandState(), over);
  const steps = (s, n, over) => {
    let last = null;
    for (let i = 0; i < n; i += 1) last = stepHand(s, ev(over));
    return last;
  };
  const pickupSteps = Math.ceil(C.pickupSec * 60) + 2;
  const loadSteps = Math.ceil(C.loadSec * 60) + 2;

  // Row: free, at pile, cannon empty, tap E -> heavy pickup (locked), then carrying.
  {
    const s = hand();
    const out = stepHand(s, ev({ tap: true, nearPile: true, nearCannon: true }));
    assert.equal(s.mode, 'picking', 'row: tap E at pile starts the pickup');
    assert.equal(out.pose, 'pickup', 'row: pickup pose');
    assert.equal(s.ball, false, 'row: no ball until the pickup ends');
    steps(s, pickupSteps, { nearPile: true, nearCannon: true });
    assert.equal(s.ball, true, 'row: pickup ends with the ball in hand');
    assert.equal(s.mode, 'free', 'row: carrying after pickup');
  }
  // Pickup is input-locked: a tap, a jump and a move during the bend change nothing.
  {
    const s = hand({ mode: 'picking' });
    stepHand(s, ev({ tap: true, interrupt: true, moving: true, nearCannon: true }));
    assert.equal(s.mode, 'picking', 'pickup ignores E, jump and movement');
  }
  // Row: carrying, WASD keeps the ball (walk only).
  {
    const s = hand({ ball: true });
    stepHand(s, ev({ moving: true, fwd: 1, nearCannon: true }));
    assert.equal(s.ball, true, 'row: carrying + WASD keeps the ball');
    assert.equal(stepHand(s, ev({ nearCannon: true })).pose, 'carry', 'row: carry pose');
  }
  // Row: carrying, E away from the cannon puts the ball back.
  {
    const s = hand({ ball: true });
    stepHand(s, ev({ tap: true, nearPile: true }));
    assert.equal(s.ball, false, 'row: E away from cannon puts the ball back');
  }
  // Row: carrying at empty cannon, hold E -> loading with progress; loadSec completes the load.
  {
    const s = hand({ ball: true });
    stepHand(s, ev({ tap: true, held: true, nearCannon: true }));
    assert.equal(s.mode, 'loading', 'row: tap E at empty cannon starts the hold');
    let out = null;
    let loaded = false;
    for (let i = 0; i < loadSteps; i += 1) {
      out = stepHand(s, ev({ held: true, nearCannon: true }));
      if (out.loaded) loaded = true;
    }
    assert.equal(loaded, true, 'row: holding E for loadSec loads the cannon');
    assert.equal(s.ball, false, 'row: loaded ball leaves the hands');
    assert.equal(s.mode, 'free', 'row: free after loading');
  }
  // Row: load progress rises and the pose is load.
  {
    const s = hand({ ball: true });
    stepHand(s, ev({ tap: true, held: true, nearCannon: true }));
    const out = stepHand(s, ev({ held: true, nearCannon: true }));
    assert.equal(out.pose, 'load', 'row: loading pose');
    assert.ok(out.progress > 0 && out.progress < 1, 'row: load progress is between 0 and 1');
  }
  // Row: free at rear of empty cannon, tap E -> grip.
  {
    const s = hand();
    stepHand(s, ev({ tap: true, nearCannon: true, nearRear: true }));
    assert.equal(s.mode, 'grip', 'row: tap E at rear of empty cannon grips');
  }
  // Row: free at loaded cannon, tap E -> aim (not grip).
  {
    const s = hand();
    stepHand(s, ev({ tap: true, nearCannon: true, nearRear: true, loaded: true }));
    assert.equal(s.mode, 'aim', 'row: loaded cannon is not pushable');
  }
  {
    const s = hand();
    stepHand(s, ev({ tap: true, nearCannon: true, loaded: true }));
    assert.equal(s.mode, 'aim', 'row: tap E at loaded cannon takes aim');
  }
  // Row: gripping, W pushes, S pulls, A/D turn: none of them leave the grip.
  {
    const s = hand({ mode: 'grip' });
    assert.equal(stepHand(s, ev({ fwd: 1, nearCannon: true })).pose, 'push', 'row: W is push pose');
    assert.equal(stepHand(s, ev({ fwd: -1, nearCannon: true })).pose, 'pull', 'row: S is pull pose');
    assert.equal(stepHand(s, ev({ nearCannon: true })).pose, 'grip', 'row: idle grip pose');
    assert.equal(s.mode, 'grip', 'row: W/S/idle keep the grip');
  }
  // Row: gripping, E releases.
  {
    const s = hand({ mode: 'grip' });
    stepHand(s, ev({ tap: true, nearCannon: true }));
    assert.equal(s.mode, 'free', 'row: E releases the grip');
  }
  // Row: aiming, W raise / S lower / A-D turn keep the aim.
  {
    const s = hand({ mode: 'aim' });
    stepHand(s, ev({ fwd: 1, moving: true, nearCannon: true, loaded: true }));
    stepHand(s, ev({ fwd: -1, moving: true, nearCannon: true, loaded: true }));
    assert.equal(s.mode, 'aim', 'row: WASD keeps the aim');
  }
  // Row: aiming, E fires and releases.
  {
    const s = hand({ mode: 'aim' });
    const out = stepHand(s, ev({ tap: true, nearCannon: true, loaded: true }));
    assert.equal(out.fired, true, 'row: E fires while aiming');
    assert.equal(s.mode, 'free', 'row: fire leaves aim');
  }

  // Interrupts: jump/attack/dash/horn/order (interrupt) and out of reach.
  {
    const s = hand({ ball: true });
    stepHand(s, ev({ interrupt: true, nearCannon: true }));
    assert.equal(s.ball, false, 'interrupt: carrying returns the ball to the pile');
  }
  {
    const s = hand({ ball: true, mode: 'loading', t: 0.4 });
    stepHand(s, ev({ interrupt: true, held: true, nearCannon: true }));
    assert.equal(s.mode, 'free', 'interrupt: loading is cancelled');
    assert.equal(s.ball, false, 'interrupt: loading returns the ball to the pile');
  }
  {
    const s = hand({ ball: true, mode: 'loading', t: 0.4 });
    const out = stepHand(s, ev({ moving: true, held: true, nearCannon: true }));
    assert.equal(s.mode, 'free', 'load: movement resets progress');
    assert.equal(s.t, 0, 'load: progress is zero after movement');
    assert.equal(s.ball, true, 'load: movement keeps the ball in hand');
    assert.equal(out.progress, 0, 'load: progress output is zero after movement');
  }
  {
    const s = hand({ ball: true, mode: 'loading', t: 0.4 });
    stepHand(s, ev({ held: false, nearCannon: true }));
    assert.equal(s.mode, 'free', 'load: releasing E resets progress');
    assert.equal(s.ball, true, 'load: releasing E keeps the ball in hand');
  }
  {
    const s = hand({ ball: true, mode: 'loading', t: 0.4 });
    stepHand(s, ev({ held: true, nearCannon: false }));
    assert.equal(s.mode, 'free', 'load: stepping away cancels the load');
    assert.equal(s.ball, true, 'load: stepping away keeps the ball');
  }
  {
    const s = hand({ mode: 'grip' });
    stepHand(s, ev({ interrupt: true, nearCannon: true }));
    assert.equal(s.mode, 'free', 'interrupt: grip releases on jump/attack/dash/horn/order');
  }
  {
    const s = hand({ mode: 'grip' });
    stepHand(s, ev({ nearCannon: false }));
    assert.equal(s.mode, 'free', 'grip releases when out of reach');
  }
  {
    const s = hand({ mode: 'aim' });
    const out = stepHand(s, ev({ interrupt: true, nearCannon: true, loaded: true }));
    assert.equal(s.mode, 'free', 'interrupt: aim is left on jump/attack/dash/horn/order');
    assert.equal(out.fired, false, 'interrupt: aim interrupt does not fire');
  }
  {
    const s = hand({ mode: 'aim' });
    stepHand(s, ev({ nearCannon: false, loaded: true }));
    assert.equal(s.mode, 'free', 'aim is left when out of reach');
  }
  {
    const s = hand({ ball: true });
    stepHand(s, ev({ downed: true }));
    assert.equal(s.ball, false, 'downed releases the ball');
  }
  {
    for (const mode of ['picking', 'loading', 'grip', 'aim']) {
      const s = hand({ mode, ball: true, t: 0.3 });
      const out = stepHand(s, ev({ downed: true, nearCannon: true, loaded: true }));
      assert.equal(s.mode, 'free', `downed releases ${mode}`);
      assert.equal(out.pose, 'none', `downed ${mode} has no pose`);
      assert.equal(out.fired, false, `downed ${mode} does not fire`);
    }
  }

  // Fresh-press rule: a held E from loading does not fire, aim or grip after the load.
  {
    const s = hand({ ball: true });
    stepHand(s, ev({ tap: true, held: true, nearCannon: true }));
    let fired = false;
    let loaded = false;
    for (let i = 0; i < loadSteps; i += 1) {
      const out = stepHand(s, ev({ held: true, nearCannon: true }));
      fired = fired || out.fired;
      loaded = loaded || out.loaded;
    }
    assert.equal(loaded, true, 'fresh press: load completed');
    assert.equal(fired, false, 'fresh press: held E from loading does not fire');
    assert.equal(s.mode, 'free', 'fresh press: held E from loading does not aim');
    // Still holding E: no edge, so nothing happens.
    for (let i = 0; i < 30; i += 1) stepHand(s, ev({ held: true, nearCannon: true, loaded: true }));
    assert.equal(s.mode, 'free', 'fresh press: holding E with no new tap does not aim');
    // A fresh tap then aims, and the next fresh tap fires.
    stepHand(s, ev({ tap: true, nearCannon: true, loaded: true }));
    assert.equal(s.mode, 'aim', 'fresh press: a new tap takes aim');
    assert.equal(stepHand(s, ev({ nearCannon: true, loaded: true })).fired, false, 'fresh press: no fire without a tap');
  }
  // Entering aim on a tap does not fire on the same step.
  {
    const s = hand();
    const out = stepHand(s, ev({ tap: true, nearCannon: true, loaded: true }));
    assert.equal(out.fired, false, 'entering aim does not fire on the same step');
  }

  // Loaded cannon cannot be pushed until fired: the grip branch never starts when loaded.
  {
    const s = hand();
    stepHand(s, ev({ tap: true, nearCannon: true, nearRear: true, loaded: true }));
    assert.notEqual(s.mode, 'grip', 'loaded cannon never gripped');
  }

  // Elevation: W raises, S lowers, clamped to the band, rate-limited.
  {
    const rate = C.elevationRateDegPerSec;
    const up = stepElevation(30, 1, rate, DT, C.elevationMinDeg, C.elevationMaxDeg);
    const down = stepElevation(30, -1, rate, DT, C.elevationMinDeg, C.elevationMaxDeg);
    assert.ok(Math.abs(up - (30 + rate * DT)) < 1e-9, 'W raises at the rate');
    assert.ok(Math.abs(down - (30 - rate * DT)) < 1e-9, 'S lowers at the rate');
    assert.equal(stepElevation(30, 0, rate, DT, 5, 70), 30, 'no key holds elevation');
    assert.equal(stepElevation(69.99, 1, 1e6, 1, 5, 70), 70, 'elevation clamps at max');
    assert.equal(stepElevation(5.01, -1, 1e6, 1, 5, 70), 5, 'elevation clamps at min');
  }
  // Turn: rate-limited, signed, zero when idle.
  {
    const rate = C.turnRateDegPerSec * DEG;
    assert.ok(Math.abs(stepTurn(0, 1, rate, DT) - rate * DT) < 1e-12, 'turn capped at rate*dt');
    assert.ok(Math.abs(stepTurn(0, -1, rate, DT) + rate * DT) < 1e-12, 'turn is signed');
    assert.equal(stepTurn(0.5, 0, rate, DT), 0.5, 'no turn key holds yaw');
  }
  // Push and pull: along the barrel, opposite signs, zero when blocked or idle.
  {
    const SP = C.pushSpeedMps;
    const PL = C.pullSpeedMps;
    const fwd = stepPush(0, 1, SP, PL, DT, false);
    assert.ok(Math.abs(fwd.z - SP * DT) < 1e-12 && Math.abs(fwd.x) < 1e-12, 'push moves along barrel');
    const back = stepPush(0, -1, SP, PL, DT, false);
    assert.ok(Math.abs(back.z + PL * DT) < 1e-12, 'pull moves against barrel');
    const side = stepPush(Math.PI / 2, 1, SP, PL, DT, false);
    assert.ok(Math.abs(side.x - SP * DT) < 1e-12 && Math.abs(side.z) < 1e-12, 'push follows yaw');
    assert.deepEqual(stepPush(0, 1, SP, PL, DT, true), { x: 0, z: 0 }, 'push refused when blocked');
    assert.deepEqual(stepPush(0, -1, SP, PL, DT, true), { x: 0, z: 0 }, 'pull refused when blocked');
    assert.deepEqual(stepPush(0, 0, SP, PL, DT, false), { x: 0, z: 0 }, 'idle does not move the cannon');
  }
  // Push and pull move the cannon and the hero together: the rear point shifts by the same step.
  {
    const cx = 2;
    const cz = -3;
    const yaw = 0.7;
    for (const fwd of [1, -1]) {
      const d = stepPush(yaw, fwd, C.pushSpeedMps, C.pullSpeedMps, DT, false);
      const r0 = rearPoint(cx, cz, yaw, REAR);
      const r1 = rearPoint(cx + d.x, cz + d.z, yaw, REAR);
      assert.ok(Math.abs(r1.x - r0.x - d.x) < 1e-12 && Math.abs(r1.z - r0.z - d.z) < 1e-12, 'hero follows the cannon');
    }
  }
  // Drive: grip sets push/pull speed and backwards; aim is a stand at speed 0; other states null.
  {
    const cannon = { x: 0, z: 0, yaw: 0 };
    const push = driveFor('grip', 1, cannon, REAR, C.pushSpeedMps, C.pullSpeedMps);
    assert.equal(push.speedMps, C.pushSpeedMps, 'drive: push speed');
    assert.equal(push.backwards, false, 'drive: push walks forwards');
    const pull = driveFor('grip', -1, cannon, REAR, C.pushSpeedMps, C.pullSpeedMps);
    assert.equal(pull.speedMps, C.pullSpeedMps, 'drive: pull speed');
    assert.equal(pull.backwards, true, 'drive: pull plays backwards');
    assert.equal(driveFor('grip', 0, cannon, REAR, C.pushSpeedMps, C.pullSpeedMps).speedMps, 0, 'drive: idle grip is still');
    assert.equal(driveFor('aim', 0, cannon, REAR, C.pushSpeedMps, C.pullSpeedMps).speedMps, 0, 'drive: aim stands');
    assert.equal(driveFor('free', 0, cannon, REAR, C.pushSpeedMps, C.pullSpeedMps), null, 'drive: free is null');
    assert.equal(driveFor('loading', 0, cannon, REAR, C.pushSpeedMps, C.pullSpeedMps), null, 'drive: loading is null');
    const r = rearPoint(0, 0, 0, REAR);
    assert.ok(r.z < 0 && Math.abs(r.x) < 1e-12, 'rear point is behind the barrel');
  }
  // Aim camera: behind the barrel plus the side offset.
  {
    assert.ok(Math.abs(aimCamYaw(0, C.aimCamSideDeg) - (Math.PI + C.aimCamSideDeg * DEG)) < 1e-12, 'aim camera yaw');
  }

  // Carrying a ball: the carry speed is far below the walk speed; sprint does not raise it.
  {
    const SP = CONFIG.player.sprintSpeed;
    const WK = CONFIG.player.walkSpeed;
    assert.equal(pickHeroSpeed(true, 1, SP, WK), SP, 'free sprint uses sprint speed');
    assert.equal(pickHeroSpeed(false, 1, SP, WK), WK, 'free walk uses walk speed');
    assert.equal(
      pickHeroSpeed(true, C.carrySpeedMul, SP, WK),
      WK * C.carrySpeedMul,
      'carry sprint is walk speed scaled',
    );
    assert.ok(C.carrySpeedMul < 0.5, 'carry is much slower than walking');
  }

  // Input: E edge and held state; LMB is a melee press only (no fire); mouse look is not consumed.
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
    assert.equal(input.interactHeld(), false, 'E is not held before a key down');
    input.onKeyDown({ code: 'KeyE', repeat: false });
    assert.equal(input.interactHeld(), true, 'E held while down');
    assert.equal(input.consumeInteract(), true, 'E press edge once');
    assert.equal(input.consumeInteract(), false, 'E press edge is consumed');
    input.onKeyUp({ code: 'KeyE' });
    assert.equal(input.interactHeld(), false, 'E not held after key up');

    input.onKeyDown({ code: 'KeyF', repeat: false });
    assert.equal(input.hasActionPress(), true, 'F counts as an interrupt');
    assert.equal(input.consumeShove(), true, 'F is melee');
    input.onKeyUp({ code: 'KeyF' });

    input.onMouseDown({ button: 0 });
    assert.equal(input.hasActionPress(), true, 'LMB counts as an attack interrupt');
    assert.equal(input.consumeShove(), true, 'LMB is melee again');
    assert.equal(input.consumeShove(), false, 'LMB melee is consumed once');
    input.onMouseDown({ button: 0 });
    assert.equal(input.consumeInteract(), false, 'LMB does not press E');
    input.endFrame();
  }

  console.log('check-cannon: ok');
} finally {
  await vite.close();
}
