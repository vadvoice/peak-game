# Placeable objects: one definition per object

## Symptom

The same object breaks in one world and not in another. The lab's lumbermill and wheelbarrow break. The strip's hub lumbermill (the sawmill) is solid. The generated-mission wheelbarrow breaks, but with the wrong collider.

## Root cause

An object's model, size, solidity and breakability are declared in several unrelated tables. Each world pipeline keeps its own copy, so a kind can be complete in one world and missing or wrong in another.

| Where | What it declares for a kind | Example |
| --- | --- | --- |
| Lab layout (`@peak/scenarios` `lab.ts`) | Kind to layout key (`mills`, `wells`, `barrels`) | `mills: [{ x: 12, z: 14 }]` |
| Lab shatter specs (`placePilotProps.ts` `SHATTER_PROP_SPECS`) | Model, chunk json, collider, `onBreak` | `wheelbarrow` to `prop-destruction-wheelbarrow` |
| Destruction catalog (`@peak/sim` `catalog.ts`) | Kind to collider id and structure graph | `SHATTER_COLLIDER`, `STRUCTURE_GRAPH` |
| Strip hub (`villages/hireHub.ts`) | Kind to model and asset id, plus a wood-only whitelist | `landmarks` always `mountSolid`; `HUB_WOOD_COLLIDER` |
| Strip fort (`villages/fortYard.ts`) | Kind to model and asset id, solid always | `BUILDING_URL` |
| Generated features (`mission/build/breakPieces.ts`, `features.ts`) | Piece to collider, separate solid prefix rule, separate height table | `wheelbarrow: 'prop-crate'` |
| Generator object map (`mission/build/toLabScene.ts` `OBJECT_TARGET`) | Object kind to lab layout key (typed as a full `Record`) | the closest thing to a registry, but only for lab placement |

Three breakage mechanisms also exist, and each world picks a different one for the same object:

1. **Shatter** (`placeShatterProp`): one body, chunk json, debris. Used by barrels, crates, wheelbarrow and the lab's shatter props.
2. **Collapse** (`createCollapseWall`): support graph, piece by piece. Used by walls, towers, houses, wells, markets, the lumbermill.
3. **Single destructible** (`createDestructibleProp`): one box collider with hp. Used by the strip's wood hub props and generated-mission landmark pieces.

### The two named objects

- **Sawmill (lumbermill).** The lab places it with `placeStructure('lumbermill')` (collapse, `lumbermill.support.json`). The strip's hub places it as a landmark through `mountSolid`, with no breakable path at all. Same asset family, different world, different rule.
- **Wheelbarrow.** The lab uses shatter (`prop-destruction-wheelbarrow`). The generated-mission path maps it to `prop-crate` through `BREAK_COLLIDER` and breaks it as a single destructible, so it has crate hp and crate debris. The odesa strip (`strip.html?mission=odesa`) has no wheelbarrow at all: it is not in `CONFIG.hub` or `CONFIG.fort`, and `world/` never places one. It only appears in generated missions and the lab.

Verified by reading: `grep` across `apps/game/src`, `packages/scenarios`, `packages/sim`, `packages/game-config`.

## Design

### 1. A component per object kind

One record per kind, in a shared package, typed as a full `Record<ObjectKind, ObjectDef>` so a new kind without a row is a compile error (the same guarantee `OBJECT_TARGET` already gives):

```ts
type ObjectDef = {
  kind: ObjectKind;
  model: { url: string; assetId: string };      // visual, and the scale-table asset id for size
  solid: 'none' | 'mount';                      // walk through, or a collider
  breaks?:
    | { mode: 'shatter'; intactUrl: string; chunks: string; collider: string }
    | { mode: 'collapse'; graph: string }        // support graph name
    | { mode: 'single'; collider: string };
  seat?: 'chair' | 'stool';                     // optional sit-on behaviour
};
```

Properties (hp, debris, footprint) stay in the scale table and `CONFIG`, referenced by collider id. This doc does not copy any tunable number (see docs rule 10).

Location: the def table goes in `packages/game-config` or a new `packages/objects`. The rule: shared data in packages, three.js glue in `apps/game`.

### 2. An assembly is a list of placed components

A jigsaw piece is an assembly: a named list of `{ kind, dx, dz, rot }` relative to an anchor. This already exists in pieces: `packages/scenarios/src/mission/features/landmarks.ts` has `Member` records for the landmark kinds. Generalise that record so a hub, a fort yard, a quarry and a mill are all assemblies. A map is a list of placed assemblies. Placing a jigsaw piece means placing its members through the one dispatcher below.

### 3. One dispatcher in `apps/game`

`placeObject(def, pose, ctx)` reads `def.breaks.mode` and calls the existing mechanism (`placeShatterProp`, `createCollapseWall`, `createDestructibleProp`). Every world calls it: the lab, the strip hub and fort, and the generated missions. The three existing mechanisms stay; only the choice moves into one place.

### 4. Checks

- Type level: `Record<ObjectKind, ObjectDef>` must be complete.
- Script (`check-object-defs`): every `breaks.collider` exists in the scale table with `destructible: true` and `hp > 0`; every `graph` file exists under `public/data/destruction/`; every assembly member's kind is in the table.
- Existing: `check-support-graph`, `check-mission-breakables` (its `BREAK_COLLIDER` check moves to the def table).

## Migration (smallest steps that each ship alone)

1. **Table only, no behaviour change.** Add `ObjectDef` rows that mirror today's lab and mission choices. Add `check-object-defs`.
2. **Fix the wheelbarrow in generated missions.** Change its def from `prop-crate` single to the lab's shatter. This is the one behaviour change in this step, and it is a bug fix.
3. **Strip lumbermill and markets.** Route the hub's `landmarks` through `placeObject`, so the lumbermill and market are collapse structures there too. This is the sawmill fix the user reported.
4. **Generated features and strip hub props.** Replace `BREAK_COLLIDER`, `HUB_WOOD_COLLIDER` and `PROP_URL` lookups with the def table.
5. **Jigsaw.** Hub and fort become assemblies. A map is a list of placed assemblies, so a new layout is data, not code.

## Risks and open questions

- **Scale.** A lab collapse house uses the kit's native scale. The strip's old houses were fitted to a target height. Step 3 changes the strip's look, and needs a screenshot check. Not done.
- **Co-op.** Breakable ids (`house:0`, `wall:0/g_door`) are shared with the server. Changing ids in step 4 needs the same change on `apps/api`.
- **Cost.** Collapse structures carry many pieces and bodies. Step 3 adds them to the strip's frame loop. Measure before and after with `measure-units`.
- **Furniture.** `house.furniture.json` items are lab-only today. An assembly can carry them later.

## Related

- [destruction pilot](../destruction/pilot.md): the lab's three mechanisms.
- [procedural missions](procedural-missions.md): the generator's `OBJECT_TARGET` map.
- [phase log](../log/phase-log.md): dated status of this investigation and the strip-house change it builds on.
