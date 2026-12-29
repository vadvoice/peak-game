import { ClockPongSchema, COOP_CLOCK_MESSAGE } from '@peak/contracts';
import { CONFIG } from '@peak/game-config';
import { createClockEstimator, serverNow as toServerNow } from '@peak/sim';

type ClockRoom = {
  send(type: string, message: unknown): void;
  onMessage(type: string, handler: (message: unknown) => void): void;
};

/** Smoothed server-minus-client offset, from pings sent through the room. */
export function createClock(room: ClockRoom) {
  const estimator = createClockEstimator(CONFIG.net.clockSamples);
  room.onMessage(COOP_CLOCK_MESSAGE, (message) => {
    const pong = ClockPongSchema.safeParse(message);
    if (!pong.success) return;
    estimator.add({ clientSendMs: pong.data.t, serverMs: pong.data.serverMs, clientRecvMs: Date.now() });
  });
  const ping = () => room.send(COOP_CLOCK_MESSAGE, { t: Date.now() });
  ping();
  const timer = setInterval(ping, CONFIG.net.clockPingMs);
  return {
    /** Server minus client, ms. Null until the first pong. */
    offsetMs: (): number | null => estimator.offsetMs(),
    /** Server time now. Equals client time until the first pong. */
    serverNow: (): number => toServerNow(Date.now(), estimator.offsetMs() ?? 0),
    stop: (): void => clearInterval(timer),
  };
}
