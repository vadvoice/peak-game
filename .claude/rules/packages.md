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
- **Wire / API / admin payloads:** Zod schemas in `@peak/contracts` only. Define `*Schema` first, `type` via `z.infer`. Validate at app boundaries (`parse` / `safeParse`), not inside the 60fps loop.
- **Exception:** Colyseus binary schemas (room state, per-tick input) live in `apps/api`; the client receives them at join. Join options stay Zod in `@peak/contracts`, with the client-side state type beside them.
- **Static tunables** stay in `@peak/game-config` (boot-time `assertGameConfig`); do not duplicate those numbers in Zod unless serializing config over the wire.
- Do not put three.js/Rapier object types or scene builders in packages until a second consumer exists.
- Tooling-only packages (e.g. `@peak/typescript-config`) stay separate from domain packages.