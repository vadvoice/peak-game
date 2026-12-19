# Hostile archetypes — KayKit verb map

Gate skirmish hostiles (Knight / Rogue on Rig_Medium). Shared clips via [`loadCharacterClips`](../../apps/game/src/units/characterAnimator.ts). Profiles: [`hostileArchetype.ts`](../../apps/game/src/units/hostileArchetype.ts) + `CONFIG.enemy.archetypes`. Hostile anticipation stays longer than the hero coil — [animation-principles.md](animation-principles.md). Hostiles still `playUpper` and plant translation only; committed `playFull` legs are the follow-up after the hero pass.

---

## Foot visuals (do not confuse)

| Mesh | Meaning | When visible |
| --- | --- | --- |
| **`lifeRing`** | Hostile identity + **HP** as one arc | Alive; full circle at 100% HP (softer opacity), arc shrinks when hurt |
| **`telegraph`** | Attack cone tell | **Windup only** — not health |

---

## Archetypes (Stage 2c strip)

| Archetype | Body | Weapons | Attack clip | Block |
| --- | --- | --- | --- | --- |
| **`shieldGuard`** | Knight | 1H sword + round shield (`handslotl`) | `chop` | `setBrace` in melee ring; frontal hits → `blockHit`, damage × `guardDamageScale` |
| **`twoHandBrute`** | Knight | `Axe_Bronze` (no shield) | `chop2h` (`Melee_2H_Attack_Chop`) | None — higher HP / damage, slower move + longer windup |
| **`lightRaider`** | Rogue | 1H sword | `dualSlice` (`Melee_Dualwield_Attack_Slice`) | None — lower HP, faster move + shorter windup |

Spawns: `CONFIG.encounter.hostiles[]` with optional `archetype` per home position.

---

## Block rules (shield guard)

- Brace while holding `ringRadius` without an attack token (`Melee_Blocking` upper, legs live).
- `takeHit`: block when bracing, not in windup/stagger, and `facing·hitDir ≥ guardBlockDot`.
- Windup / stagger / heavy hero hit clears brace.

---

## Checklist

1. Verb map — this file.
2. Single `lifeRing` — no duplicate static + HP rings.
3. Shipped: `shield_round.gltf`, `chop2h` / `dualSlice` in CombatMelee loader.
4. Code — [`enemy.ts`](../../apps/game/src/units/enemy.ts) `createEnemy(home, clips)` reads `home.archetype`.