---
paths:
  - "packages/**"
  - "apps/**"
---

# Shared packages vs apps

- `packages/*` holds reusable, preferably engine-agnostic code: shared **types**, **constants**, **config**, and **validation**.
- `apps/*` holds runnable composition and engine/runtime glue (three.js, Rapier, DOM, Vite, HTTP servers).
- Extract into a package when: (a) two or more apps/packages need it, **or** (b) it is a design contract the future API must share (game rules, party caps, HP, physics tunables).
- **All gameplay tunables** live in `@peak/game-config` only (`packages/game-config/src/config.ts`). Do not scatter speeds, camera clamps, HP, party size, or spawn defaults as magic numbers in app modules.
- Do not put three.js/Rapier object types or scene builders in packages until a second consumer exists.
- Tooling-only packages (e.g. `@peak/typescript-config`) stay separate from domain packages.