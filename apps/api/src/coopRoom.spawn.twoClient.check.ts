import assert from 'node:assert/strict';
import { Client } from '@colyseus/sdk';
import { COOP_PROTOCOL_VERSION, COOP_ROOM } from '@peak/contracts';
import { createServer } from './server';

const PORT = 3598;
const server = createServer();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

try {
  await server.listen(PORT, '127.0.0.1');
  const client = new Client(`ws://127.0.0.1:${PORT}`);
  const opts = (name: string) => ({ protocol: COOP_PROTOCOL_VERSION, name });

  const a = await client.create<any>(COOP_ROOM, opts('a'));
  const b = await client.joinById<any>(a.roomId, opts('b'));

  // Before any real pose the server state must not be "ready" (the seeded zero input is not a spawn).
  await sleep(300);
  assert.equal(a.state.players.get(a.sessionId)?.ready ?? false, false, 'hero ready before any real pose');
  assert.equal(b.state.players.get(b.sessionId)?.ready ?? false, false, 'hero ready before any real pose');

  // Each client sends one real pose; the server must place it at once, not clamp it from the origin.
  const sendPose = (room: any, x: number, z: number) => {
    const input = room.input();
    Object.assign(input.data, { x, y: 0, z, yaw: 0, speed: 0, airborne: false, action: 0, actionTick: 0 });
    input.send();
  };
  sendPose(a, 30, 30);
  sendPose(b, -30, 20);

  const near = (p: any, x: number, z: number) =>
    !!p && p.ready && Math.abs(p.x - x) < 0.01 && Math.abs(p.z - z) < 0.01;
  // Wait (bounded) for the server to replicate both spawns.
  for (let i = 0; i < 50 && !(near(a.state.players.get(a.sessionId), 30, 30) && near(a.state.players.get(b.sessionId), -30, 20)); i++) {
    await sleep(20);
  }
  for (const [label, sid, x, z] of [
    ['a', a.sessionId, 30, 30],
    ['b', b.sessionId, -30, 20],
  ] as const) {
    const p = a.state.players.get(sid);
    assert.ok(near(p, x, z), `hero ${label} at (${p?.x}, ${p?.z}), want (${x}, ${z})`);
  }

  await Promise.all([a.leave(), b.leave()]);
  console.log('coopRoom.spawn.twoClient: ok');
} finally {
  await server.gracefullyShutdown(false);
}
process.exit(0);
