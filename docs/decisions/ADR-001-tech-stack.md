# ADR-001: Browser Tech Stack

- **Status:** Accepted
- **Date:** 2026-12-12

## Decision

| Layer | Choice | Version pin |
| --- | --- | --- |
| Language / bundler | TypeScript + Vite | TypeScript **5.9.3**, Vite **6.4.6** |
| Renderer | **three.js** | **0.187.0** (r187) |
| Physics | **@dimforge/rapier3d-compat** | **0.21.0** |
| Squad AI (Stage 2+) | **Yuka** | Pin at Stage 2 |
| UI fonts | **Arsenal SC** primary + **Monomakh** accents (`refs/fonts/`, OFL) | Bundle under `apps/game/public/fonts/` |
| Monorepo | **pnpm** workspaces + **Turborepo** | Pins in root `package.json` / `pnpm-workspace.yaml` catalog |
| Boundary validation | **Zod** (`@peak/contracts`) | Catalog pin; shared by future `apps/api`, client I/O, admin |
| Multiplayer server (`apps/api`) | **Colyseus** on Node | `@colyseus/core` **0.18.30**, `@colyseus/ws-transport` **0.18.5**, `@colyseus/schema` **5.0.53**, Node **>= 22** |
| Multiplayer client | `@colyseus/sdk` | **0.18.10** |
| Hosting | Deferred (local / LAN for now) | Colyseus needs a long-running Node process; decide before public playtests |

## Consequences

- Phaser/Pixi skills pruned; keep `router` + `threejs-*` + shared discipline/workflow skills.
- Always pass pinned versions into Context7 queries.
- Game stack versions are single-sourced via the root pnpm `catalog` (see `pnpm-workspace.yaml`).
- Open-world foliage/lighting must stay browser-safe: instancing, fog, one main light, chunk streaming — not desktop-AAA density.
- Physics, collision layers, KCC, and nav deferrals follow [physics-and-navigation-rules.md](../systems/physics-and-navigation-rules.md); pin Yuka only when a NavMesh consumer lands (do not add a dead dependency).
