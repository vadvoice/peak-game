import { randomInt } from 'node:crypto';
import { Room, ServerError, matchMaker, type Client } from '@colyseus/core';
import { schema, t } from '@colyseus/schema';
import { COOP_ROOM, JoinOptionsSchema, type JoinOptions } from '@peak/contracts';
import { CONFIG } from '@peak/game-config';

const Player = schema(
  {
    x: t.float32(),
    y: t.float32(),
    z: t.float32(),
    yaw: t.float32(),
    speed: t.float32(),
    airborne: t.boolean(),
    slot: t.uint8(),
    ready: t.boolean(),
    connected: t.boolean(),
    name: t.string(),
  },
  'Player',
);

const CoopState = schema({ players: t.map(Player) }, 'CoopState');

const Pose = schema(
  {
    x: t.float32(),
    y: t.float32(),
    z: t.float32(),
    yaw: t.float32(),
    speed: t.float32(),
    airborne: t.boolean(),
  },
  'Pose',
);

/** No 0/O or 1/I: codes get read out loud. */
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function newRoomCode(): string {
  return Array.from({ length: 6 }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join('');
}

const { boundM, maxSpeedMps } = CONFIG.net;
const bound = [-boundM, boundM] as const;

/**
 * Invite-only co-op room. Each client owns its hero's movement and sends the
 * pose; the server clamps it and replicates.
 */
export class CoopRoom extends Room {
  state = new CoopState();
  maxClients = CONFIG.net.maxPlayers;
  patchRate = CONFIG.net.patchRateMs;

  inputs = this.defineInput(Pose, {
    bufferMaxSize: 0, // only the latest pose matters
    sanitize: {
      x: bound,
      y: bound,
      z: bound,
      yaw: [-Math.PI, Math.PI],
      speed: [0, maxSpeedMps],
    },
  });

  async onCreate(options: { maxRooms: number }): Promise<void> {
    const open = await matchMaker.query({ name: COOP_ROOM });
    if (open.length >= options.maxRooms) {
      throw new ServerError(503, 'Too many co-op rooms right now, try again later');
    }
    // Redraw on the rare clash with a live room (32^6 codes).
    // shortcut: the count and the clash check race with simultaneous creates, so the cap can overshoot by a few rooms.
    let id = newRoomCode();
    while ((await matchMaker.findRoomsByIds([id])).size > 0) id = newRoomCode();
    this.roomId = id;
    void this.setPrivate();
    this.setFixedTimestep((ctx) => this.step(ctx.dt), CONFIG.net.tickHz);
  }

  onAuth(_client: Client, options: unknown): JoinOptions {
    const parsed = JoinOptionsSchema.safeParse(options);
    if (!parsed.success) throw new ServerError(400, 'Bad join options (client out of date?)');
    return parsed.data;
  }

  onJoin(client: Client, _options: unknown, auth: JoinOptions): void {
    const taken = new Set([...this.state.players.values()].map((p) => p.slot));
    let slot = 0;
    while (taken.has(slot)) slot++;
    const player = new Player();
    player.slot = slot;
    player.name = auth.name;
    player.connected = true;
    this.state.players.set(client.sessionId, player);
  }

  private step(dt: number): void {
    const maxStep = maxSpeedMps * dt;
    for (const [sessionId, player] of this.state.players) {
      const pose = this.inputs.get(sessionId)?.latest;
      if (!pose) continue;
      // The first pose is the spawn: nothing to clamp it against, and the fields are still unset.
      const from = player.ready ? player : pose;
      const dx = pose.x - from.x;
      const dy = pose.y - from.y;
      const dz = pose.z - from.z;
      const dist = Math.hypot(dx, dy, dz);
      const k = dist > maxStep ? maxStep / dist : 1;
      // Assign only changed fields, so an idle hero marks nothing dirty.
      const x = from.x + dx * k;
      const y = from.y + dy * k;
      const z = from.z + dz * k;
      if (player.x !== x) player.x = x;
      if (player.y !== y) player.y = y;
      if (player.z !== z) player.z = z;
      if (player.yaw !== pose.yaw) player.yaw = pose.yaw;
      if (player.speed !== pose.speed) player.speed = pose.speed;
      if (player.airborne !== pose.airborne) player.airborne = pose.airborne;
      if (!player.ready) player.ready = true;
    }
  }

  onDrop(client: Client): void {
    const player = this.state.players.get(client.sessionId);
    if (player) player.connected = false;
    // Rejects when the window expires; onLeave does the cleanup.
    this.allowReconnection(client, CONFIG.net.reconnectSec).catch(() => {});
  }

  onReconnect(client: Client): void {
    const player = this.state.players.get(client.sessionId);
    if (player) player.connected = true;
  }

  onLeave(client: Client): void {
    this.state.players.delete(client.sessionId);
  }
}
