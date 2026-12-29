import { Client, Predict } from '@colyseus/sdk';
import {
  BreakableResetDoneSchema,
  COOP_BURST_MESSAGE,
  COOP_BREAKABLE_RESET_DONE_MESSAGE,
  COOP_BREAKABLE_RESET_MESSAGE,
  COOP_BREAK_MESSAGE,
  COOP_HIT_MESSAGE,
  COOP_HIT_ACCEPTED_MESSAGE,
  COOP_PROTOCOL_VERSION,
  HitAcceptedSchema,
  COOP_REVIVE_MESSAGE,
  COOP_ROOM,
  type BreakableHit,
  type HitAccepted,
  type HitRequest,
  type CoopAlly,
  type CoopBreakable,
  type CoopHostile,
  type CoopPlayer,
  type JoinOptions,
} from '@peak/contracts';
import { CONFIG, DEV_PORTS } from '@peak/game-config';
import { createClock } from './clock';

export type Pose = Pick<
  CoopPlayer,
  'x' | 'y' | 'z' | 'yaw' | 'speed' | 'airborne' | 'action' | 'actionTick' | 'revenge' | 'sprint' | 'jumpTick' | 'landTick'
>;

export type CoopSession = Awaited<ReturnType<typeof joinCoop>>;

/** The only module that talks to the Colyseus SDK. `code` = `'new'` hosts a room. */
export async function joinCoop(code: string, name: string, allies = 0) {
  const client = new Client(`ws://${location.hostname}:${import.meta.env.VITE_COOP_PORT ?? DEV_PORTS.api}`);
  const options: JoinOptions = { protocol: COOP_PROTOCOL_VERSION, name, ...(allies > 0 ? { allies } : {}) };
  const room =
    code === 'new'
      ? await client.create<any>(COOP_ROOM, options)
      : await client.joinById<any>(code.toUpperCase(), options);

  const players = (): Map<string, CoopPlayer> => room.state.players;
  // Our seat (spawn point) is in the first state patch.
  if (!players()?.has(room.sessionId)) {
    await new Promise<void>((resolve) => room.onStateChange.once(() => resolve()));
  }

  const clock = createClock(room);
  let status: 'online' | 'reconnecting' | 'lost' = 'online';
  room.onDrop(() => (status = 'reconnecting'));
  room.onReconnect(() => (status = 'online'));
  room.onLeave(() => {
    status = 'lost';
    clock.stop();
  });

  const predict = Predict.get(room);
  const lerp = { mode: 'lerp', delay: CONFIG.net.interpDelayMs, snap: CONFIG.net.snapM } as const;
  predict.attachAll('players', {
    x: lerp,
    y: lerp,
    z: lerp,
    yaw: { mode: 'lerp', delay: CONFIG.net.interpDelayMs, angle: true },
  });
  predict.attachAll('hostiles', {
    x: lerp,
    y: lerp,
    z: lerp,
    yaw: { mode: 'lerp', delay: CONFIG.net.interpDelayMs, angle: true },
  });

  const input = room.input<any>();

  return {
    code: room.roomId,
    sessionId: room.sessionId,
    slot: players().get(room.sessionId)!.slot,
    players,
    clock,
    status: () => status,
    send(pose: Pose): void {
      if (status !== 'online') return;
      Object.assign(input.data, pose);
      input.send();
    },
    /** Server-owned break records, keyed by breakable id. */
    breakables: (): Map<string, CoopBreakable> => room.state.breakables,
    /** Server-owned hostile records, keyed by hostile id. Positions interpolate through `smoothHostile`. */
    hostiles: (): Map<string, CoopHostile> => room.state.hostiles,
    /** Server-owned allies, keyed by ally id. */
    allies: (): Map<string, CoopAlly> => room.state.allies,
    smoothHostile: (h: CoopHostile, field: 'x' | 'y' | 'z' | 'yaw') => predict.value(h, field),
    /** A hit on a shared breakable. The server answers with the break record, not this client. */
    hitBreakable(hit: BreakableHit): void {
      if (status !== 'online') return;
      room.send(COOP_BREAK_MESSAGE, hit);
    },
    /** Asks the server to clear the shared breakables. Everyone, this client included, hears it back. */
    resetBreakables(): void {
      if (status !== 'online') return;
      room.send(COOP_BREAKABLE_RESET_MESSAGE);
    },
    /** Server's reset notice: `serverMs` is when the book was cleared. */
    onBreakablesReset(handler: (serverMs: number) => void): void {
      room.onMessage(COOP_BREAKABLE_RESET_DONE_MESSAGE, (message: unknown) => {
        const done = BreakableResetDoneSchema.safeParse(message);
        if (done.success) handler(done.data.serverMs);
      });
    },
    /** The slam's wind burst from this hero: the server shoves shovable targets in radius. */
    burst(): void {
      if (status !== 'online') return;
      room.send(COOP_BURST_MESSAGE);
    },
    /** A melee hit the server checks against the rewound pose. Its HP change comes back in state. */
    hit(req: HitRequest): void {
      if (status !== 'online') return;
      room.send(COOP_HIT_MESSAGE, req);
    },
    /** Accepted blows from any hero (the server's view). The attacker's own client skips its echo. */
    onHitAccepted(fn: (ev: HitAccepted) => void): void {
      room.onMessage(COOP_HIT_ACCEPTED_MESSAGE, (raw: unknown) => {
        const parsed = HitAcceptedSchema.safeParse(raw);
        if (parsed.success) fn(parsed.data);
      });
    },
    /** This hero holds revive (sent on change only). The server times the hold. */
    setReviving(holding: boolean): void {
      if (status !== 'online') return;
      room.send(COOP_REVIVE_MESSAGE, { holding });
    },
    /** Once per render frame, before reading `smooth`. */
    tick: () => void predict.tick(),
    smooth: (player: CoopPlayer, field: 'x' | 'y' | 'z' | 'yaw') => predict.value(player, field),
  };
}
