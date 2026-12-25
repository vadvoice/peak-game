import { defineRoom, defineServer } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { COOP_ROOM } from '@peak/contracts';
import { CoopRoom } from './coopRoom';

export function createServer() {
  return defineServer({
    rooms: { [COOP_ROOM]: defineRoom(CoopRoom) },
    transport: new WebSocketTransport(),
  });
}
