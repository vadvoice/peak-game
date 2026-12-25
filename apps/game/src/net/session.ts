import { Client, Predict } from '@colyseus/sdk';
import {
  COOP_PROTOCOL_VERSION,
  COOP_ROOM,
  type CoopPlayer,
  type JoinOptions,
} from '@peak/contracts';
import { CONFIG, DEV_PORTS } from '@peak/game-config';

export type Pose = Pick<CoopPlayer, 'x' | 'y' | 'z' | 'yaw' | 'speed' | 'airborne'>;

export type CoopSession = Awaited<ReturnType<typeof joinCoop>>;

/** The only module that talks to the Colyseus SDK. `code` = `'new'` hosts a room. */
export async function joinCoop(code: string, name: string) {
  const client = new Client(`ws://${location.hostname}:${DEV_PORTS.api}`);
  const options: JoinOptions = { protocol: COOP_PROTOCOL_VERSION, name };
  const room =
    code === 'new'
      ? await client.create<any>(COOP_ROOM, options)
      : await client.joinById<any>(code.toUpperCase(), options);

  const players = (): Map<string, CoopPlayer> => room.state.players;
  // Our seat (spawn point) is in the first state patch.
  if (!players()?.has(room.sessionId)) {
    await new Promise<void>((resolve) => room.onStateChange.once(() => resolve()));
  }

  let status: 'online' | 'reconnecting' | 'lost' = 'online';
  room.onDrop(() => (status = 'reconnecting'));
  room.onReconnect(() => (status = 'online'));
  room.onLeave(() => (status = 'lost'));

  const predict = Predict.get(room);
  const lerp = { mode: 'lerp', delay: CONFIG.net.interpDelayMs, snap: CONFIG.net.snapM } as const;
  predict.attachAll('players', {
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
    status: () => status,
    send(pose: Pose): void {
      if (status !== 'online') return;
      Object.assign(input.data, pose);
      input.send();
    },
    /** Once per render frame, before reading `smooth`. */
    tick: () => void predict.tick(),
    smooth: (player: CoopPlayer, field: 'x' | 'y' | 'z' | 'yaw') => predict.value(player, field),
  };
}
