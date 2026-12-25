# Co-op multiplayer

## Purpose

A host invites real players into their session and they fight together, in the style of Helldivers 2 co-op. Transport and rooms: [Colyseus](https://github.com/colyseus/colyseus). PvP is out of scope.

## Rules

### Session (LAW)

- Invite-only room. The invite code is the room id; friends join by link, also mid-session.
- The server owns the room. There is no host player, so a leaving host ends nothing.
- A dropped player keeps their seat for `CONFIG.net.reconnectSec`. The room closes when empty.
- Seats: `CONFIG.net.maxPlayers`.

### Authority (LAW)

| What | Owner |
| --- | --- |
| A player's own hero movement | That client. It simulates as in solo play and sends its pose; the server clamps speed and bounds, then replicates |
| Hits, HP, hostiles, loot, orders (when shared) | Server |
| Hit-stop, camera shake, VFX, SFX | Each client, locally ([feel](../design/feel.md) §1.6). Never stall the shared sim |

Owner-authoritative movement gives the player no input lag and leaves the hero controller as it is. A modified client can cheat its position; that is accepted among invited friends. PvP would need server-simulated movement with client prediction.

Rejected: running the hostile AI in the host's browser. A backgrounded tab would stall everyone, and a leaving host would need migration.

### Data flow

1. Join options are validated with `JoinOptionsSchema` (`@peak/contracts`), which carries the protocol version.
2. Each client sends its pose at `CONFIG.net.tickHz` through the Colyseus input channel. The server keeps only the latest one.
3. The server copies poses into room state every fixed step and sends patches every `CONFIG.net.patchRateMs`.
4. Clients draw remote heroes `CONFIG.net.interpDelayMs` in the past (Colyseus `Predict`, `lerp`).

Transport is the default WebSocket. Change it only when a measurement shows a need.

## Where it lives

| Piece | Path |
| --- | --- |
| Server, room, binary schemas | `apps/api/src/` |
| Client SDK adapter and remote heroes | `apps/game/src/net/` |
| Join options and state type | `packages/contracts/src/room.ts` |
| Tunables | `CONFIG.net` in `@peak/game-config` |

## Run

- `pnpm dev`, then open `http://localhost:3500/arena.html?coop=new` and share the link shown. `?name=` sets the display name.
- The co-op server binds to `127.0.0.1` by default. For LAN friends, start it with `COOP_HOST=0.0.0.0 pnpm --filter @peak/api dev`, run the game with `pnpm --filter @peak/game dev --host`, and open the page by the machine's LAN address so the invite link works for others. There is no auth, so only do this on a network you trust.
- Simulate latency: `COLYSEUS_LATENCY=200 pnpm --filter @peak/api start`.
- Self-check: `pnpm --filter @peak/api check`.

## Roadmap

1. Separate combat and AI simulation from the visuals into `packages/sim`, so the server can run it. `mainCharacterController.ts` and `enemy.ts` drive three.js objects today. This is the largest cost.
2. Server hostiles, hits and HP on the arena; remote attack animations; downed and revive.
3. Squads in co-op.
4. Strip world: bake colliders to data. Some are derived from loaded GLB bounds, which the server does not have.
5. Invite UI in the title shell, hosting and region, load test at the full unit budget.

## Status

Arena spike built; see [phase log](../log/phase-log.md).

## Open questions

- Party cap with several players. Suggested: `CONFIG.party.maxIncludingMainCharacter` covers the whole session, heroes included, which keeps the animated-unit budget.
- Who may collide with whom: remote heroes have no physics body yet.
