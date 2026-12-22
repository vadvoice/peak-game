---
paths:
  - "docs/**"
  - "AGENTS.md"
---

# Docs and Design Rules

- Layout and where each fact lives: `docs/README.md`. Terms: `docs/GLOSSARY.md`.
- Rules and status never share a doc. Rules go in the system doc; "playtest pending" and dated results go in `docs/log/phase-log.md`; the status row in `AGENTS.md` changes when a system's state changes.
- Never copy a tunable number into a doc. Name the config key (`CONFIG.*`, `COMBAT_TUNING.*`).
- Keep § section numbers stable; code comments cite them.
- Record every major technical or architectural choice in `docs/decisions/ADR-NNN-*.md` with exact library/engine versions so Context7 MCP queries stay version-accurate.
- Keep `docs/GDD.md` a one-page index. Do not create feature folders until a mechanic is actually being prototyped or built.
- Keep inspiration material strictly inside `docs/references/`; never import from `docs/` into `apps/game/`.
- Track source, license, dimensions, and AI-generation disclosure for every shippable visual or audio asset in `docs/art/asset-manifest.json`.
