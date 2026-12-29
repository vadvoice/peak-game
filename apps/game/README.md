# @peak/game

Runnable browser app for **Volya** (hub→fort strip / V0). Workspace package under `apps/game/`.

## Run

From repo root:

```bash
pnpm install
pnpm --filter @peak/game dev
```

Or `pnpm dev` (Turborepo runs all persistent `dev` tasks).

Then open the Vite URL (default `http://localhost:3500`). Click the canvas to lock the mouse. Port map: `docs/architecture/ports.md`.

**Controls:** WASD move · Shift sprint · double-tap Shift dash · Space jump · mouse orbit · wheel zoom · F / LMB saber · 1 Follow · 2 Hold · 3 Charge · hold Tab skill wheel (horn, Spirit of Revenge, beacon) · E hire (near village NPC)

## Stack

- three.js **0.187.0**
- `@dimforge/rapier3d-compat` **0.21.0**
- Vite **6.4.6** + TypeScript **5.9.3** (pins via root pnpm catalog)

Spec: `docs/stages.md` §4.5–4.6

## Config

Gameplay tunables (speeds, camera, physics, combat, juice, HP, party, spawn) live in **`@peak/game-config`** — edit [`packages/game-config/src/config.ts`](../../packages/game-config/src/config.ts), not under this app.

## Layout

- `public/fonts/` — **Arsenal SC** (primary UI) + **Monomakh** (accents), OFL
- `public/models/{characters,animations,environment,nature}/` — shipped KayKit / Kenney glTFs
- `src/{input,camera,player,physics,world,rendering,ui,feel}/` — Stage 1 + juice
- `src/{units,ai,audio}/` — Stage 2 / 2b
- `src/assets/` — loaders for runtime-copied glTFs from `refs/assets/`
