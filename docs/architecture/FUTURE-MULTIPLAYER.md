# Future multiplayer (planned)

> **Status:** Intent only — not scheduled in current stages. Single-player loop and sandbox fun stay first ([game-design-and-tech.md](../game-design-and-tech.md) decision #12, [vision.md](../vision.md) non-goals).

## Direction

**Transport / rooms:** [Colyseus](https://github.com/colyseus/colyseus) — authoritative game server, room-based matchmaking, `@colyseus/schema` (or project-chosen sync layer) for replicated state.

**Where it lives (when built):**

| Piece | Placeholder |
| --- | --- |
| Game client | `apps/game` — join room, send input, apply server state |
| Server | Future `apps/api` (reserved port **3501** — [PORTS.md](./PORTS.md)) |
| Wire contracts | `@peak/contracts` (Zod today; extend for room messages / snapshots) |

## Design constraints already in docs

- **Server authority** for combat hits and squad-affecting events; client prediction only where explicitly designed.
- **Hit-stop / juice:** local to participants only — never stall global sim for remote peers ([game-design-and-tech.md](../game-design-and-tech.md) §1.6 multiplayer-safe hit-stop).
- **Party cap:** `CONFIG.party` max 10 including Hetman — room design must respect or deliberately override with a product decision.
- **Physics:** Rapier sim today is browser-local; multiplayer pass must define what runs on server vs replicated snapshots (no implementation in sandbox).

## Out of scope until multiplayer milestone

Open-world streaming sync, full physics rollback, and voice/chat — revisit when Colyseus room shape and tick rate are chosen.

## When to start

After Stage 2–3 single-player acceptance (orders, skirmish, hub loop) and a written room scope (co-op squad? PvP strip? session length). Then: spike Colyseus + minimal `@peak/contracts` room schema + one synchronized variable (e.g. Hetman position) before gameplay replication.