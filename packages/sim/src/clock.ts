/**
 * Clock offset from ping/pong samples. Pure: the caller supplies the times.
 * offset = serverMs - (clientSendMs + clientRecvMs) / 2. The error is at most half the round trip.
 */

export type ClockSample = {
  clientSendMs: number;
  serverMs: number;
  clientRecvMs: number;
};

/** Keeps the last `size` samples; the offset comes from the one with the smallest round trip. */
export function createClockEstimator(size: number) {
  const window: { offsetMs: number; rttMs: number }[] = [];
  return {
    /** Adds a sample. Ignores one whose receive time precedes its send time. */
    add(sample: ClockSample): void {
      const rttMs = sample.clientRecvMs - sample.clientSendMs;
      if (!(rttMs >= 0)) return;
      const offsetMs = sample.serverMs - (sample.clientSendMs + sample.clientRecvMs) / 2;
      window.push({ offsetMs, rttMs });
      if (window.length > size) window.shift();
    },
    /** Server minus client, ms. Null until the first sample. */
    offsetMs(): number | null {
      let best: { offsetMs: number; rttMs: number } | null = null;
      for (const s of window) if (!best || s.rttMs < best.rttMs) best = s;
      return best ? best.offsetMs : null;
    },
  };
}

/** Server time for a client time, given an offset from `createClockEstimator`. */
export function serverNow(clientNow: number, offsetMs: number): number {
  return clientNow + offsetMs;
}
