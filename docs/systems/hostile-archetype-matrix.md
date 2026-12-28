# Hostile archetypes — KayKit verb map

Gate skirmish hostiles (Knight / Rogue on Rig_Medium). Shared clips via [`loadCharacterClips`](../../apps/game/src/units/characterAnimator.ts). Profiles: [`hostileArchetype.ts`](../../apps/game/src/units/hostileArchetype.ts) + [`hostileLoadout.ts`](../../apps/game/src/units/hostileLoadout.ts) + `CONFIG.enemy.archetypes`. Combat strings: [`hostileMelee.ts`](../../apps/game/src/units/hostileMelee.ts) + `CONFIG.enemy.archetypes.*.meleeSteps`. Peace duty: [hostile-duty-rules.md](./hostile-duty-rules.md). Hostile anticipation stays longer than the hero coil — [animation-principles.md](../animation/animation-principles.md). Each string plants, plays `playFull` from `t=0` on the opener, then `crossFadeFull` **0.10 s** on follow-ups. Tell is the coil + weapon-tip glint.

**Loco quality:** Chase / ring / leash / **duty patrol** use the shared **locomotion sequence lock** — finish the outgoing run/walk stride (or phase-sync) before flipping gait so guards do not ice-skate; ramp speed to match mixer `timeScale` ([animation-principles.md](../animation/animation-principles.md)). Combat chase uses `CONFIG.enemy.accel` / `brake` and runs above `locoRunSpeed`.

---

## Foot visuals (do not confuse)

| Mesh | Meaning | When visible |
| --- | --- | --- |
| Overhead HP bar (`ui/CombatHud.ts`) | Hostile **HP**; archetype by bar width (one red) | Fighting or recently hit; fades after a short hold |

Wind-up tell is the KayKit coil plus weapon-tip glint. There is no ground attack pie.

---

## Archetypes (Stage 2c strip)

| Archetype | Body | Weapons | Melee string | Block |
| --- | --- | --- | --- | --- |
| **`shieldGuard`** | Knight | 1H sword + shield (`handslotl`) | `chop` → `sliceH` | `setBrace` while circling the ring without a token; frontal hits → `blockHit`, damage × `guardDamageScale` |
| **`twoHandBrute`** | Knight | `Axe_Bronze` or `sword_2handed` (no shield) | `stab2h` → `chop2h` | None — higher HP / damage, slower chase + longer opener |
| **`lightRaider`** | Rogue / Rogue_Hooded | dual 1H swords | `dualSlice` → `dualChop` → `dualStab` | None — lower HP, fastest chase + shorter opener |

Token waiters circle at `ringRadius`; a badly hurt waiter hangs back wider (`hurtRingMult`). Guards bias the target front, brutes the center, raiders the rear/side. After a string an attacker steps off for `enemy.stringRestSec` before it may claim a token again, so the next waiting member takes the attack (pressure rotates). Tokens release on string end, stagger, death, leash, and peace.

## Pack tactics and combos

- **Strings:** shield guard 3 beats (`chop` → `sliceH` → `stab1h`), brute 3 (`stab2h` → `slice2h` → `chop2h`), raider 4 (`dualSlice` → `kick` → `dualChop` → `dualStab`). Each beat's weight is `damageScale`; the sum stays near 1 (`validate.ts`).
- **Pressure rotation:** an attacker that finishes a string steps off for `enemy.stringRestSec` before re-claiming a token. Waiting members take the attack in turn, so one guard does not strike back to back while the rest circle.
- **Knockdown:** a step with `knockdown` (the brute's `chop2h`) puts a hero down. A knocked hero is not dead. The fall is dynamic: the blow launches a short hop and slides the hero on the blow's knockback, through the normal collision-aware move. The fall is quick (`heroKnockdown.fallGravityMul`, `fallTimeScale`). On touchdown the hero squashes and a land event fires, and the get-up plays on that spot: later blows during the lie do not slide them. Then they lie for `COMBAT_TUNING.heroKnockdown.lieSec` from touchdown (no input or attacks), and get up fast (`getUpTimeScale`). Blows still damage. Knockdown does not stack while down.
- **Open target:** a knocked-down hero gets `enemy.knockdownAttackerBonus` extra tokens and strikes from `enemy.knockdownReachMult` × reach. A hero in a combat move's recovery is open too, at `enemy.openReachMult`.
- **Flanking:** token-less attackers take different bearings around the hero (`AttackTokens.flankBearing`), each archetype preferring its own side (`flankBearingDeg`: guards flank, brutes angle, raiders go behind). Two members do not share a side.
- **Sound:** every beat plays the swing cue. A finisher swings heavier. The hero's fall plays a heavy body impact, and the get-up a breath.
- Checks: `pnpm check-pack-tactics` (logic) and `pnpm check-pack-lab` (headless lab run). Host playtest pending.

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

## Windup tell

From 30% of every windup the blade heats (emissive) and a warm smear trails the edge, both full at 70%, where the string opener also freezes with aim locked. The body is never tinted. A hit during the windup is a counter-hit (gold number). Values: `COMBAT_TUNING.telegraph`.

All tells share `COMBAT_TUNING.telegraph.color`. Archetypes differ only by freeze length (`COMBAT_TUNING.telegraph.archetypes.*.pauseMs`) and silhouette. Archetype color lives on the overhead HP bar, not on attacks.

---

## Block rules (shield guard)

- Brace while circling `ringRadius` without an attack token (`Melee_Blocking` upper, legs live).
- `takeHit`: block when bracing, not in windup/stagger, and `−facing·hitDir ≥ guardBlockDot` (blows from the front). Blocked damage shows as a grey number.
- Windup / stagger / heavy hero hit clears brace.
- **Alert** phase may brace before chase (`alertLingerSec`).

---

## Checklist

1. Verb map — this file.
2. HP lives only on the overhead bar — no ground ring.
3. Shipped: shield variants + `sword_2handed` + `stab2h` / `dualSlice` / `dualChop` / `dualStab` in CombatMelee loader.
4. Code — [`enemy.ts`](../../apps/game/src/units/enemy.ts) + [`hostileMelee.ts`](../../apps/game/src/units/hostileMelee.ts) + [`enemyPeace.ts`](../../apps/game/src/ai/enemyPeace.ts) duty/alert.