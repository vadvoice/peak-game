# ADR-002: Play-Feel Reference (Internal)

- **Status:** Accepted
- **Date:** 2026-12-12

## Context

Peak targets **commander-in-the-fray** arcade squad tactics: third-person Hetman combat plus short barked orders, tight follow formation, and a high behind-the-player camera. During pre-production we studied a specific third-party game — **Shieldwall** — via a **local-only** gameplay capture under `refs/inspiration/play/` (gitignored per [ADR-000](./ADR-000-layout.md)).

We are **not** affiliated with that title’s rights holder. Shipped marketing, store copy, and public repo docs must **not** name it or imply endorsement.

## Decision

1. **Neutral language in public-facing docs** (README, vision, art brief, architecture checklists, `refs/` READMEs): describe mechanics and camera without trademarked game names.
2. **This ADR is the canonical internal note** for implementers and agents: camera framing, party density, HUD/toast cadence, and order bark rhythm intentionally follow patterns observed in **Shieldwall** during local study.
3. **No third-party play capture in git or published builds.** Suggested local filename: `refs/inspiration/play/play-ref-final-battle.mp4` (rename older local files if needed).
4. **Design specification** for what we derived from study lives in `docs/game-design-and-tech.md` §1.5 (camera, group movement, HUD, audio/orders) — implement from those rules, not from cloning UI/assets.

## Consequences

- Agents implementing camera, squad follow, or Stage 1 acceptance read **this ADR** + **§1.5** when tuning feel.
- Action-level hit/cast/reward choreography (trails, hitstop, reward pops) is specified in **§1.6**; interact loot chest opens in **§1.8**; squad-scale patterns stay in §1.5.
- Code comments and module names stay generic (e.g. `followCamera.ts`, not vendor names).
- If store/legal review requires further scrubbing, update only this ADR’s internal naming and §1.5 — keep public docs neutral.