import { randomInt } from 'node:crypto';
import { Room, ServerError, matchMaker, type Client } from '@colyseus/core';
import { schema, t } from '@colyseus/schema';
import {
  ClockPingSchema,
  CoopActionIdSchema,
  CoopActionTickSchema,
  COOP_BREAK_MESSAGE,
  COOP_BREAKABLE_RESET_DONE_MESSAGE,
  COOP_BREAKABLE_RESET_MESSAGE,
  COOP_HIT_MESSAGE,
  COOP_REVIVE_MESSAGE,
  ReviveHoldSchema,
  COOP_CLOCK_MESSAGE,
  COOP_ROOM,
  COOP_BURST_MESSAGE,
  COOP_HIT_ACCEPTED_MESSAGE,
  RevengePhaseIdSchema,
  JoinOptionsSchema,
  type CoopPlayer,
  type JoinOptions,
} from '@peak/contracts';
import { CONFIG } from '@peak/game-config';
import { coopScenario } from '@peak/scenarios';
import { createBreakableService, type BreakableService } from './breakables';
import { applyHeroDamage, createCombatAuthority, type CombatAuthority } from './combatAuthority';
import { createHostileService, type HostileService } from './hostiles';
import { createAllyService, type AllyService } from './allies';
import { clampField, nextPosition } from './spawn';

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
    action: t.uint8(),
    actionTick: t.float64(),
    hp: t.float32(),
    maxHp: t.float32(),
    downed: t.boolean(),
    revenge: t.uint8(),
    sprint: t.boolean(),
    jumpTick: t.float64(),
    landTick: t.float64(),
    hitTick: t.float64(),
    knockTick: t.float64(),
  },
  'Player',
);

const Breakable = schema(
  {
    id: t.string(),
    hp: t.float32(),
    state: t.string(),
    fallDir: t.float32(),
    seed: t.uint32(),
    startTick: t.float64(),
  },
  'Breakable',
);

const Hostile = schema(
  {
    archetype: t.string(),
    x: t.float32(),
    y: t.float32(),
    z: t.float32(),
    yaw: t.float32(),
    state: t.string(),
    stateStart: t.float64(),
    route: t.string(),
    routeStart: t.float64(),
    hp: t.float32(),
    maxHp: t.float32(),
  },
  'Hostile',
);

const Ally = schema(
  {
    owner: t.string(),
    x: t.float32(),
    y: t.float32(),
    z: t.float32(),
    yaw: t.float32(),
    state: t.string(),
    stateStart: t.float64(),
    hitStart: t.float64(),
    hp: t.float32(),
    maxHp: t.float32(),
  },
  'Ally',
);

const CoopState = schema(
  {
    players: t.map(Player),
    breakables: t.map(Breakable),
    hostiles: t.map(Hostile),
    allies: t.map(Ally),
  },
  'CoopState',
);

const Pose = schema(
  {
    x: t.float32(),
    y: t.float32(),
    z: t.float32(),
    yaw: t.float32(),
    speed: t.float32(),
    airborne: t.boolean(),
    action: t.uint8(),
    actionTick: t.float64(),
    revenge: t.uint8(),
    sprint: t.boolean(),
    jumpTick: t.float64(),
    landTick: t.float64(),
  },
  'Pose',
);

/**
 * The ready, connected heroes when the room must recover (all of them downed, and no shared reset
 * within the cooldown); null otherwise. Pure, so the check can run without a room.
 */
export function allDownHeroes<P extends Pick<CoopPlayer, 'ready' | 'connected' | 'downed'>>(
  players: readonly P[],
  nowMs: number,
  lastResetMs: number,
): P[] | null {
  const ready = players.filter((p) => p.ready && p.connected);
  if (ready.length === 0 || !ready.every((p) => p.downed)) return null;
  if (nowMs - lastResetMs < CONFIG.net.allDownResetSec * 1000) return null;
  return ready;
}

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
  private breakables!: BreakableService;
  private combat!: CombatAuthority;
  private hostiles!: HostileService;
  private allies!: AllyService;
  /** Server time of the last shared reset; the all-down recovery waits out its cooldown. */
  private lastSharedResetMs = -Infinity;
  /** Allies asked for at create (`?allies=N` on the host's join); the cap applies at spawn. */
  private alliesRequested = 0;
  /** The room's scenario, read from the create options (the first joiner's choice). Set in onCreate. */
  private scenario = coopScenario(undefined);
  maxClients = CONFIG.net.maxPlayers;
  patchRate = CONFIG.net.patchRateMs;

  /** Input instances that have decoded at least one real pose. The room's default input is a zero pose, not a spawn. */
  private sent = new WeakSet<object>();

  inputs = this.defineInput(Pose, {
    bufferMaxSize: 0, // only the latest pose matters
    // Callback form runs on every decoded frame, so it also marks the first real pose.
    sanitize: (f) => {
      f.x = clampField(f.x, bound);
      f.y = clampField(f.y, bound);
      f.z = clampField(f.z, bound);
      f.yaw = clampField(f.yaw, [-Math.PI, Math.PI]);
      f.speed = clampField(f.speed, [0, maxSpeedMps]);
      this.sent.add(f);
    },
  });

  async onCreate(options: { maxRooms: number; scenario?: string }): Promise<void> {
    const open = await matchMaker.query({ name: COOP_ROOM });
    if (open.length >= options.maxRooms) {
      throw new ServerError(503, 'Too many co-op rooms right now, try again later');
    }
    // Created by the first joiner, so their create options pick the scenario; unknown or missing falls back to the default.
    this.scenario = coopScenario(options.scenario);
    // Redraw on the rare clash with a live room (32^6 codes).
    // shortcut: the count and the clash check race with simultaneous creates, so the cap can overshoot by a few rooms.
    let id = newRoomCode();
    while ((await matchMaker.findRoomsByIds([id])).size > 0) id = newRoomCode();
    this.roomId = id;
    void this.setPrivate();
    this.setFixedTimestep((ctx) => this.step(ctx.dt), CONFIG.net.tickHz);
    this.onMessage(COOP_CLOCK_MESSAGE, (client, message) => {
      const ping = ClockPingSchema.safeParse(message);
      if (ping.success) client.send(COOP_CLOCK_MESSAGE, { t: ping.data.t, serverMs: Date.now() });
    });
    this.breakables = createBreakableService({
      scenario: this.scenario,
      records: this.state.breakables,
      makeRecord: () => new Breakable(),
      poseOf: (sessionId) => this.state.players.get(sessionId),
      onBroken: (id) => this.hostiles.dropNav(id),
    });
    this.onMessage(COOP_BREAK_MESSAGE, (client, message) => {
      const reason = this.breakables.hit(client.sessionId, message);
      if (reason) console.info(`[coop] break ${message.id} from ${client.sessionId} rejected: ${reason}`);
    });
    this.onMessage(COOP_BREAKABLE_RESET_MESSAGE, () => this.sharedReset(Date.now()));
    this.combat = createCombatAuthority(this, (ev) => this.broadcast(COOP_HIT_ACCEPTED_MESSAGE, ev));
    this.onMessage(COOP_HIT_MESSAGE, (client, message) => {
      this.combat.hit(client.sessionId, message, Date.now());
    });
    this.onMessage(COOP_REVIVE_MESSAGE, (client, message) => {
      const hold = ReviveHoldSchema.safeParse(message);
      if (hold.success) this.combat.setReviving(client.sessionId, hold.data.holding);
    });
    this.onMessage(COOP_BURST_MESSAGE, (client) => {
      this.combat.burst(client.sessionId, Date.now());
    });
    this.allies = createAllyService({
      records: this.state.allies,
      makeRecord: () => new Ally(),
      players: () => this.state.players,
      requested: () => this.alliesRequested,
      scenarioMax: this.scenario.allies?.max,
      hostiles: () => this.hostiles,
    });
    this.hostiles = createHostileService({
      scenario: this.scenario,
      records: this.state.hostiles,
      makeRecord: () => new Hostile(),
      players: () => this.state.players,
      hurt: (heroId, damage, sourceId, nowMs) => applyHeroDamage(this, heroId, damage, sourceId, nowMs),
      combat: this.combat,
      allies: {
        heroes: () => this.allies.heroes(),
        hurt: (id, damage, nowMs) => this.allies.hurt(id, damage, nowMs),
      },
    });
  }

  onAuth(_client: Client, options: unknown): JoinOptions {
    const parsed = JoinOptionsSchema.safeParse(options);
    if (!parsed.success) throw new ServerError(400, 'Bad join options (client out of date?)');
    return parsed.data;
  }

  onJoin(client: Client, _options: unknown, auth: JoinOptions): void {
    // The first join (the host) sets how many allies the room asks for; later joiners do not change it.
    if (this.state.players.size === 0) this.alliesRequested = auth.allies ?? 0;
    const taken = new Set([...this.state.players.values()].map((p) => p.slot));
    let slot = 0;
    while (taken.has(slot)) slot++;
    const player = new Player();
    player.slot = slot;
    player.name = auth.name;
    player.connected = true;
    player.hp = CONFIG.hp.max;
    player.maxHp = CONFIG.hp.max;
    player.downed = false;
    player.hitTick = 0;
    player.knockTick = 0;
    this.state.players.set(client.sessionId, player);
  }

  /** Clears the shared breakables and hostiles, then tells clients to restore their props. */
  private sharedReset(nowMs: number): void {
    this.breakables.reset();
    this.hostiles.reset();
    this.lastSharedResetMs = nowMs;
    this.broadcast(COOP_BREAKABLE_RESET_DONE_MESSAGE, { serverMs: nowMs });
  }

  /** Every ready, connected hero downed: reset the shared world and stand the heroes up, so the room is never stuck. */
  private recoverIfAllDown(nowMs: number): void {
    const ready = allDownHeroes([...this.state.players.values()], nowMs, this.lastSharedResetMs);
    if (!ready) return;
    this.sharedReset(nowMs);
    for (const p of ready) {
      p.hp = p.maxHp;
      p.downed = false;
    }
  }

  private step(dt: number): void {
    const maxStep = maxSpeedMps * dt;
    const now = Date.now();
    for (const [sessionId, player] of this.state.players) {
      const pose = this.inputs.get(sessionId)?.latest;
      if (!pose) continue;
      const to = nextPosition(player, pose, this.sent.has(pose), player.ready, maxStep);
      if (!to) continue;
      // Assign only changed fields, so an idle hero marks nothing dirty.
      if (player.x !== to.x) player.x = to.x;
      if (player.y !== to.y) player.y = to.y;
      if (player.z !== to.z) player.z = to.z;
      if (player.yaw !== pose.yaw) player.yaw = pose.yaw;
      if (player.speed !== pose.speed) player.speed = pose.speed;
      if (player.airborne !== pose.airborne) player.airborne = pose.airborne;
      // Stored as sent once validated; the clients decide whether it is still live.
      const action = CoopActionIdSchema.parse(pose.action);
      const actionTick = CoopActionTickSchema.parse(pose.actionTick);
      if (player.action !== action) player.action = action;
      const revenge = RevengePhaseIdSchema.parse(pose.revenge);
      if (player.revenge !== revenge) player.revenge = revenge;
      if (player.actionTick !== actionTick) player.actionTick = actionTick;
      if (player.sprint !== pose.sprint) player.sprint = pose.sprint;
      const jumpTick = CoopActionTickSchema.parse(pose.jumpTick);
      const landTick = CoopActionTickSchema.parse(pose.landTick);
      if (player.jumpTick !== jumpTick) player.jumpTick = jumpTick;
      if (player.landTick !== landTick) player.landTick = landTick;
      if (!player.ready) player.ready = true;
      this.combat.record(sessionId, { x: player.x, y: player.y, z: player.z, yaw: player.yaw }, now);
    }
    this.recoverIfAllDown(now);
    this.combat.step(dt, now);
    this.allies.step(dt, now);
    this.hostiles.step(dt, now);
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
    this.combat.forget(client.sessionId);
    this.state.players.delete(client.sessionId);
  }
}
