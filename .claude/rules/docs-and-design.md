---
paths:
  - "docs/**"
---

# Docs and Design Rules

- Record every major technical or architectural choice in `docs/decisions/ADR-NNN-*.md` with exact library/engine versions so Context7 MCP queries stay version-accurate.
- Keep `docs/GDD.md` concise (one-page index) and do not create `docs/features/<slug>/` folders until a mechanic is actually being prototyped or built.
- Keep inspiration material strictly inside `docs/references/ui/` and `docs/references/audio/`; never import from `docs/` into `apps/game/`.
- Track source, license, dimensions, and AI-generation disclosure for every shippable visual or audio asset in `docs/art/asset-manifest.json`.
