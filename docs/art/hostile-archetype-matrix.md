# Hostile archetypes — KayKit verb map

Gate skirmish hostiles (Knight / Rogue on Rig_Medium). Shared clips via [`loadCharacterClips`](../../apps/game/src/units/characterAnimator.ts). Profiles: [`hostileArchetype.ts`](../../apps/game/src/units/hostileArchetype.ts) + [`hostileLoadout.ts`](../../apps/game/src/units/hostileLoadout.ts) + `CONFIG.enemy.archetypes`. Peace duty: [hostile-duty-rules.md](../hostile-duty-rules.md). Hostile anticipation stays longer than the hero coil — [animation-principles.md](animation-principles.md). Hostiles still `playUpper` and plant translation only; committed `playFull` legs are the follow-up after the hero pass.

**Loco quality:** Chase / ring / leash / **duty patrol** use the shared **locomotion sequence lock** — finish the outgoing run/walk stride (or phase-sync) before flipping gait so guards do not ice-skate; ramp speed to match mixer `timeScale` ([animation-principles.md](animation-principles.md)).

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
| **`shieldGuard`** | Knight | 1H sword + shield (`handslotl`) | `chop` | `setBrace` in melee ring; frontal hits → `blockHit`, damage × `guardDamageScale` |
| **`twoHandBrute`** | Knight | `Axe_Bronze` or `sword_2handed` (no shield) | `stab2h` (`Melee_2H_Attack_Stab`) | None — higher HP / damage, slower move + longer windup |
| **`lightRaider`** | Rogue / Rogue_Hooded | dual 1H swords | `dualSlice` (`Melee_Dualwield_Attack_Slice`) | None — lower HP, faster move + shorter windup |

### Loadouts (`HostileLoadoutId`)

| Loadout | Archetype | Visual |
| --- | --- | --- |
| `guard_round` | shieldGuard | `shield_round` + `sword_1handed` |
| `guard_square` | shieldGuard | `shield_square` + `sword_1handed` |
| `guard_spikes` | shieldGuard | `shield_spikes` + `sword_1handed` |
| `guard_badge` | shieldGuard | `shield_badge` + `Sword_Bronze` |
| `brute_axe` | twoHandBrute | `Axe_Bronze` |
| `brute_sword2h` | twoHandBrute | `sword_2handed` |
| `raider_rogue` | lightRaider | Rogue + dual 1H |
| `raider_hooded` | lightRaider | Rogue_Hooded + dual 1H |

### Live spawn table (`CONFIG.encounter.hostiles[]`)

| Home (x, z) | Archetype | Loadout | Duty | Home post |
| --- | --- | --- | --- | --- |
| −2.35, −25.5 | shieldGuard | `guard_round` | post → lookout | `gate_throat_l` |
| 2.35, −25.5 | shieldGuard | `guard_square` | post → patrol | `gate_throat_r` |
| −12.05, −25.9 | shieldGuard | `guard_spikes` | patrol ring (`followPatrolRoute`) | `patrol_sw` |
| −0.2, −26.5 | twoHandBrute | `brute_axe` | pace → post | `yard_front` |
| 11.7, −28.15 | twoHandBrute | `brute_sword2h` | post → drill | `flank_e` |
| −12.0, −28.0 | lightRaider | `raider_hooded` | skirmish → patrol | `flank_w` |

Approach read: **three silhouettes** — shield Knight (round/square/spikes), 2H Knight (axe + greatsword), hooded dual rogue.

---

## Block rules (shield guard)

- Brace while holding `ringRadius` without an attack token (`Melee_Blocking` upper, legs live).
- `takeHit`: block when bracing, not in windup/stagger, and `facing·hitDir ≥ guardBlockDot`.
- Windup / stagger / heavy hero hit clears brace.
- **Alert** phase may brace before chase (`alertLingerSec`).

---

## Checklist

1. Verb map — this file.
2. Single `lifeRing` — no duplicate static + HP rings.
3. Shipped: shield variants + `sword_2handed` + `stab2h` / `dualSlice` in CombatMelee loader.
4. Code — [`enemy.ts`](../../apps/game/src/units/enemy.ts) + [`enemyPeace.ts`](../../apps/game/src/ai/enemyPeace.ts) duty/alert; combat path unchanged.