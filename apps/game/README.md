# @peak/game

Runnable browser app (Peak Stage 1). Workspace package under `apps/game/`.

## Run

From repo root:

```bash
pnpm install
pnpm --filter @peak/game dev
```

Or `pnpm dev` (Turborepo runs all persistent `dev` tasks).

Then open the Vite URL (default `http://localhost:3500`). Click the canvas to lock the mouse. Port map: `docs/architecture/PORTS.md`.

**Controls:** WASD move · Shift sprint · Space jump · mouse orbit · wheel zoom · F / LMB shove

## Stack

- three.js **0.187.0**
- `@dimforge/rapier3d-compat` **0.21.0**
- Vite **6.4.6** + TypeScript **5.9.3** (pins via root pnpm catalog)

Spec: `docs/architecture/STAGE-1-READY.md` · `docs/game-design-and-tech.md` §4

## Config

Gameplay tunables (speeds, camera, physics, HP, party, spawn) live in **`@peak/game-config`** — edit [`packages/game-config/src/config.ts`](../../packages/game-config/src/config.ts), not under this app.

## Layout

- `public/fonts/` — **Arsenal SC** (primary UI) + **Monomakh** (accents), OFL
- `src/{input,camera,player,physics,world,rendering,ui}/` — Stage 1
- `src/{units,ai,villages,audio}/` — Stage 2+
- `src/assets/` — only runtime-copied glTFs from `refs/assets/`
