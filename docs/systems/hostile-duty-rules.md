# Hostile duty rules

Fort-yard peace loop for Stage 2c gate guards. Binding for agents — do not contradict without an explicit migration.

**Stack:** KayKit Rig_Medium · Rapier KCC · [`CONFIG.enemy.duty`](../../packages/game-config/src/config.ts) · [`hostileDuty.ts`](../../apps/game/src/ai/hostileDuty.ts).  
**Combat contract:** S2c melee strings / tokens / leash — [docs/stages.md](../stages.md) §4.7.

## Status legend

| Tag | Meaning |
| --- | --- |
| **LAW** | Ship as this. |
| **TARGET** | Deferred. |

---

## 1. Role

- **LAW:** Hostiles on duty are **people at the fort** before aggro — not idle statues at spawn XZ.
- **LAW:** Peace brain phases: **`duty`** (travel/act cycle) and **`alert`** (face threat, optional shield brace). Combat phases (`chase` → windup → strike…) unchanged for acceptance.
- **LAW:** **Duty only when no party member's awareness ring touches the hostile's.** Contact = `enemy.awarenessRingM` + `player.awarenessRingM` (centre distance). Contact interrupts duty into `alert` (yellow tip); clearing leash or disengage resumes **home post** travel (not spawn freeze).
- **LAW:** Threat tips are indicators only, anchored above the hostile (`enemy.threatTip`): yellow `!` in `alert`, red flash in `windup`. None during `strike`, `recover`, `stagger`, or when the hostile is dead.
- **LAW:** Per-spawn **loadout** drives silhouette (shield variant, 2H axe vs 2H sword, hooded dual-wield). Archetype still owns combat knobs.

## 2. Placement

- **LAW:** Fort geometry is a closed rectangular palisade yard authored in [`CONFIG.fort`](../../packages/game-config/src/config.ts) and composed by [`createFortYard`](../../apps/game/src/villages/fortYard.ts). Anchor: `landform.aps.fortYard` `(0, −26)`; **entry** `entryGate` `(0, −24)` on the road; **backdoor** `(0, −36.5)` (2.4 m gap on the north wall); sides `x=±13.25`; depth **10.5 m**; inner stamp **18 m**. Palisade joints stay within `CONFIG.fort.spacing` (no stacked segments).
- **LAW:** Perimeter **`patrol_*`** POIs ring the yard inset: `patrol_sw` → `patrol_nw` → `patrol_backdoor` → `patrol_ne` → `patrol_se` (`CONFIG.enemy.duty.patrolRoute`). The spikes shield (`followPatrolRoute`) walks that ring; other patrol legs may still pick a random `patrol` POI. Six hostiles; no extra spawns.
- **LAW:** `CONFIG.encounter.hostiles[]` — home XZ + optional `loadout`, `duty`, `schedule`, `homePostId`, `followPatrolRoute`. Spawn XZ must match the `homePostId` post.
- **LAW:** `CONFIG.enemy.duty.posts[]` — fort POI ids (`gate_throat_l`, `yard_front`, `patrol_sw`, `patrol_backdoor`, …). Y from heightfield at runtime; keep XZ on the walkable inset inside the palisade, outside solid throat spam and cabin colliders.
- **LAW:** Exclusive posts use the shared slot book (one guard per id), mirroring hub `activities`.
- **LAW:** A spawn may carry its own `posts` and `patrolRoute` (`HostileSpawn`). Missing fields fall back to `CONFIG.enemy.duty`. The lab town uses this so its guards patrol the town, not the fort. The `followPatrolRoute` flag still decides whether a guard walks the route.

## 3. Locomotion & collision

- **LAW:** Dynamic capsule; chase and duty travel use **`steerVelocityAroundObstacles`** (whisker subset from `CONFIG.enemy`).
- **LAW:** Duty travel/act speeds: `duty.postSpeed` (post / lookout / drill legs) and `duty.patrolSpeed` (patrol / pace / skirmish).
- **LAW:** Locomotion **sequence lock** on patrol legs — mixer driven by honest horizontal speed ([animation-principles.md](../animation/animation-principles.md)).
- **LAW:** Long **post** / **lookout** acts may use `Idle_B`; **drill** may briefly `setBrace` for shield guards.

## 4. Behaviour cycle

```mermaid
stateDiagram-v2
  [*] --> Duty
  Duty --> Alert: hero_in_contact_ring
  Alert --> Chase: alert_linger_elapsed
  Chase --> Duty: pursuit_lost_or_leash_home
  Alert --> Duty: hero_gone_and_not_engaged
```

| Phase | Motion | Clip |
| --- | --- | --- |
| Duty travel | Seek POI at patrol/post speed | walk / run via speed |
| Duty act | Stand or face `faceYaw` | idle / `Idle_B` on long post |
| Alert | Stand, face nearest threat | idle; shield **brace** optional |
| Chase+ | Unchanged S2c | archetype verbs |

- **LAW:** Contact on the awareness ring or being hit sets **`alert`** (not instant sprint). No neighbour wake: one hostile's alarm does not alert the others.
- **LAW:** A guard that spots the hero shouts once (`playHostileAlertCry`), audible across the yard. Its gain falls with distance (`HOSTILE_ALERT_CRY`), and a short cooldown stops a pack stacking. Ordinary swing cries are rarer (`HOSTILE_CRY_CHANCE`).
- **LAW:** `alertLingerSec` must elapse before **`chase`** — face/brace read only.
- **LAW:** Charge set. A chasing hostile with allies in Charge order within `CONFIG.enemy.duty.chargeReactM` plants, faces the nearest charger and braces (shield types). The set lasts `alertLingerSec` divided by the charger count. It only counts down: a hit never restarts or lengthens it. It is armed once per charge and re-arms only after no charger is in reach. A string, windup, stagger or leash break ends it. Code: `stepChargeSet` in [`brain/hostile/states.ts`](../../packages/sim/src/brain/hostile/states.ts), hook in `units/enemy.ts`.
- **LAW:** Co-op server alert. An idle hostile that is sighted or hit by a hero goes to `alert` and stands for `alertLingerSec` before `chase`. A stagger from `alert` keeps `alert` and does not restart the timer. Only the browser's charge set (above) is not on the server, since the server has no Charge order.
- **LAW:** Stuck travel abort mirrors hub activity cycle (~1.6 s no progress → skip POI).
- **LAW:** Pursuit memory (`CONFIG.enemy.pursuit`). Contact or a hit **engages** a hostile. An engaged hostile keeps chasing after the hero leaves the contact ring, for `pursuit.lostSec`, within `pursuitContactM()` (contact ring + `pursuit.extraRadiusM`). Duty resumes only when that timer runs out. Chase and give-up never share one boundary, so guards do not flicker between chase and duty at the edge.
- **LAW:** The leash widens by `pursuit.extraRadiusM` while engaged. A guard chasing a hero just past the leash does not walk home mid-fight. It returns home only when the leash is exceeded beyond that, or when the pursuit runs out.
- **LAW:** Lost track: an engaged hostile with no target in pursuit range walks to where the hero was last seen, then stands and looks. It gives up only when the pursuit timer runs out.
- **LAW:** A badly hurt hostile without an attack token hangs back at a wider ring (`enemy.hurtHpFrac`, `enemy.hurtRingMult`), so the healthy members press in and the wounded one must be chased.

## 4c. Stationary acts

- **LAW:** Kinds `sit`, `forge`, `trade`, `tend` are stationary acts: travel at `duty.postSpeed`. Map: `DUTY_ACTIVITY` in [`hostileDuty.ts`](../../apps/game/src/ai/hostileDuty.ts).
- **LAW:** `sit` plays `sitFloorIdle`; `forge` plays `hammering`; `trade` and `tend` play `interact`. Patrol, post, pace, skirmish, lookout and drill set no clip.
- **LAW:** The clip is set on act and cleared when the leg ends, when the guard leaves duty (alert, chase, stagger), and on death. A clip left set would block combat animation. Code: `dropDutyClip` in `units/enemy.ts`.
- **LAW:** A kind with no POI for that guard falls back to patrol. Exclusive POIs reserve through the shared fort book; one owner per id.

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