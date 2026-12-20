# Hostile duty rules

Fort-yard peace loop for Stage 2c gate guards. Binding for agents — do not contradict without an explicit migration.

**Stack:** KayKit Rig_Medium · Rapier KCC · [`CONFIG.enemy.duty`](../packages/game-config/src/config.ts) · [`hostileDuty.ts`](../apps/game/src/ai/hostileDuty.ts).  
**Combat contract:** unchanged S2c telegraph / tokens / leash — [game-design-and-tech.md](./game-design-and-tech.md) §4.7.

## Status legend

| Tag | Meaning |
| --- | --- |
| **LAW** | Ship as this. |
| **TARGET** | Deferred. |

---

## 1. Role

- **LAW:** Hostiles on duty are **people at the fort** before aggro — not idle statues at spawn XZ.
- **LAW:** Peace brain phases: **`duty`** (travel/act cycle) and **`alert`** (face threat, optional shield brace). Combat phases (`chase` → windup → strike…) unchanged for acceptance.
- **LAW:** **Duty only when no party member is inside `aggroRadius`.** Entering aggro interrupts duty; clearing leash or disengage resumes **home post** travel (not spawn freeze).
- **LAW:** Per-spawn **loadout** drives silhouette (shield variant, 2H axe vs 2H sword, hooded dual-wield). Archetype still owns combat knobs.

## 2. Placement

- **LAW:** Fort geometry is a closed rectangular palisade yard authored in [`CONFIG.fort`](../packages/game-config/src/config.ts) and composed by [`createFortYard`](../apps/game/src/villages/fortYard.ts). Anchor: `landform.aps.fortYard` `(0, −26)`; **entry** `entryGate` `(0, −24)` on the road; **backdoor** `(0, −36.5)` (2.4 m gap on the north wall); sides `x=±13.25`; depth **10.5 m**; inner stamp **18 m**. Palisade joints stay within `CONFIG.fort.spacing` (no stacked segments).
- **LAW:** Perimeter **`patrol_*`** POIs ring the yard inset: `patrol_sw` → `patrol_nw` → `patrol_backdoor` → `patrol_ne` → `patrol_se` (`CONFIG.enemy.duty.patrolRoute`). The spikes shield (`followPatrolRoute`) walks that ring; other patrol legs may still pick a random `patrol` POI. Six hostiles; no extra spawns.
- **LAW:** `CONFIG.encounter.hostiles[]` — home XZ + optional `loadout`, `duty`, `schedule`, `homePostId`, `followPatrolRoute`. Spawn XZ must match the `homePostId` post.
- **LAW:** `CONFIG.enemy.duty.posts[]` — fort POI ids (`gate_throat_l`, `yard_front`, `patrol_sw`, `patrol_backdoor`, …). Y from heightfield at runtime; keep XZ on the walkable inset inside the palisade, outside solid throat spam and cabin colliders.
- **LAW:** Exclusive posts use the shared slot book (one guard per id), mirroring hub `activities`.

## 3. Locomotion & collision

- **LAW:** Dynamic capsule; chase and duty travel use **`steerVelocityAroundObstacles`** (whisker subset from `CONFIG.enemy`).
- **LAW:** Duty travel/act speeds: `duty.postSpeed` (post / lookout / drill legs) and `duty.patrolSpeed` (patrol / pace / skirmish).
- **LAW:** Locomotion **sequence lock** on patrol legs — mixer driven by honest horizontal speed ([animation-principles.md](./art/animation-principles.md)).
- **LAW:** Long **post** / **lookout** acts may use `Idle_B`; **drill** may briefly `setBrace` for shield guards.

## 4. Behaviour cycle

```mermaid
stateDiagram-v2
  [*] --> Duty
  Duty --> Alert: party_in_aggro_or_neighbour_wake
  Alert --> Chase: alert_linger_elapsed
  Chase --> Duty: leash_or_no_targets
  Alert --> Duty: target_left_aggro
```

| Phase | Motion | Clip |
| --- | --- | --- |
| Duty travel | Seek POI at patrol/post speed | walk / run via speed |
| Duty act | Stand or face `faceYaw` | idle / `Idle_B` on long post |
| Alert | Stand, face nearest threat | idle; shield **brace** optional |
| Chase+ | Unchanged S2c | archetype verbs |

- **LAW:** Neighbour hit/aggro inside `alertRadius` sets **`alert`** (not instant sprint).
- **LAW:** `alertLingerSec` must elapse before **`chase`** — face/brace read only.
- **LAW:** Stuck travel abort mirrors hub activity cycle (~1.6 s no progress → skip POI).

## 5. Loadouts

| Archetype | Loadout ids | Visual LAW |
| --- | --- | --- |
| `shieldGuard` | `guard_round`, `guard_square`, `guard_spikes`, `guard_badge` | Knight + shield mesh + 1H (bronze on badge) |
| `twoHandBrute` | `brute_axe`, `brute_sword2h` | Knight + `Axe_Bronze` or `sword_2handed` |
| `lightRaider` | `raider_rogue`, `raider_hooded` | Rogue / Rogue_Hooded + dual 1H |

Validate: loadout must match spawn archetype (`validate.ts`).

## 6. Out of scope (v1)

- **TARGET:** NavMesh / Yuka paths.
- **TARGET:** Hostile archer/mage roles.
- **TARGET:** Hub POI reuse.