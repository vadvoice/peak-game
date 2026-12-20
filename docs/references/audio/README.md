# Audio references

Production assets: `docs/art/asset-manifest.json`. Strategy & vibe gate: [audio-world-strategy.md](../../art/audio-world-strategy.md).

## Scripts

| Script | Purpose |
| --- | --- |
| `apps/game/scripts/bake-audio-from-refs.sh` | Hero combat + loco + order VO from Kenney refs (do **not** re-run casually — overwrites `whoosh_*`, `impact_*`, bow/magic pools). |
| `apps/game/scripts/bake-world-npc-audio.sh` | Additional Kenney CC0 hire / POI stubs under `sfx/npc/`. |
| `apps/game/scripts/fetch-freesound-beds.py` | Phase A Freesound CC0 ambience + music beds. |
| `apps/game/scripts/fetch-freesound-world-sfx.py` | Hostile melee, fauna, NPC murmur, `amb.dnipro`, `amb.forest_steppe_b` (needs `FREESOUND_API_KEY`). |

Normalize: one-shots `silenceremove` + `loudnorm=I=-24`; loops `dynaudnorm` @ 160k. Keys: host env only — never commit or log values.

## Sourcing checklist (§6 gate)

Before a file ships under `apps/game/public/audio/`:

1. **Vibe** — warm autumn / steppe / wood village; reject sci-fi, chiptune beds, horror jumps, modern city, generic Western castle spam ([§2](../../art/audio-world-strategy.md)).
2. **Licence** — Freesound `filter=license:"Creative Commons 0"` first; Kenney CC0 for short foley / VO stubs only when it passes vibe.
3. **Role** — matrix role id in manifest `notes` (see tables below).
4. **Technical** — trimmed silence; ~−24 LUFS one-shots; 2–3 variants for repeating verbs.
5. **Manifest** — one row per file in `docs/art/asset-manifest.json`.

## Runtime path → matrix role

Paths are URL roots from `apps/game/public/audio/` (e.g. `/audio/sfx/hostile/whoosh_light_01.mp3` — see `hostileSfx.ts`).

### Hostile melee (`sfx/hostile/`)

| File stem | Matrix role |
| --- | --- |
| `whoosh_light_01`–`02` (runtime pool; `03` spare) | `sfx.hostile.whoosh_light` |
| `whoosh_heavy_01`–`02` | `sfx.hostile.whoosh_heavy` |
| `impact_shield_01`–`02` | `sfx.hostile.impact_shield` |
| `impact_armor_01`–`02` | `sfx.hostile.impact_armor` |
| `block_01`–`02` | `sfx.hostile.block` |
| `windup_telegraph_01`–`02` | `sfx.hostile.windup_telegraph` |
| `windup_heavy_01`–`02` | `sfx.hostile.windup_telegraph` (brute telegraph) |
| `hurt_grunt_01`–`02` | `sfx.hostile.hurt_grunt` |
| `death_fall_01`–`02` | `sfx.hostile.death_fall` |
| `alert_stub_01` | `sfx.hostile.alert_stub` |

**Patrol / duty footsteps:** `sfx.hostile.patrol_foot` — reuse existing hero dirt pool (no duplicate bake):

- `/audio/sfx/sfx_foot_dirt_walk_01.mp3`
- `/audio/sfx/sfx_foot_dirt_walk_02.mp3`
- `/audio/sfx/sfx_foot_dirt_walk_03.mp3`

Hero combat pools stay at `sfx/` root (`whoosh_*`, `windup_*`, `impact_*`, `hurt*`, bow/magic) — hostile pool is separate under `sfx/hostile/`.

### NPC (`sfx/npc/` + legacy root)

| Path | Matrix role |
| --- | --- |
| `sfx/npc/vo_hire_03`–`05` | `sfx.npc.vo_hire` (expand pool; low gain) |
| `sfx/vo_hire_01`, `sfx/vo_hire_02` | `sfx.npc.vo_hire` (legacy root paths) |
| `sfx/poi_blacksmith_01`, `sfx/npc/poi_blacksmith_02` | `sfx.npc.poi_blacksmith` |
| `sfx/poi_horse_01`, `sfx/npc/poi_horse_02` | `sfx.npc.poi_horse` |
| `sfx/npc/poi_wagon_01` | `sfx.npc.poi_wagon` |
| `sfx/npc/poi_bench_01` | `sfx.npc.poi_bench` |
| `sfx/poi_village_murmur_01`, `sfx/npc/poi_village_murmur_02`–`03` (runtime pools all three) | `sfx.npc.village_murmur` |

### Fauna (`sfx/fauna/`)

Runtime maps alert/return only (`faunaSfx.ts`) — no combat/death on animals.

| File stem | Matrix role | Sourced as (Freesound) |
| --- | --- | --- |
| `forest_alert_01`–`02` | `sfx.fauna.forest_alert` | deer call, bird startle |
| `forest_return_01`–`02` | `sfx.fauna.forest_return` | wings settle, distant wolf |
| `hub_alert_01`–`02` | `sfx.fauna.hub_alert` | cow moo, horse snort |
| `hub_return_01`–`02` | `sfx.fauna.hub_return` | livestock variants |

### Ambience beds (`ambience/`)

| File | Matrix role |
| --- | --- |
| `amb_dnipro_a` | `amb.dnipro` |
| `amb_forest_steppe_b` | `amb.forest_steppe` (variant B; `amb_forest_steppe_a` = variant A) |
| `amb_forest_steppe_a`, `amb_hub_village_a`, `amb_fort_approach_a`, `amb_camp_a` | existing Phase A roles |

## Host playtest (env / NPC)

- Hub walk: `amb_hub_village` overlay + sparse `poi_village_murmur_*`.
- River band: crossfade toward `amb_dnipro_a` when in corridor (runtime).
- Camp start: `amb_camp` + crackle at fire; allies sit ring silent combat SFX.
- Hire chip: rare `vo_hire_*` when villager in range; blacksmith / horse / wagon / bench POI on activity enter.
- Hostile duty: `alert_stub_01` on alert transition; patrol feet reuse dirt walk pool.
- Fort skirmish: hostiles use `sfx/hostile/*` only — not hero `whoosh_*` / `impact_*`.
- Fauna: alert/return one-shots debounced (max 2 voices); forest vs hub band.
- Orders: per-command VO on voice bus; music ducks.
- Combat sanity: hero swing whoosh, impact, dash, prop break — **root** Freesound pools unchanged.
- Loop seams: crossfade ~1.2s base, ~2s overlay — listen hub↔strip, camp↔village, river overlay.

Optional loudness: record gameplay → `ffmpeg -i capture.wav -af ebur128=peak=true -f null -` target ~−24 LUFS integrated.