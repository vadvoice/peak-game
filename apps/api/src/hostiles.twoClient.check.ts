import assert from 'node:assert/strict';
import { Client } from '@colyseus/sdk';
import { COOP_HIT_MESSAGE, COOP_PROTOCOL_VERSION, COOP_ROOM } from '@peak/contracts';
import { COMBO_MOVES } from '@peak/game-config';
import { createServer } from './server';

// Two clients on one loopback room: both see the same hostile records, and one hero's hit lowers
// the hostile's hp on both screens.
const PORT = 3598;
const MOVE = 'hopakKick' as const;
const hit = COMBO_MOVES[MOVE].hit!;
const BODY_Y = 0.7; // hostile capsule centre (CONFIG.enemy half height + radius); heroes match it for the dy test
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (what: string, ok: () => boolean) => {
  for (let i = 0; i < 200; i++) {
    if (ok()) return;
    await sleep(20);
  }
  throw new Error(`timeout: ${what}`);
};

const server = createServer();
await server.listen(PORT, '127.0.0.1');
try {
  const client = new Client(`ws://127.0.0.1:${PORT}`);
  const opts = (name: string) => ({ protocol: COOP_PROTOCOL_VERSION, name });
  const a = await client.create<any>(COOP_ROOM, opts('a'));
  const b = await client.joinById<any>(a.roomId, opts('b'));

  await until('hostiles replicated', () => (b.state.hostiles?.size ?? 0) > 0 && (a.state.hostiles?.size ?? 0) > 0);
  const h0 = a.state.hostiles.get('hostile:0')!;

  // One input stream per client, as coopRoom.check does; each call to input() is a new stream.
  const inA = a.input();
  const inB = b.input();
  const sendPose = (input: any, x: number, z: number, yaw: number) => {
    Object.assign(input.data, { x, y: BODY_Y, z, yaw, speed: 0, airborne: false, action: 0, actionTick: 0 });
    input.send();
  };
  // The room marks a hero ready on the SDK's default pose, so the first real pose walks in from the
  // origin at the clamped speed. Wait until A is within the kick's reach of the hostile, then face it.
  const me = () => a.state.players.get(a.sessionId)!;
  const hostile = () => a.state.hostiles.get('hostile:0')!;
  sendPose(inA, h0.x, h0.z - 0.9, 0);
  sendPose(inB, h0.x + 6, h0.z + 6, 0);
  await until('hero A within reach', () => Math.hypot(me().x - hostile().x, me().z - hostile().z) < 1.6);
  const yaw = Math.atan2(hostile().x - me().x, hostile().z - me().z);
  sendPose(inA, me().x, me().z, yaw);
  await until('hero A faces the hostile', () => Math.abs(Math.atan2(Math.sin(me().yaw - yaw), Math.cos(me().yaw - yaw))) < 0.05);

  const maxHp = a.state.hostiles.get('hostile:0')!.maxHp;
  const before = a.state.hostiles.get('hostile:0')!.hp;
  a.send(COOP_HIT_MESSAGE, { targetId: 'hostile:0', kind: MOVE, damage: hit.damage, attackTick: Date.now(), eventId: 'a:1', swingId: 1 });
  await until('hp drops on A', () => a.state.hostiles.get('hostile:0')!.hp < before);
  await until('hp drops on B', () => b.state.hostiles.get('hostile:0')!.hp < before);

  // Let the room run a few seconds, then compare the two screens.
  await sleep(2000);
  const idsA = [...a.state.hostiles.keys()].sort();
  const idsB = [...b.state.hostiles.keys()].sort();
  assert.deepEqual(idsA, idsB, 'same hostile ids on both clients');
  assert.ok(idsA.length >= 2, `hostiles on the pad: ${idsA.length}`);
  for (const id of idsA) {
    const ha = a.state.hostiles.get(id)!;
    const hb = b.state.hostiles.get(id)!;
    assert.ok(Math.hypot(ha.x - hb.x, ha.z - hb.z) < 0.5, `${id} position differs: ${ha.x},${ha.z} vs ${hb.x},${hb.z}`);
  }
  const hpA = a.state.hostiles.get('hostile:0')!.hp;
  const hpB = b.state.hostiles.get('hostile:0')!.hp;
  assert.ok(Math.abs(hpA - hpB) < 0.01, `hp differs: ${hpA} vs ${hpB}`);
  assert.ok(hpA <= maxHp - hit.damage + 0.01 && hpA > 0, `hp after one hit: ${hpA} of ${maxHp}`);

  await Promise.all([a.leave(), b.leave()]);
  console.log('hostiles two-client: ok');
} catch (err) {
  console.error(err);
  process.exitCode = 1;
} finally {
  await server.gracefullyShutdown(false);
  process.exit(process.exitCode ?? 0);
}
