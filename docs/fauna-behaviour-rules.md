# Fauna Behaviour Rules

Atmosphere wildlife on the hub→fort strip. Binding for agents — do not contradict without an explicit migration.

**Stack:** Quaternius Ultimate Animated Animals (CC0) · three.js `AnimationMixer` · Rapier KCC · [`CONFIG.fauna`](../packages/game-config/src/config.ts).  
**Physics contract:** [physics-and-navigation-rules.md](./physics-and-navigation-rules.md).

## Status legend

| Tag | Meaning |
| --- | --- |
| **LAW** | Ship as this. |
| **TARGET** | Deferred; do not drive-by rewrite. |

---

## 1. Role

- **LAW:** Fauna is **atmosphere only** — not combat targets, not hireable, no loot, no HP, no Attack/Death clips in v1.
- **LAW:** Species this pass: **Deer**, **Stag**, **Fox** only (hoofed + canine from Quaternius UAA). No chickens/rabbits until a kit ships them.
- **LAW:** Budget ≤ `CONFIG.fauna.maxCount` (≤6). Authored `spawns` only — no procedural flood.

## 2. Placement

- **LAW:** Spawn in the mid-strip wild band: high `wildness`, clear of hire-hub stamp, fort AP, and path corridor (`blocksPlayCorridor` intent).
- **LAW:** Home XZ = spawn point; leash radius `leashRadiusM` around home.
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
  Idle --> Flee: playerNear
  Walk --> Flee: playerNear
  Eat --> Flee: playerNear
  Flee --> Idle: clear_and_home
```

| Phase | Clip (hoofed) | Clip (fox) | Motion |
| --- | --- | --- | --- |
| Idle | `Idle` | `Idle` | Stand; timer then walk or eat |
| Walk | `Walk` | `Walk` | Seek random point in leash at `walkSpeed` |
| Eat | `Eating` | `Eating` | In place |
| Flee | `Gallop` | `Gallop` | Away from Hetman at `gallopSpeed` while within `fleeRadiusM`; return home when clear |

- **LAW:** No Attack / Death / Jump clips wired in v1.
- **LAW:** Timers and flee radius live in `@peak/game-config` (`CONFIG.fauna`).

## 5. Presentation

- **LAW:** Fit visual height from species `heightM` / scale-table; warm-autumn material tint (flat Quaternius colors — no new textures).
- **LAW:** Skip camera collision on fauna meshes (`skipCameraCollision`).

## 6. Acceptance (host)

1. Hub crofts read denser (west + east vegetation).
2. ≥2 forest animals idle / walk / eat in the mid-strip.
3. Approach Hetman → animals gallop away; no saber damage / no combat UI.
4. Hetman walks through animals without getting stuck.
