# Volya

Browser Kozak adventure: muster a brotherhood, seek the reason, deliver justice — Hetman-in-the-fray, party of 10, stylized autumn world.

## Map

| Path | Purpose |
| --- | --- |
| `apps/game/` | Runnable browser game (`@peak/game`) |
| `packages/game-config/` | Shared tunables (`@peak/game-config`) — edit speeds/camera/HP/party here |
| `packages/contracts/` | Zod schemas for API/client/admin (`@peak/contracts`) |
| `packages/typescript-config/` | Shared TS configs |
| `docs/` | Documentation — start at [`docs/README.md`](docs/README.md) (GDD index, design, stages, systems, art, ADRs) |
| `docs/architecture/stage-1-ready.md` | Stage 1 checklist / playtest notes |
| `docs/architecture/ports.md` | Local dev ports **3500–3505** (game on **3500**) |
| `refs/assets/` | CC0 kits by role (payloads gitignored; see `refs/assets/README.md`) |
| `refs/inspiration/` | Art refs; play captures stay local (gitignored) |
| `AGENTS.md` | Agent instructions |

## Stack (locked)

Vite + TypeScript + **three.js r187** + **Rapier3D** — `docs/decisions/ADR-001-tech-stack.md`  
Toolchain: **pnpm** workspaces + **Turborepo** — `docs/decisions/ADR-000-layout.md`

## Run

```bash
pnpm install
pnpm --filter @peak/game dev
```

## Next

Playtest Stage 1 against `docs/stages.md` §4.2.
