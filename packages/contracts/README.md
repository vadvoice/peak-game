# @peak/contracts

Zod schemas and inferred types for anything that crosses app boundaries (HTTP, WebSockets, admin forms).

- **Schema first:** `export const FooSchema = z.object(...)` then `export type Foo = z.infer<typeof FooSchema>`.
- **Apps validate at edges:** API `parse` on request bodies; game client `safeParse` on fetch/WebSocket JSON; admin reuses the same schemas with form resolvers.
- **Not here:** gameplay tunables (`@peak/game-config`), three.js/Rapier types, level greybox data.

Add new domain modules as files under `src/` (e.g. `auth.ts`, `match.ts`) and re-export from `index.ts`.