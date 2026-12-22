# Local dev ports (3500–3505)

Reserved for **peak-game** workspace processes on `localhost`. Keep other lab apps off this block to avoid clashes.

| Port | Assignee | Status |
| --- | --- | --- |
| **3500** | `@peak/game` (Vite dev server) | In use |
| **3501** | `@peak/api` (future Colyseus game server) | Reserved — [FUTURE-MULTIPLAYER.md](./FUTURE-MULTIPLAYER.md) |
| **3502** | Admin UI (future) | Reserved |
| **3503–3505** | Spare (tooling, preview, websocket helper, etc.) | Reserved |

**Source of truth:** [`packages/game-config/dev-ports.json`](../../packages/game-config/dev-ports.json) (`DEV_PORTS` re-export in `@peak/game-config`). Vite imports the JSON subpath so Node never loads the TS package entry from `vite.config.ts`.

Run the game: `pnpm --filter @peak/game dev` → [http://localhost:3500](http://localhost:3500).

Hero melee **arena** (isolated pad, same Vite port): [http://localhost:3500/arena.html](http://localhost:3500/arena.html) — optional `?layout=heroMelee`; config in `apps/game/src/arenas/config.ts`. Dev: `pnpm --filter @peak/game dev:arena`.