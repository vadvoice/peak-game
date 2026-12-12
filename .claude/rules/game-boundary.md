---
paths:
  - "apps/game/**"
---

# Game Runtime Boundary Rules

- `apps/game/` contains only the runnable browser application (`package.json`, bundler config, source, and runtime assets).
- Never import files from `docs/` or `docs/references/` into `apps/game/`.
- Keep third-party libraries and addons isolated; wrap external APIs in local adapter modules rather than patching vendor code.
- Keep the 60fps update/render loop direct and allocation-light; reserve heavy async/effect orchestration for outside the frame loop (loading, saves, APIs).
