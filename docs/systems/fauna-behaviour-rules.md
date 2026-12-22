# Fauna Behaviour Rules

Atmosphere wildlife on the hub→fort strip. Binding for agents — do not contradict without an explicit migration.

**Stack:** Quaternius Ultimate Animated Animals (CC0) · three.js `AnimationMixer` · Rapier KCC · [`CONFIG.fauna`](../../packages/game-config/src/config.ts).  
**Physics contract:** [physics-and-navigation-rules.md](./physics-and-navigation-rules.md).

## Status legend

| Tag | Meaning |
| --- | --- |
| **LAW** | Ship as this. |
| **TARGET** | Deferred; do not drive-by rewrite. |

---

## 1. Role

- **LAW:** Fauna is **atmosphere only** — not combat targets, not hireable, no loot, no HP, no Attack/Death clips in v1.
- **LAW:** Species: full Quaternius UAA set — **Deer / Stag / Fox / Wolf / Husky / Shiba** (forest band) + **Cow / Horse / Alpaca / Donkey** (hub livestock band).
- **LAW:** Budget ≤ `CONFIG.fauna.maxCount` (≤14). Authored `spawns` only — no procedural flood.

## 2. Placement

- **LAW:** `band: 'forest'` — mid-strip wild: `wildness` ≥ `minForestWildness`, outside play corridor (`blocksPlayCorridor`).
- **LAW:** `band: 'hub'` — hire clearing yards: within `hubLivestockRadiusM` of settlement APs, outside path corridor.
- **LAW:** Home XZ = spawn point; leash radius per species (fallback `leashRadiusM`).
- **LAW:** Config import validates every spawn against placement rules (`faunaPlacement.ts`).
- **TARGET:** Region-aware density when W2 streaming lands.

## 3. Locomotion & collision

- **LAW:** Kinematic capsule + Rapier KCC; feet follow heightfield via the same snap path as allies (`moveAlly`).
- **LAW:** Membership `ALLY`, filter `GROUND | PROP | DUMMY` — **does not collide with `PLAYER` or other `ALLY`** (walk-through atmosphere).
- **LAW:** Desired velocity runs through `steerVelocityAroundObstacles` vs `GROUND | PROP`.
- **LAW:** Capsule half-height / radius come from species config (smaller than party allies).

## 4. Behaviour cycle

```mermaid
stateDiagram-v2
  [*] --> Idle
  Idle --> Walk: timer
  Walk --> Idle: arrive_or_timeout
  Idle --> Eat: chance
  Eat --> Idle: timer
  Idle --> Alert: player_mid
  Alert --> Idle: timer
  Alert --> Flee: player_close
  Idle --> Flee: player_close
  Walk --> Flee: player_close
  Eat --> Flee: player_close
  Flee --> Return: clear_far_from_home
  Flee --> Idle: clear_near_home
  Return --> Idle: home
```

| Temperament | Species | Flee / read |
| --- | --- | --- |
| **prey** | deer, stag | Default flee; **alert** when Hetman in outer ring — face player, then idle or flee |
| **canine** | fox, husky, shiba | Slightly shorter flee radius; alert brief |
| **canine** | wolf | Longer alert linger; still flees (no attack clip) |
| **livestock** | cow, horse, alpaca, donkey | Slower walk, higher eat chance, tighter leash; short flee then **return** home |

| Phase | Clip | Motion |
| --- | --- | --- |
| Idle / Alert | `Idle` | Stand; alert faces Hetman |
| Walk / Return | `Walk` | Seek leash goal or home at `walkSpeed` |
| Eat | `Eating` | In place |
| Flee | `Gallop` | Away at `gallopSpeed` until `fleeClearRadiusM` |

- **LAW:** Leash goals reject play corridor and wrong-band wildness (forest vs hub).
- **LAW:** `AnimationMixer` timeScale tracks horizontal speed vs reference walk/gallop.
- **LAW:** Gait changes ease; fauna follow the same cheap-vs-directed bar as Rig_Medium ([animation-principles.md](../animation/animation-principles.md)) without adding combat clips.
- **LAW:** No Attack / Death / Jump clips wired in v1.

## 5. Presentation

- **LAW:** Fit visual height from species `heightM` / scale-table; `heightM` is the fitted mesh Y AABB (ears/antlers included). Quaternius livestock carry a tall neck, so AABB sits well above withers — horse 2.20 m / cow 1.64 m / donkey 1.50 m / alpaca 1.48 m put withers near realistic vs Hetman 1.6 m (horse withers ~1.64 m). Stag 2.00 m keeps the body above deer after antlers. Warm-autumn material tint (flat Quaternius colors — no new textures).
- **LAW:** Skip camera collision on fauna meshes (`skipCameraCollision`).

## 6. Acceptance (host)

1. Hub crofts show livestock grazing (cow/horse/alpaca/donkey).
2. ≥4 forest animals idle / walk / eat / alert on the mid-strip.
3. Approach Hetman → animals gallop away; livestock shuffle back after; no combat UI.
4. Hetman walks through animals without getting stuck.