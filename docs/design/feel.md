# Volya — Feel & Juice

> **Scope:** how actions should read and feel (juice, dash, animation quality, locomotion). Design intent lives in [game-design.md](./game-design.md); shipped stage scope in [../stages.md](../stages.md). Section numbers (§) are stable.

### 1.6 Action juice patterns

> Complements **§1.5** (squad camera / HUD / bark cadence). This section governs **single-action readability**: one melee hit, one shot, one charm, one reward pop, one toast. Implement from the recipes below; describe patterns neutrally in public copy.

#### Purpose

Peak’s arcade loop needs attacks and rewards to **read in one glance** on a high follow camera with up to ten allies on screen. Juice is **layered feedback** on a working verb (movement, hit detection, cooldown), not a substitute for it. Stage 1 proved knockback on dynamic targets; Stage 2+ adds the channels here (the melee cycle is the primary strike — F / LMB).

#### Universal principles

| Principle | Rule of thumb | If skipped |
| --- | --- | --- |
| **Additive layers** | Ship the verb first, then add numbered layers (trail → impact → shake) one at a time until it reads | One big particle blob with no timing still feels hollow |
| **Anticipation → release** | Short wind-up (wobble, lean, charge glow) before the snap | Hits feel like inputs lag; rewards feel like UI popping |
| **Squash / stretch** | Brief scale deformation on chest pop, cast wind-up, target flinch | Motion feels rigid / “slidey” |
| **Spatial readability** | Melee: trace a **wide arc** on XZ; ranged: line or arc you can see mid-flight | Player cannot tell what will be hit |
| **Same-frame impact core** | On contact: knockback + hitstop + hit flash + impact SFX start together | Energy vanishes; hits feel like overlap bugs |
| **Staggered hierarchy** | Do not start every channel on frame 0 (UI: title → stat → button; explosions: core flash → ring → sparks → smoke) | Screen noise; nothing reads as “the” moment |
| **Intensity tiers** | Light hits use shorter hold / smaller shake than horn or pistol | Everything maxed = nothing feels special |
| **Impulse, not curve** | A lunge that must keep its reach through a blocked wall is a decaying velocity impulse (KCC), tuned by one damping key. Its distance is the authored move reach | A curve displacement cannot be stopped or read as weight |
| **Visual lag** | The mesh trails the capsule through a spring; the body stays exact | Motion looks rigid or "slidey" on a stop |
| **Accessibility** | Reward spectacles skippable after first beat; `prefers-reduced-motion`: skip shake, shorten holds, start at end state for UI chest-style sequences | Juice excludes players |

Use **incremental layering** (typically 5–8 explicit steps per archetype). Peak implementation should mirror that in prototypes: enable one layer per playtest until acceptance, not all VFX at once.

#### Layer stacks (archetypes)

**Reward reveal** — seven layers (~2.5 s total for a common chest):

| Step | Label | ~Time | Channels |
| --- | --- | --- | --- |
| 1 | Wobble + squash | 0–6 s | Rotation wobble increasing in rate; Y squash / X widen; accelerating rattle SFX |
| 2 | Stretch | 6–9 s | Vertical stretch spring, settle to rest scale |
| 3 | Slam (body) | 9–12 s | Chest squashes to ground; small impact marks at base |
| 4 | Slam lid + light | 12–17 s | Lid snaps open; **brief hold** then camera shake; warm inner glow / rays on gold |
| 5 | Shockwave | 17–21 s | Expanding ring from base; “rush” copy; optional debris particles |
| 6 | Stars | 21–25 s | Radial star burst, grow then pop fade |
| 7 | Magic dust | 25–29 s | Slow floating particles after peak |

**Melee swipe** — five VFX layers (+ lean / hit flash in full combat read):

| Step | Label | ~Time | Channels |
| --- | --- | --- | --- |
| 1 | Trace the path | 0–4 s | Dotted ground arc from attacker to target |
| 2 | Make an arc | 4–8 s | Emphasize curved swing plane (not straight poke) |
| 3 | Mesh the arc | 8–13 s | Fan/ribbon mesh filling swept angle (weapon tip path) |
| 4 | Fade the tail | 13–18 s | Trail alpha **0 at trail start**, opaque near blade (time/distance gradient) |
| 5 | Slash × mask | 18–31 s | Tiled slash texture; panning mask along UV for motion; demo adds lean/anticipation, blue streak, hit flash on target |

**Magic attack** — eight layers on a projectile (additive order):

| Step | Label | ~Time | Channels |
| --- | --- | --- | --- |
| 1 | Projectile | 0–5 s | Plain orb travel + HP bar tick (functional baseline) |
| 2 | Anticipation | 5–11 s | Charge glow at caster; lean toward target |
| 3 | Trail | 11–17 s | Mid-flight ribbon / flame tongues (fix “pillow” landings) |
| 4 | Impact burst | 17–23 s | Hit flash / sparks at target (still weak until motion added) |
| 5 | Screen shake | 23–28 s | Camera jolt on connect |
| 6 | Hit flash | 28–33 s | Target material → solid light color 1–3 frames |
| 7 | Hit lag / aftermath | 33–42 s | Brief time dilation or follow-up burn / shake on target; “aftermath” linger |
| 8 | Death / payoff | 42–53 s | Over-the-top destroy (explode into pieces); scale for kills not every hit |

#### Verb recipes (Peak)

Each recipe lists **phases** and **channels**. Target **60 Hz** runtime; ref clips are 30 fps — convert holds to ms (e.g. 4 ref frames ≈ 67 ms at 60 Hz, cap non-combat holds ≤ 80 ms).

**MeleeHit** — Hetman saber, Kozak shablya, Charge body-contact + ally melee (destructibles via `takeHit`; walk/dash do not)

| Phase | Animation | VFX | Camera | Audio | Physics |
| --- | --- | --- | --- | --- | --- |
| Anticipation | Plant WASD (`plantMs` **80**) and `playFull` / combo `playBeat` the KayKit coil from `t=0`; Hetman 1H envelope wind-up; enemies plant and `playFull` each string opener (`meleeSteps` wind-up ≥ **250 ms**) | No slash ribbon or ground sector. Hostile tell is coil + weapon-tip glint | — | Soft whoosh on each coil | Ease ground speed to 0; no WASD skate |
| Strike | Body follows the authored arc; ease-out `stepDistanceM` along facing (must not extend hitbox beyond tuned range) | Hero strike window: blade-tip smear only. No gold ground sector | — | Swing layer | Active hit frames only; cone sweep, hit-once |
| Impact | Attacker follow-through 3–6 frames | Team-tint splat + sparks (§1.5) | Shake **inside** hitstop; decay ≤60 ms after | Impact + bark stub optional | Knockback impulse (existing shove pattern); target flash emissive |
| Recover | Return to guard (overshoot then damp) | Trail off | — | — | Friction on dummy |

**Main-hero melee (locked):** 1H (default sword / bronze saber / light bronze) plays a KayKit combo graph (`CONFIG.combat.meleeCycle.hero1hSteps` + `comboGraph`). No-stick mash always follows the default spine named by `lightChain`: `Melee_1H_Attack_Slice_Horizontal` → edge link → `Melee_2H_Attack_Spinning` → link → `Melee_1H_Attack_Jump_Chop`. Stick does not change the opener. After jump-chop recover the hero plays visual-only `stab1h` settle (`finisherSettleClip`) — no 4th hit. Stick sampled at the buffered F / LMB press must clear deadzone **0.35** and hold **80 ms**. Held stick flavors the from→to link clip, shuffle, and upcoming beat travel (±25%); it does not replace the string with a single direction move. Rare inserts, max one per string: left after beat 1 or 2 plays `sliceD` then rejoins; forward after beat 2 plays `kick` once then rejoins the finisher. Each chain step is two clips: a damage beat from `t=0`, then a **140–200 ms** link (visual + shuffle, no damage, no smear). Link priority is melee carry, then truncated `Dodge_*`, then `Melee_Block` / `blockHit` on back. Each from→to+stick edge has its own link row. KayKit Medium has no 1H spin; the spin beat reuses the 360° 2H spin until an authored 1H clip exists. Hired Rogues keep `oneHandSteps`. 2H (bronze axe) stays random `twoHandSteps`, no immediate repeat. `Jump_Chop` stays on the grounded plant: the mesh hops in the clip, the capsule does not take jump velocity, and the hit window is the landing chop. The opener plants (`plantMs` **80**); chain / link commits do not re-plant. Active step is facing × `stepDistanceM` plus right × `stepLateralM`, scaled by stick and clamped inside `saberRange` **2.2 m**. Combo progress is `action.time / clipRecoverAt`. Buffer opens at **0.35**. After active ends, a buffered press enters the link immediately — recover **0.55** is no longer the chain gate. Chain fade `chainFadeSec` **0.10 s**. Finisher does not chain. Loco / dash may interrupt recover after **0.65** with `locoFadeSec` **0.08**; a live link finishes. Buffer **220 ms**. String cap **4** damage beats. Idle **1 s** or settle resets to the opener. Yaw locks on damage; the link may aim-assist. Input **F / LMB**. Starting fighters use `fighterMeleeSteps`; hired Rogues keep the 1H pool (`jumpChop` is `playFull`). Archer/mage point-blank `punch`. Rhythm timing (`CONFIG.combat.meleeCycle.rhythm`): a chain press inside `onBeatMs` of the beat's hit frame earns the next beat a tier, which floors its weight (hit-stop and trauma escalate) and scales damage. Off-beat presses still chain with no tier (soft miss). No on-screen cue yet. Runtime: `player/melee.ts` + `player/comboAnimator.ts` + `combat/strikeClock.ts`.

Minimum Stage 2 acceptance for shove/saber stub: **impact core** row (knockback already exists + hitstop + flash + directional shake + one splat).

MeleeHit juice add-ons (fight-tips.mp4 clash study): **sparks + expanding ring** on Hetman connect; enemy windup **weapon-tip glint** (`COMBAT_TUNING.telegraph`); layered ting/clang SFX over impact.

#### fight-tips reference — measured melee rhythm

Local clip: `refs/inspiration/play/fight_tips.mp4` (see [play references README](../../refs/inspiration/play/README.md); gitignored). ~31s vertical reel: hook demo, then **five on-screen swipe steps**, then masked slash polish. Teaches **contrasting speeds** per strike — not constant motion.

**Macro beat (four phases)**

| Phase | Player read | Ref technique | Peak implementation |
| --- | --- | --- | --- |
| Anticipation | “Loading the blow” | Lean away; weapon opposite strike dir; optional hold | Main hero: plant + `playFull` coil inside the active pool step `windupMs`; enemies: planted string coil + weapon-tip glint |
| Release | “It snapped” | Sparse keyframes mid-arc (fastest tip spacing) | Step `activeMs` + `stepDistanceM` ease-out; hero strike smear only, no ground sector |
| Impact | “It connected” | Hit-stop + shake + flash + sparks on same beat | Hero blows (saber and kicks) scale hit-stop, shake and stars by `weight` (`COMBAT_TUNING.juice.weights`); saber knockback and hitstun by the same weight (`COMBAT_TUNING.saber`). One hit-stop clock: `juice.isFrozen`. Shared by every page through `feel/combatFeedback.ts` |
| Recovery | “Committed” | Overshoot, slow return to guard | Step `recoverMs` if no buffer; a buffered 1H press after active enters the edge link, then the next spine coil; finisher waits recover then stab settle; idle `resetSec` (1 s) resets the chain |

Hetman 1H timings live in `CONFIG.combat.meleeCycle.hero1hSteps[]` (spine rows also named by `lightChain[]`); 2H timings live in `twoHandSteps[]` (windup **220–280 ms**, except 2H `spin2h` **390 ms** so the long clip stays ≤ 3×; recover follows each clip’s `clipRecoverAt`). No short global `saberCooldown` — animation lock is the gate. Mash cannot overlap windup / active. After active, a buffered 1H press enters the link (`cancelAt` marks link entry); 1 s idle resets the 1H graph and the 2H last-clip lock.

**Enemy tell:** each string beat coils from `t=0`; the blade heats and a warm smear trails it, both ramping from 30% to 70% of that step’s `windupMs` (opener **260–400 ms**) and holds until the strike. Reaction window is the full wind-up.

**Swipe VFX (runtime)**

Hero strike window draws a warm blade-tip smear from grip/tip samples. No gold ground sector. Whoosh on `swing` and hit juice/SFX stay. Hostile tell is the coil + weapon-tip glint. Hostile HP is the overhead bar only; no ground ring.

**Impact hierarchy (do not start every channel on frame 0):** frame 0 — knockback, hitstop, hit flash, impact SFX, shake peak; following frames — sparks, expanding ring, splat.

**Anti-patterns:** linear full-speed swing; poke without arc; trail at full opacity from frame 0; shake on locomotion; no recovery (spam reads as buzz).

**Host playtest — “I feel every strike”**

1. Wind-up visible (lean / enemy glint) before active hurt frames; mash cannot overlap swings.
2. Each 1H F / LMB advances the light chain (slice, spin, jump chop), then stab settle. Wait >1 s and the next 1H swing is the opener. 2H stays a random axe clip, never the same twice in a row. Jump chop hops the mesh and stays planted. Hero smear only on the strike window; no gold ground sector.
3. Connect = one frozen instant (stop + flash + sound + knockback together).
4. Recovery beat before the next meaningful swing (phase lock).
5. VFX ramps after core (ring/sparks), not all at t=0.

Layer tuning: disable sparks, ring, or trail one at a time per incremental layering rule above until acceptance.

**RangedHit** — flint pistol, musket volley, Plastun harass

| Phase | Notes |
| --- | --- |
| Anticipation | Pistol: minimal; musket: louder pose + smoke cue (longer telegraph for AI) |
| Fire | Muzzle flash (1–2 frames); caster **recoil** step back; projectile or hitscan beam readable on XZ |
| Travel | Trail ribbon; musket adds smoke puff linger |
| Impact | Spell recipe steps 4–6 at tier appropriate; volley = staggered impacts across line, not one mega shake |

**AbilityCast** — Kharakternyk charms, war-horn / bulava buff

| Phase | Notes |
| --- | --- |
| Charge | 200–600 ms for telegraphed enemies; **150–300 ms** for Hetman horn; squash + glow; optional desaturate background / vignette (ultimate only) |
| Release | Radial shock or cone mesh; horn = visible wave on ground |
| Impact | AoE hit flash per target; **tiered** shake; Fear shout = morale VFX not full death step 8 |
| Aftermath | Short lingering fire/spark on afflicted targets (step 7 style); cooldown toast **after** release peak (§1.5 hierarchy) |

**RewardReveal** — banner capture payout, hire reveal (scripted fixed reward)

Follow chest ref **order**: wobble/squash → stretch → slam → open/hold/shake/light → shockwave → celebratory particles → ambient dust. **~2–3 s** total for common chests; shorter skip on repeat open. Rare drops add steps 5–6 intensity, not longer step 1. Tie gold/rarity to warm autumn palette + Monomakh title card. **Interact loot** (gold / light / heavy → floor pick) is **`LootBoxReveal`** — §1.8.

**UIToast** — horn cooldown, level-up

Stagger: toast text (Monomakh) → supporting stat/number (Arsenal SC) → fade. No shake required. Match §1.5 center toast cadence.

**Dash** — Hetman double-tap Shift while moving (§1.7, §4.9). **Verb first** (clip-timed plant → KCC burst → plant), then juice layers below.

| Phase | Animation / mesh | VFX | Camera | Audio | Physics |
| --- | --- | --- | --- | --- | --- |
| Wind-up | `Dodge_*` coil for `windupMs` (**70**); camera-facing yaw stays; optional squash on XZ | — | Look-at may lead | — | Plant. No travel. WASD already walked |
| Burst | Clip travel / apex at ~real `Dodge_*` speed (**0.40 s** verb); stretch along dash axis | Dust wake off both sides | Look-at **leads** along dash dir | **Whoosh** at go | High speed, **ease-out** (not constant); ~**4.5 m** attempted |
| Recover | Clip settle / plant for `recoverMs` (**90**); fade into loco | Dust / skid ticks | Lead decays over ~150 ms | **Skid** on plant | Brake. Held keys resume walk/sprint when recover ends; KCC still blocked by PROP/GROUND |

Minimum first playable: **burst motion + whoosh + skid**. Afterimages, speed lines, camera lead, squash/stretch are additive layers (same rule as §1.6). `prefers-reduced-motion`: skip speed lines, camera lead, and squash; keep the displacement.

### 1.7 Hetman dash feel + double-tap theory

#### Why a dash can feel slow

A naive dash is **constant high velocity** with no pose change — **fast numbers, slow *feel*** (like sliding on ice).

Peak stacks **five layers + camera lead**. Each layer alone is weak; **anticipation + stop** is what sells “fast”:

| Step | Layer | Mechanic | Why it reads as speed |
| --- | --- | --- | --- |
| 1 | Wind-up | Lean **back** a few frames, then go | Anticipation → release (same as §1.6 melee). Brain measures the snap, not the average speed |
| 2 | Stretch | **Squash into** the dash, **stretch along** it | Cartoon squash/stretch; uniform scale through the burst reads like a linear tween |
| 3 | Sound | **Whoosh** on go, **skid** on stop | Two events bookend the burst. A single looped whoosh = ice again |
| 4 | Afterimages | Ghost copies that **fade** behind | Persistence of motion — **not enough alone** without wind-up and skid |
| 5 | Speed lines | Screen streaks + **dust kick at start** | Camera-space streaks + world-space contact (dust) |
| ★ | Camera | Let the camera **lead a little** in dash direction | Look-ahead implies velocity; a lagged follow cam makes the body look late |

Same distance and duration **with vs without** those layers is the acceptance bar. Treat juice as **additive on a working verb**, matching §1.6.

#### Best-practice rules (Peak)

1. **Displacement is not feel.** A 5 m KCC slide at constant `sprintSpeed × 3` will look icy. Use a **short burst with ease-out** (high at t=0, ~0 at end) plus a distinct **stop**.
2. **Bookend the verb.** Wind-up (lean) and skid (pose + SFX + dust) are mandatory for the first “it feels like a dash” playtest. Trails are optional.
3. **Do not delay walk for the double-tap.** WASD **walks immediately**. Dash is a **double-tap Shift** inside a window, and only while a move key is held. Waiting to see if a tap is a dash adds input lag to all locomotion. Shift alone still sprints.
4. **Camera-relative dash dir.** Same basis as walk (`forward`/`right` from camera yaw). Shift-dash while holding **D** dashes camera-right, not character-right. Body stays camera-facing. A/D `Dodge_Left` / `Dodge_Right` pick is mirrored with strafe so mesh-left `+X` matches travel.
5. **KCC, never teleport.** Same Rapier character controller as walk; walls and props still block/slide. No phase-through (that is Kharakternyk **Ghost step**, §2.5).
6. **Hetman only.** Allies keep Follow catch-up; they do **not** dash in sync.
7. **Pool everything.** Afterimages, speed-line quads, dust = boot-time pools (§1.6 shader budget). No `new Material()` / lights on dash.
8. **Reduced motion.** Skip camera lead, speed lines, squash; keep distance + whoosh/skid.

#### Theoretical knowledge (needed before code)

**A. What a dash *is* (motion)**

| Model | Formula (XZ) | Use |
| --- | --- | --- |
| Ice slide (reject) | `pos += dir * dashSpeed * dt` for duration | Looks like sprint with a number cranked |
| Impulse then friction | add velocity; decay with exp | Good for knockback; mushy for a committed dash |
| **Timed burst + ease-out (Peak)** | `u = 1 - t/duration`; `disp = dir * distance * (pow(u,k) - pow(u_next,k))` with **k ≈ 1.6–2** so most metres happen in the first half | Readable start, planted stop |
| Teleport / i-frame blink | set translation | Ghost step later; not this verb |

Distance is the **player-facing** number (metres). Duration is the **feel** number (ms). Peak speed ≈ `distance / (duration * 0.45)` for k≈2 — much higher than sprint, but only for a blink.

Phases:

```text
idle/walk  --double-tap Shift while moving-->  windup (Dodge coil, plant)
                                            --> burst (KCC along dir, ignore WASD steer)
                                            --> recover (plant / clip settle; skid SFX)
                                            --> walk/sprint if keys held; else idle
                                            --> cooldown (cannot re-dash)
```

**B. Double-tap detection (Shift)**

Need **press → release → press** of Shift (`ShiftLeft` / `ShiftRight`) inside `tapWindowMs`, while `getMove()` is non-zero. Current `InputActions` already ignores `e.repeat` — keep that.

| Event | Store |
| --- | --- |
| KeyDown (not repeat) | If Shift and `now - lastShiftUpTime ≤ tapWindow` and dash ready → **queue dash**. `consumeDash()` returns current camera-relative move axes, or null if standing still |
| KeyUp | `lastShiftUpTime = now` |
| Blur / death | Clear tap memory (existing `onBlur` already clears keys) |

Rules:

- **Must be moving.** Standing still + double-tap Shift does not dash. Direction = `getMove()` at commit (held WASD / arrows), camera-relative.
- **Window too tight** (~<150 ms) → skilled players miss. **Too loose** (~>350 ms) → sprint stutter becomes dashes. Start **250 ms**.
- **Do not consume the first Shift.** First press is sprint. Second press in window is dash.
- **Hold after second tap:** dash plays to completion (no steer) through recover, then if move keys are still down, resume walk/sprint in current `getMove()` dir.
- **Spam:** ignore new taps while `phase !== idle` and while `cooldown > 0`. Optional 1-deep buffer (like saber `attackBuffer`) only if playtests miss taps at the end of recover — default **off**.
- **Gamepad later:** stick flick maps to the same `consumeDash(): {x,z} \| null`. Not in §4.9.

**C. Integration with existing Hetman loop** (`mainCharacterController.ts` + `dash.ts`)

| System | During burst | Notes |
| --- | --- | --- |
| Walk/sprint | **Off** — displacement comes from dash curve only | Sprint (Shift) does not multiply dash |
| Jump | Allowed if grounded at commit; mid-dash jump **off** for v1 [ASSUMPTION] | Jump buffer 120 ms stays for post-dash |
| Saber | Cannot start a dash in `anticipation`/`active`; recover **may** dash [ASSUMPTION] | Dash does not swing |
| Knockback | Add XZ knock on top of dash, or **cancel dash** if knock > threshold [ASSUMPTION: add, don’t cancel] | Same KCC |
| i-frames | Wind-up + burst only, **not** Ghost step untargetable VFX | Recover is hittable. Stacks with hurt i-frames |
| Downed | No dash | Same as walk |
| Yaw | Snap to **camera-facing** on commit; do not yaw into dash dir | `Dodge_Left` / `Right` / `Back` read against facing; A/D L/R clips mirrored with strafe |
| Animator | `playFull` matching `Dodge_*` for the **0.40 s** verb (`timeScale` ≈ 1); fade into loco on recover | Do not crush the clip into the old 160 ms blink |
| Follow squad | Trail keeps sampling Hetman XZ; allies catch up with existing speed cap | May lag visibly — that is OK (commander popped forward) |
| Camera | Extra look-at offset `dashDir * cameraLeadM` while bursting; exp decay after | Collision pull-in still applies |

**D. Feel math (squash / afterimage / lead)**

- **Squash/stretch:** scale the **visual mesh only** (not the Rapier capsule). Multiply from **rest scale** after `fitHeight*` (see [ADR-003](../decisions/ADR-003-visual-scale-juice.md)) — never assign `scale.set(1 + ε, …)` on a fitted root. Burst: stretch `1 + 0.18` along dash XZ, squash `1 - 0.12` on Y; wind-up inverts for `windupMs`; recover plants a lighter squash; always `copy(rest)` when the dash ends.
- **Wake:** during the burst, dust peels off both sides of the path every `CONFIG.juice.dashWakeIntervalMs` (`player.dash.wakeCount` times). It replaced the pooled afterimage boxes.
- **Speed lines:** 4–8 thin quads in **camera** space, aligned to dash dir projected to view; life = burst. Skip if reduced motion.
- **Dust:** `groundBurst` forces `dash` (commit) and `skid` (stop); an air dash uses `airDash`. See §1.11.
- **Camera lead:** offset `lookAt` (not the Hetman) by `dashDir * 1.1 m` during burst so the body sits slightly behind the aim point — high follow cam already looks down, so keep lead **small** or the Hetman leaves the lower third.

**E. Anti-patterns**

| Don’t | Why |
| --- | --- |
| Delay WASD or Shift by `tapWindow` waiting for a second tap | Whole game feels laggy |
| Teleport to `pos + dir * distance` | Tunnels props; skips KCC autostep |
| Constant velocity for the whole duration | Ice slide — no planted stop |
| Afterimages without wind-up/skid | Smear without snap or stop |
| Screen shake on every dash | Noise vs saber hitstop; dash is locomotion |
| Ally-synced dash | Breaks M1 choke snake |
| Cooldown toast on every dash | Toast is for horn-class abilities (§1.5) |

#### Open questions (dash)

- [ASSUMPTION] i-frames on wind-up + burst only (arcade disengage), not full Ghost step. Recover is hittable.
- [ASSUMPTION] No mid-dash jump; no dash-cancel of an active saber.
- [ASSUMPTION] Diagonal dash uses the held WASD chord at Shift commit.
- Air dash: once per airborne state, **180 ms** burst + **60 ms** brake (`CONFIG.player.tactile`). Ground dash stays the **0.40 s** `Dodge_*` verb.

### 1.10 Animation principles

> Canon: [animation-principles.md](../animation/animation-principles.md). Clip names stay in the KayKit matrices. This section only locks the quality bar.

Cheap character motion is a pile of safest defaults: instant speed, linear blends, skipped pull-back, cut recover, even light, silent contacts. Directed motion uses the **same KayKit clips**. Decide movement, light, camera, and sound **before** wiring a verb.

| Lock | Rule |
| --- | --- |
| Order | Movement first. Juice (§1.6) and lighting do not rescue a linear gait |
| Speed | Ally ground travel eases in and out (`allyAccel` / `allyBrake`). Hero walk/sprint ramps in `CONFIG.player.tactile` (`accelSec` **0.08** / `brakeSec` **0.10**). One steady m/s is the cheap tell. Dash already ease-outs (§1.7) |
| Gait | Walk/run/strafe keep stride phase across blends; mixer `timeScale` follows actual speed. Allies use body-relative loco on Hold/Form |
| Locomotion sequence | Outgoing stride **finishes** or **phase-sync** crossfades before the next walk/run/strafe/back/idle sequence — no mid-cycle clip restart while the capsule slides (**anti-ice**; detail in [animation-principles.md](../animation/animation-principles.md)) |
| Anticipation | Hero plants and plays the authored coil inside `meleeCycle.windupMs`. Allies plant (`allyPlantMs`) when nearly stopped in melee range and `playFull`; moving fight stays `playUpper`. Hostiles plant and `playFull` a longer string coil |
| Follow-through | Hero recover plays through `clipRecoverAt`. Mash lock stays on the gameplay phase. Capsule stays planted for the verb |
| Jump | Shipped suite: plant **100 ms** → `Jump_Start` → `Jump_Idle` → `Jump_Land` (**180 ms** recover). Hop `jumpVelocity` **7.6**, rise gravity **−18**, fall **1.7×**. Coyote / buffer **0.12 s**. Release Space cuts rise. Mid-air double jump. Keep mesh squash (ADR-003). World gravity stays **−22**. Detail **§1.11**. |
| Staging | High follow cam + one focal bright (sun, hit flash, hostile glint) |
| Sound | Whoosh / contact / land / step give weight. Silent apex = fail |

Uplift order and host acceptance live in the principles doc. Do not copy those tables here.

### 1.11 Hetman tactile locomotion

> Runtime: `StylizedLocomotionController.ts`, `ClaySpringRig.ts`, `proceduralMotion.ts`. Tunables: `CONFIG.player.tactile`. Collider stays upright and scale-locked; squash lives on `visualRoot` (ADR-003).

Ground travel ramps to walk/sprint in **0.08 s** and brakes to a stop in **0.10 s**. Mixer `timeScale` follows actual speed. A reverse input (normalized velocity · desired dir **< −0.5**) cuts XZ velocity, dips `visualRoot` for two frames, and kicks dust.

**Dust says what the feet did.** Every puff comes from one pool (`feel/dustPool.ts`) and every burst is a `groundBurst` event with a force from `COMBAT_TUNING.juice.ground`:

| Force | When | Shape |
| --- | --- | --- |
| `jump`, `launch`, `slam` | Leaving or hitting the ground | Ring |
| `airHop`, `airDash` | Second jump, air dash | Pale cloud ring / fan, no ground dust |
| `sprint` | Once per sprint, at speed-up | Narrow fan backward |
| `dash`, `wake` | Ground dash start / during it | Fan backward / off both sides, crimson accent |
| `skid` | Stopping from a sprint, pivot, dash end | Fan ahead of the feet |
| `stomp` | Heavy saber strike opens on the ground | Half ring from the front foot |
| `drag`, `thud` | Launched enemy slides / lands | Trail by distance / ring by fall speed (`juice.body`) |

On the strip, puffs take the painted ground colour; tall cover also throws leaves and the river throws droplets (`sampleDustGround`). Flat pads use `juice.dust.color`. Footsteps stay small on purpose. `prefers-reduced-motion` turns all of it off.

Jump keeps the KayKit suite. Coyote **0.12 s** after walk-off. Buffer **0.12 s**. Releasing Space while rising multiplies upward vy by **0.45**. Descent gravity is **1.7×** rise. One mid-air hop (`doubleJumpVelocity` **7.2**) with a visualRoot forward flip. Land squash scales with impact speed and recovers on an under-damped spring.

Ground dash stays §1.7 (**0.40 s** `Dodge_*`). Once per air, double-tap Shift fires a **180 ms** air-dodge at **18 m/s**, holds vertical velocity, stretches the mesh, then **60 ms** brake.

After `mixer.update`, `ClaySpringRig` leads chest/head into the move dir, springs the head on launch/land, and splays arms while falling. Combo melee offsets win while a swing is live.

Feedback events: `footstep`, `pivotTurn`, `jump`, `land` (`impactSpeed`), `dashStart`.

---

