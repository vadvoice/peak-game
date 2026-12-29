import assert from 'node:assert/strict';
import { Client, Predict } from '@colyseus/sdk';
import { COOP_PROTOCOL_VERSION, COOP_ROOM, type CoopPlayer } from '@peak/contracts';
import { CONFIG } from '@peak/game-config';
import { createClockEstimator, seededRandom, serverNow } from '@peak/sim';
import { createServer } from './server';
import { allDownHeroes } from './coopRoom';

// All-down recovery: only when every ready, connected hero is down and the reset cooldown has passed.
{
  const hero = (downed: boolean, connected = true, ready = true) => ({ ready, connected, downed });
  const cd = CONFIG.net.allDownResetSec * 1000;
  assert.equal(allDownHeroes([hero(true), hero(false)], 10 * cd, -Infinity), null, 'one standing hero');
  assert.equal(allDownHeroes([hero(true), hero(true, false)], 10 * cd, -Infinity)?.length, 1, 'a dropped hero is ignored');
  assert.equal(allDownHeroes([hero(true), hero(true, true, false)], 10 * cd, -Infinity)?.length, 1, 'an unready hero is ignored');
  assert.equal(allDownHeroes([], 10 * cd, -Infinity), null, 'no heroes');
  assert.equal(allDownHeroes([hero(true), hero(true)], 10 * cd, 10 * cd - 1), null, 'inside the cooldown');
  assert.equal(allDownHeroes([hero(true), hero(true)], 10 * cd, 10 * cd - cd)?.length, 2, 'cooldown just passed');
}

// Pure clock: up 10 ms, down 40 ms, server clock 500 ms ahead. Sent 1000, received 1050,
// server stamped 1510. Estimate 485 is within half the 50 ms round trip of the true 500.
{
  const est = createClockEstimator(CONFIG.net.clockSamples);
  est.add({ clientSendMs: 100, serverMs: 9999, clientRecvMs: 900 }); // slow, wrong offset
  est.add({ clientSendMs: 1000, serverMs: 1510, clientRecvMs: 1050 });
  const off = est.offsetMs()!;
  assert.ok(Math.abs(off - 500) <= 25, `clock offset ${off}`);
  assert.equal(serverNow(2000, off), 2000 + off);
  // Negative round trip is ignored.
  est.add({ clientSendMs: 5000, serverMs: 0, clientRecvMs: 4000 });
  assert.equal(est.offsetMs(), off);
}

// Seeded: same event id, same sequence; another id differs.
{
  const take = (id: string) => {
    const next = seededRandom(id);
    return [next(), next(), next(), next()];
  };
  assert.deepEqual(take('break:oak-3:17'), take('break:oak-3:17'));
  assert.notDeepEqual(take('break:oak-3:17'), take('break:oak-3:18'));
}

const PORT = 3599;
const server = createServer();
await server.listen(PORT, '127.0.0.1');

const client = new Client(`ws://127.0.0.1:${PORT}`);
const opts = (name: string) => ({ protocol: COOP_PROTOCOL_VERSION, name });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (what: string, ok: () => boolean) => {
  for (let i = 0; i < 100; i++) {
    if (ok()) return;
    await sleep(20);
  }
  throw new Error(`timeout: ${what}`);
};

const a = await client.create<any>(COOP_ROOM, opts('a'));
assert.match(a.roomId, /^[A-Z2-9]{6}$/);
const b = await client.joinById<any>(a.roomId, opts('b'));
await assert.rejects(client.joinById(a.roomId, { protocol: 0, name: 'old' }));

const seen = (): CoopPlayer | undefined => b.state.players?.get(a.sessionId);
const input = a.input<any>();
const send = (pose: Record<string, number | boolean>) => {
  Object.assign(input.data, pose);
  input.send();
};
const predict = Predict.get(b);
predict.attachAll('players', {
  x: { mode: 'lerp', delay: 100 },
  yaw: { mode: 'lerp', delay: 100, angle: true },
});

send({ x: 1, y: 2, z: 3, yaw: 3, speed: 4, airborne: true });
await until('first pose', () => seen()?.ready === true);
assert.deepEqual([seen()!.x, seen()!.y, seen()!.z, seen()!.airborne], [1, 2, 3, true]);
assert.notEqual(a.state.players.get(a.sessionId)!.slot, a.state.players.get(b.sessionId)!.slot);

// Interpolation crosses the ±π seam the short way.
const yaws: number[] = [];
const sample = setInterval(() => {
  predict.tick();
  yaws.push(predict.value(seen()!, 'yaw'));
}, 10);
await sleep(200);
send({ yaw: -3 });
await sleep(400);
clearInterval(sample);
assert.ok(yaws.every((v) => Math.abs(Math.atan2(Math.sin(v), Math.cos(v))) > 2.9), `yaw took the long way: ${yaws}`);

// Out-of-range and teleporting poses are clamped.
send({ x: 1e9, speed: Number.NaN });
await sleep(150);
const x = seen()!.x;
assert.ok(x > 1 && x < 1 + CONFIG.net.maxSpeedMps * 0.3, `speed clamp: ${x}`);
assert.ok(Number.isFinite(seen()!.speed), 'NaN speed replicated');
await until('bound clamp', () => Math.abs(seen()!.x - CONFIG.net.boundM) < 0.01 || seen()!.x > 10);
assert.ok(seen()!.x <= CONFIG.net.boundM);

// Clock: the server echoes pings. On loopback the offset is near zero.
{
  const clock = createClockEstimator(CONFIG.net.clockSamples);
  a.onMessage('clock', (m: { t: number; serverMs: number }) =>
    clock.add({ clientSendMs: m.t, serverMs: m.serverMs, clientRecvMs: Date.now() }),
  );
  for (let i = 0; i < 8; i++) {
    a.send('clock', { t: Date.now() });
    await sleep(20);
  }
  await until('clock pong', () => clock.offsetMs() !== null);
  const off = clock.offsetMs()!;
  assert.ok(Math.abs(off) < 50, `loopback clock offset ${off}`);
}

// Room fills up.
const c = await client.joinById(a.roomId, opts('c'));
const d = await client.joinById(a.roomId, opts('d'));
await assert.rejects(client.joinById(a.roomId, opts('e')));

// A dropped connection keeps the seat and comes back; a leave frees it.
let back = false;
a.reconnection.minUptime = 0;
a.onReconnect(() => (back = true));
a.connection.close(4010);
await until('marked dropped', () => seen()?.connected === false);
await until('reconnected', () => back && seen()?.connected === true);
send({ z: 4 });
await until('pose after reconnect', () => seen()!.z > 3);
await a.leave();
await until('removed on leave', () => !seen());

await Promise.all([b.leave(), c.leave(), d.leave()]);
console.log('coopRoom: ok');
await server.gracefullyShutdown(false);
process.exit(0);
