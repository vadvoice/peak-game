# ADR-000: Repository Layout

- **Status:** Accepted
- **Date:** 2026-12-11

## Decision

1. **Runnable browser game lives exclusively under `game/`.** Root never holds `package.json`, bundler configs, or runtime source.
2. **Design, decisions, and provenance live under `docs/`.** Nothing in `docs/` is imported by the game runtime.
3. **`refs/` holds non-runtime material:** `refs/assets/` (vendor kits by role: `characters/`, `animations/`, `environment/`, `nature/`, `props/`), `refs/inspiration/` (art/play), `refs/fonts/` (sources). Copy into `game/` deliberately; never bind the bundler to whole kit trees.
4. **Kit payloads under `refs/assets/<role>/` are gitignored** (README + `.gitkeep` tracked). Restore from URLs in `refs/assets/README.md` when needed.
5. **Third-party play captures under `refs/inspiration/play/` are gitignored** (copyright). Keep local for design study only.
6. **Agent skills live in `.agents/skills/`**, never inside `game/`.
7. **Shared agent instructions** live in `AGENTS.md`, imported by `CLAUDE.md`, with path-scoped rules in `.claude/rules/`.

## Consequences

- Clear separation: shippable code (`game/`) vs design truth (`docs/`) vs vendor/inspiration (`refs/`).
- Slim git history: large CC0 kits and third-party play captures stay local-only.
- Router detects the engine from `game/` once Vite/three.js is scaffolded.
