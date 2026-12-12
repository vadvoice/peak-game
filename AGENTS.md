# Peak Game — Project Instructions

## Current Phase

- **Architecture prep complete:** docs locked, vendor kits by role under `refs/assets/` (gitignored payloads), `game/src/*` module stubs ready.
- **Next:** Scaffold Vite + three.js r187 + Rapier in `game/` per `docs/architecture/STAGE-1-READY.md` and `docs/game-design-and-tech.md` §4.

## Repository Layout

- `game/` — Exclusive runnable browser app. Never put `package.json` at repo root.
- `docs/vision.md` — North star.
- `docs/GDD.md` — One-page GDD (expand with `game-docs` when core loop exists).
- `docs/game-design-and-tech.md` — Full design + tech + Stage 1 acceptance.
- `docs/decisions/` — ADRs (`ADR-000` layout, `ADR-001` stack, `ADR-002` internal play-feel reference).
- `docs/art/` — Art brief, sourcing, `asset-manifest.json`.
- `docs/architecture/` — Implementation readiness checklists.
- `refs/assets/` — Third-party kits by role (`characters/`, `animations/`, `environment/`, `nature/`, `props/`); payloads gitignored — restore via `refs/assets/README.md`; copy into `game/` selectively.
- `refs/inspiration/` — Mood art + local play captures (not runtime; see ADR-002).

## Core Rules

1. **Context7:** Read pinned versions from `docs/decisions/ADR-001-tech-stack.md` before querying library docs.
2. **Asset provenance:** Every shipped visual/audio/font in `game/` needs a `docs/art/asset-manifest.json` row.
3. **Minimal scope:** Stage 1 = Hetman move/jump + follow camera + foggy greybox + knockback + HP UI (**Arsenal SC** primary, **Monomakh** accents). No squad AI yet.
4. **Skills:** Use `awesome-gamedev-agent-skills` via router; prefer `threejs-*` + `prototype-fast`.
5. **Party / camera:** Max 10 including Hetman; camera-relative WASD; high follow cam per `docs/game-design-and-tech.md` §1.5 and ADR-002.
