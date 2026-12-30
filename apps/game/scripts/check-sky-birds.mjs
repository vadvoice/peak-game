// Self-check for the sky bird orbit math (drift + orbit bounds, altitude range, tangent heading): `pnpm --filter @peak/game check-sky-birds`.
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({
  server: { middlewareMode: true, ws: false },
  appType: 'custom',
  logLevel: 'error',
});
try {
  const M = await vite.ssrLoadModule('/src/life/skyBirdsMath.ts');
  const { EAGLE_TUNING } = await vite.ssrLoadModule('@peak/game-config');
  const S = EAGLE_TUNING.sky;
  const TAU = Math.PI * 2;

  // Deterministic PRNG so failures reproduce.
  let seed = 12345;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  const between = ([lo, hi]) => lo + (hi - lo) * rnd();

  const centre = { x: 300, z: -120 };
  const pose = { x: 0, z: 0, yaw: 0, roll: 0 };
  const oc = { x: 0, z: 0 };
  const posAt = (o, home, t) => {
    M.orbitCentre(centre, S.centreDriftM, home, t, oc);
    M.birdPose(oc, o, t, pose);
    return { x: pose.x, z: pose.z };
  };

  // Flap envelope: 0..1, and flap-on share of a cycle matches flapShare.
  assert.ok(S.flapShare > M.SKY_RAMP * 2, 'flapShare leaves room for the ramps');
  let on = 0;
  const N = 6000;
  for (let i = 0; i < N; i += 1) {
    const a = M.flapAmp(i * (M.SKY_CYCLE_S / N), 0, S.flapShare);
    assert.ok(a >= -1e-9 && a <= 1 + 1e-9, `flap amp in 0..1 (got ${a})`);
    if (a > 1e-9) on += 1;
  }
  assert.ok(Math.abs(on / N - S.flapShare) < 0.02, `flapping share ~ flapShare (got ${on / N})`);

  let maxTangentErr = 0;
  let maxRadial = 0;
  let minAlt = Infinity;
  let maxAlt = -Infinity;
  let bankSignOk = true;

  for (let bird = 0; bird < 200; bird += 1) {
    const radius = between(S.orbitRadiusM);
    const speed = between(S.speedMps);
    const dir = rnd() < 0.5 ? 1 : -1;
    const o = { radius, omega: speed / radius, dir, phase: TAU * rnd() };
    const hr = S.centreDriftM * 0.5 * Math.sqrt(rnd());
    const ha = TAU * rnd();
    const home = { x: hr * Math.cos(ha), z: hr * Math.sin(ha) };
    const base = between([S.altitudeM[0] + M.SKY_BOB_AMP_M, S.altitudeM[1] - M.SKY_BOB_AMP_M]);
    const bobPhase = TAU * rnd();

    for (let k = 0; k < 400; k += 1) {
      const t = k * 0.37 + bird;
      const p = posAt(o, home, t);
      M.birdPose(oc, o, t, pose);

      // Position: within drift circle + orbit radius of the centre.
      const dist = Math.hypot(p.x - centre.x, p.z - centre.z);
      maxRadial = Math.max(maxRadial, dist);
      assert.ok(dist <= S.centreDriftM + radius + 1e-9, `bird within drift + orbit bounds (dist ${dist})`);

      // Altitude above ground: in altitudeM range.
      const alt = M.altitudeAbove(base, t, bobPhase);
      minAlt = Math.min(minAlt, alt);
      maxAlt = Math.max(maxAlt, alt);
      assert.ok(alt >= S.altitudeM[0] - 1e-9 && alt <= S.altitudeM[1] + 1e-9, `altitude in range (got ${alt})`);

      // Heading: beak (+Z rotated by yaw about Y) is tangent to the orbit (analytic and finite difference).
      // The orbit tangent is taken about a frozen orbit centre (the drift adds a slow slide on top, not tangent).
      const h = 1e-4;
      M.orbitCentre(centre, S.centreDriftM, home, t, oc);
      const frozen = { x: oc.x, z: oc.z };
      M.birdPose(frozen, o, t - h, pose);
      const a = { x: pose.x, z: pose.z };
      M.birdPose(frozen, o, t + h, pose);
      const b = { x: pose.x, z: pose.z };
      const tx = b.x - a.x;
      const tz = b.z - a.z;
      M.birdPose(oc, o, t, pose);
      const fwdX = Math.sin(pose.yaw);
      const fwdZ = Math.cos(pose.yaw);
      const cross = fwdX * tz - fwdZ * tx;
      const dot = fwdX * tx + fwdZ * tz;
      const err = Math.abs(Math.atan2(cross, dot));
      maxTangentErr = Math.max(maxTangentErr, err);
      assert.ok(err < 1e-6, `heading tangent to orbit within 1e-6 rad (err ${err})`);

      // Bank: the body's up tilts toward the orbit centre (bank into the turn), when rolled.
      if (Math.abs(pose.roll) > 1e-9) {
        const upX = -Math.sin(pose.roll) * Math.cos(pose.yaw);
        const upZ = Math.sin(pose.roll) * Math.sin(pose.yaw);
        const toC = { x: oc.x - p.x, z: oc.z - p.z };
        if (upX * toC.x + upZ * toC.z < -1e-9) bankSignOk = false;
        assert.ok(Math.abs(pose.roll) <= 0.3 + 1e-9, 'bank clamped');
      }
    }
  }
  assert.ok(bankSignOk, 'bank tilts toward the turn centre');

  console.log(
    `check-sky-birds: all assertions passed (max tangent err ${maxTangentErr.toExponential(2)} rad, ` +
      `max orbit dist ${maxRadial.toFixed(1)} m, altitude ${minAlt.toFixed(2)}..${maxAlt.toFixed(2)} m)`,
  );
} finally {
  await vite.close();
}
