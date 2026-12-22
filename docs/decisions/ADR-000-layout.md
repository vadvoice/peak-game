# ADR-000: Repository Layout

- **Status:** Accepted (amended 2026-12-12)
- **Date:** 2026-12-11

## Decision

1. **pnpm + Turborepo monorepo.** Root holds workspace orchestration only: `package.json`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `turbo.json`. No runtime game source at root.
2. **Runnable browser game lives under `apps/game/`** (workspace package `@peak/game`). Future backend: `apps/api` (not created yet). Shared libraries: `packages/*` — `@peak/game-config` (tunables, layers), `@peak/contracts` (Zod wire formats), `@peak/typescript-config` (tooling).
3. **Design, decisions, and provenance live under `docs/`.** Nothing in `docs/` is imported by app runtimes.
4. **`refs/` holds non-runtime material:** `refs/assets/` (vendor kits by role: `characters/`, `animations/`, `environment/`, `nature/`, `props/`), `refs/inspiration/` (art/play), `refs/fonts/` (sources). Copy into `apps/game/` deliberately; never bind the bundler to whole kit trees.
5. **Kit payloads under `refs/assets/<role>/` are gitignored** (README + `.gitkeep` tracked). Restore from URLs in `refs/assets/README.md` when needed.
6. **Third-party play captures under `refs/inspiration/play/` are gitignored** (copyright). Keep local for design study only.
7. **Agent skills live in `.agents/skills/`**, never inside `apps/` or `packages/`. `.claude/skills/<name>` symlinks to `.agents/skills/<name>` (tracked) for Claude Code discovery — do not copy skill trees.
8. **Shared agent instructions** live in `AGENTS.md`, imported by `CLAUDE.md`, with path-scoped rules in `.claude/rules/`.

## Consequences

- Clear separation: shippable apps/packages vs design truth (`docs/`) vs vendor/inspiration (`refs/`).
- Slim git history: large CC0 kits and third-party play captures stay local-only.
- Router detects the engine from `apps/game/` (Vite + three.js).
- Dependency versions for the game stack are single-sourced via pnpm `catalog` (see ADR-001).
- Gameplay tunables are edited only in `@peak/game-config` (`packages/game-config/src/config.ts`); apps import, they do not fork copies.
