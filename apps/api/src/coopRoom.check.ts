import assert from 'node:assert/strict';
import { Client, Predict } from '@colyseus/sdk';
import { COOP_PROTOCOL_VERSION, COOP_ROOM, type CoopPlayer } from '@peak/contracts';
import { CONFIG } from '@peak/game-config';
import { createServer } from './server';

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
