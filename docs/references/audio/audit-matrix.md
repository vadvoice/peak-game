# Audio audit matrix (2026-12-20)

Maps shipped files + `sfx.ts` play functions to [audio-world-strategy.md](../../art/audio-world-strategy.md) roles. **Replace** = redo in audio identity pass.

| File / pool | Role id | Verdict |
| --- | --- | --- |
| `whoosh_a/b/c` | `sfx.melee.whoosh` | Replace → Kenney RPG swings |
| `impact_a/b/c` | `sfx.melee.impact` | Replace → Kenney Impact + RPG |
| `hurt` | `sfx.melee.hurt` | Replace → Kenney VO + impacts (`hurt_b` removed: byte-identical to `hit_blade_flesh_02`) |
| `windup` | `sfx.melee.windup` | Replace (drop anime) → Kenney (`windup_b` removed: byte-identical to `whoosh_b`) |
| `death` | death reaction | Replace (drop goblin) → Kenney fall/VO |
| `victory` | `mus.victory` stinger | Replace → Kenney jingle or CC0 horn |
| `sfx_horn_braam_01/02` | `sfx.horn` | Generated braam (Stable Audio 3), replaces the Kenney bells; host listen pending |
| `sfx_foot_dirt_walk_*` | (removed) | Deleted 2026-12-29: landing steps use `sfx_foot_carpet_*` |
| `sfx_prop_break_*` | `sfx.prop.break` | Replace → Kenney wood impacts |
| `sfx_bow_*`, arrow, staff, cast, bolt | ranged combat | Replace sci-fi/anime sources |
| (none) | `sfx.order.bark_stub` | **Add** `order_follow/hold/charge_*` |
| `amb_forest_steppe_a` | `amb.forest_steppe` | Re-audit CC0 |
| `amb_fort_approach_a` | `amb.fort_approach` | Replace cowboy wind |
| (none) | `amb.hub_village`, `amb.camp` | Add |
| `mus_hub_a`, `mus_skirmish_a` | `mus.hub`, `mus.skirmish` | Replace with gated CC0 |