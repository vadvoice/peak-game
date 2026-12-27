import { defineRoom, defineServer } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { COOP_ROOM } from '@peak/contracts';
import { CoopRoom } from './coopRoom';

/** Co-op rooms open at once on this process; a create past this is rejected. */
export const MAX_ROOMS = 50;

export function createServer() {
  return defineServer({
    rooms: { [COOP_ROOM]: defineRoom(CoopRoom, { maxRooms: MAX_ROOMS }) },
    transport: new WebSocketTransport(),
  });
}
