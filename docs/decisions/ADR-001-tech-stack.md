# ADR-001: Browser Tech Stack

- **Status:** Accepted (pending scaffold)
- **Date:** 2026-12-12

## Decision

| Layer | Choice | Version pin |
| --- | --- | --- |
| Language / bundler | TypeScript + Vite | Pin at scaffold (`npm create`) |
| Renderer | **three.js** | **r187** (awesome-gamedev-agent-skills baseline) |
| Physics | **@dimforge/rapier3d-compat** | Pin latest compatible at scaffold; re-check Context7 |
| Squad AI (Stage 2+) | **Yuka** | Pin at Stage 2 |
| UI fonts | **Arsenal SC** primary + **Monomakh** accents (`refs/fonts/`, OFL) | Bundle under `game/public/fonts/` |
| Hosting / backend | Deferred | Candidate: Cloudflare + Alchemy after fun loop |

## Consequences

- Phaser/Pixi skills pruned; keep `router` + `threejs-*` + shared discipline/workflow skills.
- Always pass pinned versions into Context7 queries.
- Open-world foliage/lighting must stay browser-safe: instancing, fog, one main light, chunk streaming — not desktop-AAA density.