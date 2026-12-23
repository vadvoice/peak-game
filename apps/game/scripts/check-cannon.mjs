// Self-check for the cannon rules (hand state, push/pull, turn, elevation, drive), ballistics and input: `node scripts/check-cannon.mjs`.
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({
  server: { middlewareMode: true, ws: false },
  appType: 'custom',
  logLevel: 'error',
});

try {
  const { stepBall, barrelDir } = await vite.ssrLoadModule('/src/lab/destruction/cannon.ts');
  const {
    stepHand,
    createHandState,
    stepAxis,
    detentCrossings,
    detentPhase,
    piercesThrough,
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

  // Hand state. Every input is a per-step event; `ev` defaults to nothing happening.
  const ev = (over = {}) => ({
    dt: 1 / 60,
    pickupSec: C.pickupSec,
    loadSec: C.loadSec,
    fuseSec: C.fuseSec,
    fireHoldSec: C.fireHoldSec,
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
  // Row: aiming, holding E for fireHoldSec lights the fuse (no shot yet).
  {
    const s = hand({ mode: 'aim', t: 0 });
    let out = null;
    for (let i = 0; i < Math.ceil(C.fireHoldSec * 60) + 2; i += 1) {
      out = stepHand(s, ev({ held: true, nearCannon: true, loaded: true }));
      assert.equal(out.fired, false, 'hold: holding E does not fire at once');
    }
    assert.equal(s.mode, 'fuse', 'hold: holding E for fireHoldSec enters fuse');
    assert.equal(out.pose, 'light', 'hold: fuse pose is light');
  }
  // Hold reset: releasing E early clears progress and stays in aim; the entry press does not count.
  {
    const s = hand({ mode: 'aim', t: 0 });
    const half = Math.floor((C.fireHoldSec * 60) / 2);
    steps(s, half, { held: true, nearCannon: true, loaded: true });
    assert.ok(s.t > 0, 'hold: progress rises while held');
    stepHand(s, ev({ nearCannon: true, loaded: true }));
    assert.equal(s.t, 0, 'hold: release resets progress');
    assert.equal(s.mode, 'aim', 'hold: release stays in aim');
  }
  {
    // Entry: the tap that entered aim is still held down; no progress until a release and a new hold.
    const s = hand();
    stepHand(s, ev({ tap: true, held: true, nearCannon: true, loaded: true }));
    assert.equal(s.mode, 'aim', 'entry: tap enters aim');
    steps(s, Math.ceil(C.fireHoldSec * 60) + 5, { held: true, nearCannon: true, loaded: true });
    assert.equal(s.mode, 'aim', 'entry: the press that entered aim does not fill the hold');
    stepHand(s, ev({ nearCannon: true, loaded: true }));
    steps(s, Math.ceil(C.fireHoldSec * 60) + 2, { held: true, nearCannon: true, loaded: true });
    assert.equal(s.mode, 'fuse', 'entry: a fresh hold after release fires the fuse');
  }
  // Row: lit fuse fires once after fuseSec, ignores interrupt, reach and taps.
  {
    const s = hand({ mode: 'fuse' });
    let shots = 0;
    let elapsed = 0;
    for (let i = 0; i < 600 && s.mode !== 'free'; i += 1) {
      const out = stepHand(s, ev({ interrupt: i === 2, tap: i === 3, nearCannon: false }));
      elapsed += 1 / 60;
      if (out.fired) shots += 1;
    }
    assert.equal(shots, 1, 'fuse: exactly one shot');
    assert.ok(Math.abs(elapsed - C.fuseSec) < 2 / 60, `fuse: shot after fuseSec, got ${elapsed}`);
    assert.equal(s.mode, 'free', 'fuse: hand is free after the shot');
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

  // Weighted axis: ramps up from rest, never exceeds top, brakes to zero without overshoot, clamps.
  {
    const accel = C.aimAccelDegPerSec2;
    const top = C.elevationRateDegPerSec;
    let pos = 30;
    let vel = 0;
    let prevVel = 0;
    for (let i = 0; i < 600; i += 1) {
      const r = stepAxis(pos, 1, vel, accel, top, DT);
      pos = r.pos;
      vel = r.vel;
      assert.ok(vel >= prevVel - 1e-12, 'axis: ramps up monotonically');
      assert.ok(vel <= top + 1e-12, 'axis: never exceeds top speed');
      prevVel = vel;
    }
    assert.ok(Math.abs(vel - top) < 1e-9, 'axis: reaches top speed');
    const first = stepAxis(0, 1, 0, accel, top, DT);
    assert.ok(Math.abs(first.vel - accel * DT) < 1e-9, 'axis: first step is one accel step');
    // Release: brake to zero, position moves forward only, velocity never reverses.
    let lastPos = pos;
    let reversed = false;
    for (let i = 0; i < 600; i += 1) {
      const r = stepAxis(pos, 0, vel, accel, top, DT);
      if (r.vel < -1e-12) reversed = true;
      assert.ok(r.pos >= lastPos - 1e-12, 'axis: braking never moves backwards');
      lastPos = r.pos;
      pos = r.pos;
      vel = r.vel;
    }
    assert.equal(vel, 0, 'axis: stops exactly');
    assert.equal(reversed, false, 'axis: no overshoot back');
    assert.equal(stepAxis(10, 0, 0, accel, top, DT).pos, 10, 'axis: idle at rest holds');
    assert.ok(Math.abs(stepAxis(0, -1, 0, 1e6, top, 1).vel + top) < 1e-9, 'axis: a huge accel still clamps to top');
    assert.ok(Math.abs(stepAxis(0, 1, top, accel, top, DT).vel - top) < 1e-9, 'axis: starts at top stays at top');
  }
  // Ratchet: one click per whole detentDeg crossed, either direction; phase is 0..1.
  {
    assert.equal(detentCrossings(4.9, 5.1, C.detentDeg), 1, 'detent: one click at 5 deg');
    assert.equal(detentCrossings(5.1, 5.2, C.detentDeg), 0, 'detent: no click inside a detent');
    assert.equal(detentCrossings(4, 16, C.detentDeg), 3, 'detent: 5, 10 and 15 crossed in one jump');
    assert.equal(detentCrossings(12, 7, C.detentDeg), 1, 'detent: down counts too');
    assert.ok(Math.abs(detentPhase(7.5, 5) - 0.5) < 1e-9, 'detent: phase half way');
    assert.ok(Math.abs(detentPhase(-2.5, 5) - 0.5) < 1e-9, 'detent: phase is 0..1 for negatives');
  }
  // Pierce count: a destructible hit ploughs on at most pierceMax times, then the ball bursts.
  {
    let pierces = 0;
    let speed = C.muzzleSpeed;
    let burstAt = -1;
    for (let hit = 0; hit < 10; hit += 1) {
      if (!piercesThrough(pierces, C.pierceMax, true)) {
        burstAt = hit;
        break;
      }
      pierces += 1;
      speed *= C.pierceKeep;
    }
    assert.equal(pierces, C.pierceMax, 'pierce: stops at pierceMax');
    assert.equal(burstAt, C.pierceMax, 'pierce: the next hit bursts');
    assert.ok(Math.abs(speed - C.muzzleSpeed * C.pierceKeep ** C.pierceMax) < 1e-9, 'pierce: speed keeps pierceKeep per prop');
    assert.equal(piercesThrough(0, C.pierceMax, false), false, 'pierce: a solid hit bursts at once');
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
    assert.equal(driveFor('grip', 0, cannon, REAR, C.pushSpeedMps, C.pullSpeedMps).speedMps, C.pushSpeedMps, 'drive: idle grip walks back to the rear point');
    assert.equal(driveFor('aim', 0, cannon, REAR, C.pushSpeedMps, C.pullSpeedMps).speedMps, C.pushSpeedMps, 'drive: aim walks to the gunner spot');
    assert.equal(driveFor('fuse', 0, cannon, REAR, C.pushSpeedMps, C.pullSpeedMps).speedMps, C.pushSpeedMps, 'drive: fuse holds the gunner spot');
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
