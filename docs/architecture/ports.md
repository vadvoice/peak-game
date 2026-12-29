# Local dev ports (3500–3505)

Reserved for **peak-game** workspace processes on `localhost`. Keep other lab apps off this block to avoid clashes.

| Port | Assignee | Status |
| --- | --- | --- |
| **3500** | `@peak/game` (Vite dev server) | In use |
| **3501** | `@peak/api` (Colyseus co-op server) | In use — [future-multiplayer.md](./future-multiplayer.md) |
| **3502** | Admin UI (future) | Reserved |
| **3503–3505** | Spare (tooling, preview, websocket helper, etc.) | Reserved |

**Source of truth:** [`packages/game-config/dev-ports.json`](../../packages/game-config/dev-ports.json) (`DEV_PORTS` re-export in `@peak/game-config`). Vite imports the JSON subpath so Node never loads the TS package entry from `vite.config.ts`.

Run the co-op server: `pnpm --filter @peak/api dev` (`pnpm dev` starts both).

Run the game: `pnpm --filter @peak/game dev` → [http://localhost:3500](http://localhost:3500).

**Lab** (the one test pad: combat, hostiles, dummies, cannon, destruction, the house): [http://localhost:3500/lab.html](http://localhost:3500/lab.html) — `?scene=stress` for the stress scene, `?coop=new` for co-op; config in `apps/game/src/lab/config.ts`. Dev: `pnpm --filter @peak/game dev:lab`. Smoke: `pnpm check-lab`. Dev: `pnpm --filter @peak/game dev:lab`.

Hero body override on any entry: `?body=kozak` → `/models/lab/Kozak.glb` (`apps/game/src/player/resolveBodyGlb.ts`).