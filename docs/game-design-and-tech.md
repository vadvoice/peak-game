# Volya — Design & Tech Analysis

> Status: **Starting squad roles (2026-12-20)** — mix fighter / fighter / archer / mage; CombatRanged for squad; Hetman stays melee. Form Up living flock; Hold = fighters front+brace, ranged rear shoot; Charge = fighters close, ranged stop at fire range. Streaming / W1 deferred.  
> Visual lock: [art-direction-brief.md](./art/art-direction-brief.md) (stylized 3D · warm autumn amber · squat/large-head).  
> Stack lock: [ADR-001-tech-stack.md](./decisions/ADR-001-tech-stack.md) (three.js r187 + Rapier + Vite/TS).  
> Repo constraint: browser product under `apps/game/` ([ADR-000-layout.md](./decisions/ADR-000-layout.md)).  
> Play feel (internal): [ADR-002-play-feel-reference.md](./decisions/ADR-002-play-feel-reference.md) · squad capture `refs/inspiration/play/play-ref-final-battle.mp4` (gitignored) · action juice **§1.6** · dash **§1.7** · loot chest **§1.8** · animation principles **§1.10**.

---

## 0. Workspace Snapshot

| Item | State |
| --- | --- |
| Runnable app | `apps/game/` (`@peak/game`) — `pnpm --filter @peak/game dev` (three 0.187.0 + Rapier 0.21.0) |
| Design truth | `docs/`, art brief locked, art + local play refs in `refs/` (see ADR-002) |
| Fonts | **Arsenal SC** primary, **Monomakh** accents (`refs/fonts/`, OFL) — English HUD for now |
| Agent skills | Router + `threejs-*`, `prototype-fast`, `game-docs`, art/UI/audio |
| Stack ADR | **Accepted** — three.js **0.187.0** + Rapier **0.21.0** |
| Target platform | **Browser** (desktop-first, modern WebGL2) |
| Party cap | **10 total including Hetman** — 1 Hetman + **≤9 Kozaks** (`CONFIG.party.maxIncludingHetman`) |
| Test-arena enemy cap | **≤25 concurrent skinned/animated combatants** (hostiles + allies + Hetman); spawn extras in **waves** — never flash-spawn above cap |

---

## 1. Squad Arcade Deconstruction (→ Kozak)

### 1.1 Core loop (commander-in-the-fray)

The target feel is **commander-in-the-fray**: you are a third-person fighter *and* a real-time squad officer. The pleasure is not pause-and-order RTS; it is **fighting while barking short orders**.

| Pillar | Squad arcade pattern | Kozak adaptation |
| --- | --- | --- |
| Player body | Leader fights on the line | **Hetman** with saber + pistol, always on the field |
| Squad control | Quick Follow / Hold / Charge / Formation | Same verbs + **Volley**, **Tabor cover**, **Flank** |
| Physics feel | Arcade melee: shove, knockback, shield deflection | Same impulses; **pavise/wagon** and **pike/saber line** instead of Roman testudo |
| Economy | Capture → gold → recruit mid-fight | Capture **kurin / camp / banner**; gold → hire Kozaks / upgrade gear |
| Fantasy | Roman shield discipline | Zaporozhian Sich swagger: speed, volleys, cunning, folk mysticism |

### 1.2 Commander-in-the-Fray loop (target feel)

```text
Fight (melee/pistol) ⇄ Bark order (1–2 keys / radial) ⇄ Squad executes formation
        ↑________________ resource tick from held points ________________↑
```

**Order set (Stage 2+, designed now):**

| Order | Input intent | Squad behavior |
| --- | --- | --- |
| *(none)* | Default | Loose slow catch-up when far; no combat seek |
| Form Up (`1`) | Form up | Living host flock — hear→ack, tempo match, never freeze idle (toggle / Esc clears) |
| Hold (`2`) | Defensive | Drifting arc with Hetman; fighters front + brace; archer/mage rear shoot; fight in range only |
| Charge (`3`) | Aggression | Staggered hear→ack→`Dodge_Forward`→combat jog; fighters close to melee; ranged stop at fire range |
| Volley | Ranged | Striltsi stop, fire, then reload (Hetman may still move) |
| Tabor | Cover | Move to wagon/pavise props; use as mobile hard cover |
| Horn / Bulava | Buff | Short morale/speed aura (Hetman ability, not permanent) |

### 1.3 Stylized physics & formations

- **Arcade, not sim:** exaggerated knockback, short stun, readable hit pauses; no full military simulation.
- **Collision language:** capsules + impulse vectors; shields/pavises as **block volumes** that deflect projectiles on facing.
- **Formation language (slots):** each unit owns a local offset in Hetman space (or Hold marker). Steering fills slots; combat may temporarily abandon them.
- **Kozak substitutes for testudo:**
  - **Interlocking saber/pike line** — Hold: dense front, reduced flank speed.
  - **Tabor / pavise** — movable cover props; Volley safer behind them.
  - **Coordinated musket volley** — burst damage + smoke VFX + self-knockback/aim delay.

### 1.4 World & session flow (product shape)

Not a single closed arena forever — an **open stylized map** of old Ukrainian villages and nature corridors:

1. Explore villages / steppe / wood edges (beauty + fog + plants; vibe over cartography accuracy).
2. Hire Kozaks at village hubs until party hits **10** (including Hetman).
3. Enter skirmishes / assaults (arcade squad fights with barked orders).
4. Optional mid-fight capture/gold loops inside battle instances (Stage 3+).
5. Return to map; reinforce / swap roster at villages.

**Non-goals:** 100% historical kit; pause-RTS; giant 50+ ally armies; photoreal open-world density in browser.

### 1.5 Play capture deconstruction (`play-ref-final-battle.mp4`)

> Derived from local study per [ADR-002](./decisions/ADR-002-play-feel-reference.md). Do not name third-party titles in shipped/marketing copy.

Observed (~68s vertical gameplay capture):

#### Camera

| Trait | Observation | Peak rule |
| --- | --- | --- |
| Rig | High third-person follow, behind & slightly above, looking **down** into the fray | Custom follow cam — **not** free OrbitControls as gameplay cam |
| Framing | Player sits in **lower third**; squad fills mid; objective/enemies ahead | Keep Hetman readable + show ≤10 allies |
| Yaw | Camera stays behind facing / combat direction | Mouse/stick orbits yaw/pitch with clamps; recenters behind on move |
| Zoom | Fairly tight during melee | Limited zoom range so formations stay readable |
| Death | Camera tips down onto fallen body; “YOU ARE DEAD / PRESS SPACE TO RESPAWN” | **Squad continuity:** if Hetman HP = 0 but **≥1 Kozak alive**, **command-transfer** — camera + input hop to nearest survivor (**no** Leadership aura) or a short **rally timer** (~3 s) before wipe; full **game over** only when **entire squad** is dead. Solo/test stub may still use soft respawn until transfer ships (Stage 2c+) |
| Jump | Player can leave ground (confirmed for Peak) | Stage 1 includes jump + Rapier grounded check |

#### Group movement

| Trait | Observation | Peak rule |
| --- | --- | --- |
| Follow | Allies pack **tight** behind/beside commander like one organism | Form Up = living flock (`formWalk` / `formMinKeepSpeed`); irregular spacing; **no jump-sync** with Hetman |
| Formation | Shield wall / overhead shields in approach; breaks into melee scrum | Hold = fighters front+brace, ranged rear shoot; Charge = fighters close, ranged stop at fire range |
| Scale | ~handful to ~dozen allies on screen | Cap **10** total — browser- and readability-friendly |
| Leader ID | Red crest/cape pops from identical squad | Hetman needs a strong silhouette accent (plume/hat/glow sash) |

#### HUD / feedback (adapt, don’t clone)

- Top: match timer + capture letters A–F (team colors).
- Bottom-left: thick HP bar + **`current/max`** and small regen tick (`+0.20`).
- Bottom-center: WoW-style action tray — orders (1/2/3), saber (F), dash (double-tap Shift), horn (R), interact (E); key badges + press flash; dash/horn cooldown sweeps. Icons: shipped SVGs in `apps/game/public/ui/icons/` (no UI kit in refs yet).
- Center toasts: e.g. **“HORN IS ON COOLDOWN.”**, level-up bursts.
- Hit juice: big stylized color splats (team-tinted), not gore sim — choreography per **§1.6**.
- Peak: same information hierarchy; body/labels in **Arsenal SC**; short accent toasts/titles in **Monomakh**; English strings first.

#### Audio / orders (adapt)

- Constant **bark cadence** — short shouted orders / cadence counts under combat (capture mis-heard numbers; intent = rhythmic VO, not silence).
- Charge energy lines (“Let’s go…”).
- Ability gated by cooldown toast + likely horn SFX.
- Peak: English placeholder barks (`Follow!`, `Hold the line!`, `Charge!`, `Volley!`, `Horn!`) + punchy melee/musket/impact SFX; Ukrainian VO later without changing hook timing.

#### Movement basis (locked from feel)

**Camera-relative WASD:** W walks into camera-forward projected on XZ; character yaw eases toward move vector; camera follows behind. Matches “push into the gate with the host.”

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

**Main-hero melee (locked):** 1H (default sword / bronze saber / light bronze) plays a KayKit combo graph (`CONFIG.combat.meleeCycle.hero1hSteps` + `comboGraph`). No-stick mash always follows the default spine named by `lightChain`: `Melee_1H_Attack_Slice_Horizontal` → edge link → `Melee_2H_Attack_Spinning` → link → `Melee_1H_Attack_Jump_Chop`. Stick does not change the opener. After jump-chop recover the hero plays visual-only `stab1h` settle (`finisherSettleClip`) — no 4th hit. Stick sampled at the buffered F / LMB press must clear deadzone **0.35** and hold **80 ms**. Held stick flavors the from→to link clip, shuffle, and upcoming beat travel (±25%); it does not replace the string with a single direction move. Rare inserts, max one per string: left after beat 1 or 2 plays `sliceD` then rejoins; forward after beat 2 plays `kick` once then rejoins the finisher. Each chain step is two clips: a damage beat from `t=0`, then a **140–200 ms** link (visual + shuffle, no damage, no smear). Link priority is melee carry, then truncated `Dodge_*`, then `Melee_Block` / `blockHit` on back. Each from→to+stick edge has its own link row. KayKit Medium has no 1H spin; the spin beat reuses the 360° 2H spin until an authored 1H clip exists. Hired Rogues keep `oneHandSteps`. 2H (bronze axe) stays random `twoHandSteps`, no immediate repeat. `Jump_Chop` stays on the grounded plant: the mesh hops in the clip, the capsule does not take jump velocity, and the hit window is the landing chop. The opener plants (`plantMs` **80**); chain / link commits do not re-plant. Active step is facing × `stepDistanceM` plus right × `stepLateralM`, scaled by stick and clamped inside `saberRange` **2.2 m**. Combo progress is `action.time / clipRecoverAt`. Buffer opens at **0.35**. After active ends, a buffered press enters the link immediately — recover **0.55** is no longer the chain gate. Chain fade `chainFadeSec` **0.10 s**. Finisher does not chain. Loco / dash may interrupt recover after **0.65** with `locoFadeSec` **0.08**; a live link finishes. Buffer **220 ms**. String cap **4** damage beats. Idle **1 s** or settle resets to the opener. Yaw locks on damage; the link may aim-assist. Input **F / LMB**. Starting fighters use `fighterMeleeSteps`; hired Rogues keep the 1H pool (`jumpChop` is `playFull`). Archer/mage point-blank `punch`. Runtime: `player/melee.ts` + `player/comboAnimator.ts` + `combat/strikeClock.ts`.

Minimum Stage 2 acceptance for shove/saber stub: **impact core** row (knockback already exists + hitstop + flash + directional shake + one splat).

MeleeHit juice add-ons (fight-tips.mp4 clash study): **sparks + expanding ring** on Hetman connect; enemy windup **weapon-tip glint** (`COMBAT_TUNING.telegraph`); layered ting/clang SFX over impact.

#### fight-tips reference — measured melee rhythm

Local clip: `refs/inspiration/play/fight_tips.mp4` (see [play references README](../refs/inspiration/play/README.md); gitignored). ~31s vertical reel: hook demo, then **five on-screen swipe steps**, then masked slash polish. Teaches **contrasting speeds** per strike — not constant motion.

**Macro beat (four phases)**

| Phase | Player read | Ref technique | Peak implementation |
| --- | --- | --- | --- |
| Anticipation | “Loading the blow” | Lean away; weapon opposite strike dir; optional hold | Main hero: plant + `playFull` coil inside the active pool step `windupMs`; enemies: planted string coil + weapon-tip glint |
| Release | “It snapped” | Sparse keyframes mid-arc (fastest tip spacing) | Step `activeMs` + `stepDistanceM` ease-out; hero strike smear only, no ground sector |
| Impact | “It connected” | Hit-stop + shake + flash + sparks on same beat | Impact core: `juice.hitstop*Ms`, flash, shake, knockback, ting/clang; combo local mixer freeze **40 / 65 ms**; sparks/ring **after** core frame |
| Recovery | “Committed” | Overshoot, slow return to guard | Step `recoverMs` if no buffer; a buffered 1H press after active enters the edge link, then the next spine coil; finisher waits recover then stab settle; idle `resetSec` (1 s) resets the chain |

Hetman 1H timings live in `CONFIG.combat.meleeCycle.hero1hSteps[]` (spine rows also named by `lightChain[]`); 2H timings live in `twoHandSteps[]` (windup **220–280 ms**, except 2H `spin2h` **390 ms** so the long clip stays ≤ 3×; recover follows each clip’s `clipRecoverAt`). No short global `saberCooldown` — animation lock is the gate. Mash cannot overlap windup / active. After active, a buffered 1H press enters the link (`cancelAt` marks link entry); 1 s idle resets the 1H graph and the 2H last-clip lock.

**Enemy tell:** each string beat coils from `t=0`; a weapon-tip glint swells from 30% to 70% of that step’s `windupMs` (opener **260–400 ms**) and holds until the strike. Reaction window is the full wind-up.

**Swipe VFX (runtime)**

Hero strike window draws a warm blade-tip smear from grip/tip samples. No gold ground sector. Whoosh on `swing` and hit juice/SFX stay. Hostile tell is the coil + weapon-tip glint. The ground life ring stays HP.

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
| Burst | Clip travel / apex at ~real `Dodge_*` speed (**0.40 s** verb); stretch along dash axis | Afterimages (3–5 ghosts, fade) | Look-at **leads** along dash dir | **Whoosh** at go | High speed, **ease-out** (not constant); ~**4.5 m** attempted |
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

- **Squash/stretch:** scale the **visual mesh only** (not the Rapier capsule). Multiply from **rest scale** after `fitHeight*` (see [ADR-003](./decisions/ADR-003-visual-scale-juice.md)) — never assign `scale.set(1 + ε, …)` on a fitted root. Burst: stretch `1 + 0.18` along dash XZ, squash `1 - 0.12` on Y; wind-up inverts for `windupMs`; recover plants a lighter squash; always `copy(rest)` when the dash ends.
- **Afterimages:** every ~40 ms while bursting, copy world matrix onto the next pooled ghost (unlit, ~0.35 alpha, no shadow). Fade 120–180 ms. **3–5** active. `skipCameraCollision` on ghosts.
- **Speed lines:** 4–8 thin quads in **camera** space, aligned to dash dir projected to view; life = burst. Skip if reduced motion.
- **Dust:** reuse `juice.emitSmokePuff` at feet on **commit** and **stop** (kick at start, puff/skid at stop).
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

### 1.8 Loot box reveal (iron chest)

> Complements **§1.6 `RewardReveal`** (scripted payout). This section is the **interact-open** verb: player opens a tagged **iron loot chest**; contents **eject to the floor** for a second **`E` pick**.

#### Purpose & boundaries

| Verb | Trigger | Outcome | Doc |
| --- | --- | --- | --- |
| `RewardReveal` | Script (hire toast, banner payout) | Fixed reward | §1.6 |
| **`LootBoxReveal`** | **`E`** on closed metal chest | Authored `gold` \| `weapon_light` \| `weapon_heavy` → floor pickup | **§1.8** |
| Floor pick | **`E`** on dropped gold/weapon | Consume gold toast **or** equip + drop previous primary | **§1.8** |
| Prop break | Saber / Charge | Collider off, shards | §4.8c |

- **Hero prop:** Quaternius **iron-banded chest** `Chest_Iron.gltf` (kit `Chest_Wood` + metal trim). Clips: `Chest_Open` / `Chest_Opened` / `Chest_Close` / `Chest_Closed`. Not lidless `Crate_Metal`.
- **Layout:** three chests in a **straight row** parallel to the path on the **east verge** (`CONFIG.loot.chests`), shared `rotY`, **~0.35 m** gap (`rowGapM`), clear of path fence/clutter colliders.
- **Not** smashable verge `Crate_Wooden`. Loot chests = fixed `PROP`, `prop-loot-chest-iron`, `destructible: false`.

#### Shared open — RewardReveal phases (runtime ms)

Budget **`openDurationSec` ≈ 2.4 s**. Phases are fractions in `CONFIG.loot.phaseEnds`.

| Phase | ~ms @ 2.4 s | Channels |
| --- | --- | --- |
| 1 Wobble + squash | 0–400 | ADR-003 scale + accelerating metal rattle |
| 2 Stretch | 400–650 | Y stretch settle to rest |
| 3 Slam | 650–900 | Ground squash + soft trauma |
| 4 Lid + light | 900–1400 | `Chest_Open` → hold; cavity warm emissive (stronger for gold); shake once |
| 5 Shockwave | 1400–1700 | Pooled ground ring |
| 6–7 Burst + dust | 1700–2400 | Sparks intensity by outcome; smoke; **eject** pickup on arc |

**Eject:** after lid peak, spawn floor pickup ~`ejectDistanceM` in front of chest; ease-out arc over `ejectDurationSec` (~0.45 s). **No auto-equip.**

**Accessibility:** `prefers-reduced-motion` — skip squash/shake/stars; snap to opened + spawn pickup at rest.

#### Outcomes

| Outcome | Floor mesh | After eject | On `E` pick |
| --- | --- | --- | --- |
| **gold** | `Coin_Pile` | Warm glow / ring | Toast “Gold!” + SFX; consume (no inventory) |
| **weapon_light** | `Sword_Bronze` | Medium pulse | Equip light loadout; **drop previous primary** at feet |
| **weapon_heavy** | `Axe_Bronze` | Stronger pulse | Equip heavy; drop previous primary |

| Type | Mesh | Combat |
| --- | --- | --- |
| Light | `Sword_Bronze.gltf` | damage 0.85 · duration 0.9 |
| Heavy | `Axe_Bronze.gltf` | damage 1.35 · duration 1.2 |
| Default | KayKit `sword_1handed.gltf` | 1.0 / 1.0 |

#### Interact world prompt

Nearest **`E` target** in range (closed chest, floor pickup, hireable villager) gets a **screen-projected gold E chip** above the object (Helldivers-style). Priority: **pickup → closed chest → villager**. Action bar interact slot enables in parallel; no proximity toast. Implementation: [interact-prompt-rules.md](./interact-prompt-rules.md).

#### Assets (ship)

| ID | Path | Role |
| --- | --- | --- |
| `shipped-loot-chest-iron` | `models/props/Chest_Iron.gltf` | Interact prop + open clips |
| `shipped-coin-pile` | `models/props/Coin_Pile.gltf` | Gold floor pickup |
| `shipped-sword-bronze` | `models/weapons/Sword_Bronze.gltf` | Light weapon |
| `shipped-axe-bronze` | `models/weapons/Axe_Bronze.gltf` | Heavy weapon |

#### Data hook

```ts
type LootBoxOutcome = 'gold' | 'weapon_light' | 'weapon_heavy';
```

#### Open questions (loot)

- [ASSUMPTION] Re-export `Chest_Legendary.gltf` when kit provides it.
- [ASSUMPTION] One open at a time; gold has no economy ledger yet.
- Equipment (shield/hat) deferred.

### 1.9 Title shell + critical-path preload

> In-app start screen (same Vite URL). Not a separate marketing site. Pause/settings deferred.

**Screen stack:** `title` → `playing` (death overlay stays under playing). Title mounts before heavy awaits so brand paints early.

**Engage:** DOM chrome — Monomakh **Volya**, Arsenal tagline (*Muster the brotherhood. Seek the reason. Deliver justice.*) + **Play**, full-bleed campfire key art (`public/ui/title/campfire-hetman.webp`), OG still `og-volya.webp`, favicon mark. Play disabled until critical path finishes; click (or Enter/Space) unlocks Web Audio and enters play.

**Critical path (gates Play):** renderer/lights/atmosphere → Rapier → strip midground **without** nature kit + edge cliffs → hire hub + loot → character clips → village hireables + Hetman + squad + hostiles + banner.

**Background (after Play):** nature kit trees/rocks, perimeter edge cliffs, ambient hub NPCs, fauna. Shared `loadGltf` URL cache so strip/hub do not double-fetch.

**Art:** Title still = quiet campfire rest tableau (dignified Kozak kit, warm amber). Typography/mood per art brief. No third-party game names in UI or committed prompts.

**Motion (CSS polish):** Slow Ken Burns drift on the still (`titleWatchDrift`, hearth-centered origin); hearth-zone embers + soft coal glow from the plate fire pocket. No WebGL on title. `prefers-reduced-motion` → static plate, embers off.

### Intensity tiers

| Tier | Examples | Hitstop (60 Hz) | Shake amp | Trail / particles |
| --- | --- | --- | --- | --- |
| Light | Shove, light saber graze | 0–2 frames | None–tiny | Optional small splat |
| Medium | Saber connect, knife hit | 3–4 frames | Short, inside stop | Sparks |
| Heavy | Pistol stagger, musket single | 4–5 frames | Medium | Smoke + flash |
| Ultimate | War-horn, rare chest | 5–8 frames + charge hold | Strong once | Full layered sequence |

#### Peak art / audio

- **Splats / flashes:** Stylized team colors (§1.5), not realistic gore; flash target warm cream or team tint ≤8 frames.
- **VFX palette:** Warm amber highlights, cool grey smoke; spell charms may add theatrical purple-green accents for Kharakternyk only.
- **SFX:** Punchy impacts under bark cadence; reward rattle accelerates like chest step 1; pistol/musket report **after** muzzle flash frame.
- **Fonts:** Toasts/titles Monomakh; numeric HP/damage Arsenal SC.

#### Rendering & shader budget (browser locks)

Combat juice must not allocate GPU programs or lights mid-fight.

| Rule | Requirement |
| --- | --- |
| Lights | **Ban** runtime `PointLight` / `SpotLight` spawn during musket volleys, melee hits, or charms. Combat reads use **pre-baked** emissive flashes, pooled billboards, and the single key sun + hemisphere fill (§3.4). |
| Materials | **Ban** `new Material()` / per-hit material clones in the hot path. Reuse shared materials; per-instance state = uniforms, vertex colors, or emissive pulses on existing `MeshStandardMaterial` slots. |
| Shaders | **Warm-up** all combat VFX + character materials once at boot: `renderer.compile(scene, camera)` (and/or per-mesh `compileAsync`) before the first swing or volley. |
| Particles | Splats, sparks, rings, swing trails, muzzle smoke = **pooled** meshes/sprites; no `Scene.add` per shot. |
| Skinned units | Budget **active animated** units (allies + hostiles + Hetman) separately from static props; see **entity frame budget** below. |

#### Entity & frame budgets (sandbox lock)

| Budget | Lock |
| --- | --- |
| Party | **1 Hetman + up to 9 Kozaks** = **10** bodies max (`partyHireableMax()` = 9). |
| Test arena hostiles | **≤20–25 concurrent** animated hostiles on screen; additional spawns use **waves** (despawn/recycle corpses before the next wave). |
| Corpses | On kill: **disable Rapier collider immediately**; play knockback/fall; **sink + fade**; recycle to pool after **2.5–3.5 s** so active AI/anim lists stay short. |
| Physics step | `world.step()` runs at **fixed rate** every frame unless the whole app is paused — combat freeze must not skip Rapier globally (see hit-stop). |

#### Implementation hooks

Shipped: `feel/juice.ts`, `@peak/game-config` `CONFIG.juice` / `CONFIG.combat`.

- Central combat events → `emitImpact`, SFX; no per-frame allocations in the fixed step where avoidable.
- **Hit-stop (multiplayer-safe):** **40–60 ms** (tiered per §1.6) applies **only to attacker + target** — animation mixer `dt = 0`, optional local velocity hold on those bodies. **Never** stall global `world.step()` or the full render loop; remote peers must not feel a tab-wide freeze. Global juice `tickHitstop` may gate **player-involved** presentation only; physics and non-participants keep stepping.
- **VFX:** pooled planes/meshes; shader variants compiled at boot.
- **Camera:** shake on follow rig only; clamp so §1.5 framing recovers within one beat.

Tunable numbers live in `@peak/game-config` (`CONFIG.juice` / `CONFIG.combat` — shipped Stage 2b):

```ts
juice: {
  hitstopMediumMs: 50,
  shakeMeleeAmp: 0.12,
  splatLifeMs: 220,
  postCoreVfxDelayMs: 34,
}
```

#### Stage linkage

| Stage | Juice expectation |
| --- | --- |
| 1 (done) | Knockback impulse only; doc baseline for what’s missing |
| 2 | Order `UIToast` stagger for horn CD |
| 2b | `MeleeHit` impact core on saber (hitstop + flash + splat + shake) |
| 2c | Whoosh/hit SFX; hurt vignette; win toast; player-involved hitstop; post-core sparks/ring |
| 3+ | `RewardReveal` on capture/hire; `RangedHit` / `AbilityCast` as roster verbs land |
| **4.10 sandbox** | `LootBoxReveal` — three iron chests (gold / light / heavy); floor pick + drop-swap + world E prompt |

### 1.10 Animation principles

> Canon: [animation-principles.md](./art/animation-principles.md). Clip names stay in the KayKit matrices. This section only locks the quality bar.

Cheap character motion is a pile of safest defaults: instant speed, linear blends, skipped pull-back, cut recover, even light, silent contacts. Directed motion uses the **same KayKit clips**. Decide movement, light, camera, and sound **before** wiring a verb.

| Lock | Rule |
| --- | --- |
| Order | Movement first. Juice (§1.6) and lighting do not rescue a linear gait |
| Speed | Ally ground travel eases in and out (`allyAccel` / `allyBrake`). Hero walk/sprint ramps in `CONFIG.player.tactile` (`accelSec` **0.08** / `brakeSec` **0.10**). One steady m/s is the cheap tell. Dash already ease-outs (§1.7) |
| Gait | Walk/run/strafe keep stride phase across blends; mixer `timeScale` follows actual speed. Allies use body-relative loco on Hold/Form |
| Locomotion sequence | Outgoing stride **finishes** or **phase-sync** crossfades before the next walk/run/strafe/back/idle sequence — no mid-cycle clip restart while the capsule slides (**anti-ice**; detail in [animation-principles.md](./art/animation-principles.md)) |
| Anticipation | Hero plants and plays the authored coil inside `meleeCycle.windupMs`. Allies plant (`allyPlantMs`) when nearly stopped in melee range and `playFull`; moving fight stays `playUpper`. Hostiles plant and `playFull` a longer string coil |
| Follow-through | Hero recover plays through `clipRecoverAt`. Mash lock stays on the gameplay phase. Capsule stays planted for the verb |
| Jump | Shipped suite: plant **100 ms** → `Jump_Start` → `Jump_Idle` → `Jump_Land` (**180 ms** recover). Hop `jumpVelocity` **7.6**, rise gravity **−18**, fall **1.7×**. Coyote / buffer **0.12 s**. Release Space cuts rise. Mid-air double jump. Keep mesh squash (ADR-003). World gravity stays **−22**. Detail **§1.11**. |
| Staging | High follow cam + one focal bright (sun, hit flash, hostile glint) |
| Sound | Whoosh / contact / land / step give weight. Silent apex = fail |

Uplift order and host acceptance live in the principles doc. Do not copy those tables here.

### 1.11 Hetman tactile locomotion

> Runtime: `StylizedLocomotionController.ts`, `ClaySpringRig.ts`, `proceduralMotion.ts`. Tunables: `CONFIG.player.tactile`. Collider stays upright and scale-locked; squash lives on `visualRoot` (ADR-003).

Ground travel ramps to walk/sprint in **0.08 s** and brakes to a stop in **0.10 s**. Mixer `timeScale` follows actual speed. A reverse input (normalized velocity · desired dir **< −0.5**) cuts XZ velocity, dips `visualRoot` for two frames, and kicks dust.

Jump keeps the KayKit suite. Coyote **0.12 s** after walk-off. Buffer **0.12 s**. Releasing Space while rising multiplies upward vy by **0.45**. Descent gravity is **1.7×** rise. One mid-air hop (`doubleJumpVelocity` **7.2**) with a visualRoot forward flip. Land squash scales with impact speed and recovers on an under-damped spring.

Ground dash stays §1.7 (**0.40 s** `Dodge_*`). Once per air, double-tap Shift fires a **180 ms** air-dodge at **18 m/s**, holds vertical velocity, stretches the mesh, then **60 ms** brake.

After `mixer.update`, `ClaySpringRig` leads chest/head into the move dir, springs the head on launch/land, and splays arms while falling. Combo melee offsets win while a swing is live.

Feedback events: `footstep`, `pivotTurn`, `jump`, `land` (`impactSpeed`), `dashStart`.

---

## 2. Kozak Roster & Short Lore (5 roles)

Tone: fun arcade-tactical, squat chunky silhouettes, warm autumn Sich fantasy — not a textbook.

### 2.1 Hetman (Player Leader)

| Field | Spec |
| --- | --- |
| Fantasy | Charismatic front-line otaman; fights with the host |
| Kit | Curved saber (primary), flint pistol (alt-fire / interrupt) |
| Role | DPS + command hub |
| Arcade rules | Medium HP; saber combos with knockback; pistol slow, high stagger; **Leadership aura** (+move / +morale radius); **War-horn / bulava** = short squad buff CD |
| Commands | Issues all squad orders; aura fades if downed (future) |

### 2.2 Regular Kozak Warrior

| Field | Spec |
| --- | --- |
| Fantasy | Backbone of the Sich — loud, cheap, brave |
| Kit | Shablya + light buckler *or* short pike variant |
| Role | Frontline melee filler |
| Arcade rules | Fast, low–mid HP, low cost; good vs infantry; weak to focused musket fire |
| Formation | Fills Follow/Charge front slots |

### 2.3 Musketeer (Striltsi / Pishchalnyky)

| Field | Spec |
| --- | --- |
| Fantasy | Gunpowder punch with theatrical smoke |
| Kit | Matchlock / pishchal |
| Role | Burst ranged |
| Arcade rules | High burst, **long reload**, loud muzzle blast + smoke; light knockback on fire; shredded in melee unless behind Tabor/Hold line |
| Formation | Back ranks on Hold/Volley |

### 2.4 Plastun (Scouts / Skirmishers)

| Field | Spec |
| --- | --- |
| Fantasy | Silent grass-walkers; eyes of the host |
| Kit | Light blade + throwing knives / short bow (pick one in Stage 2) |
| Role | Flank, harass, vision |
| Arcade rules | Highest move speed; **ambush bonus** (first hit from behind / out of combat); low HP; weak in frontal slugfests |
| Formation | Loose wing slots; can ignore dense Hold |

### 2.5 Kharakternyk (Mystic Warrior-Sorcerer)

| Field | Spec |
| --- | --- |
| Fantasy | Folk-legend Sich warrior — martial + theatrical “charms” |
| Kit | Staff-saber hybrid *or* dual blades + charm tokens |
| Role | Utility elite |
| Arcade rules (pick 1–2 active, keep readable) | **Bullet-ward** (short projectile deflection aura); **Fear shout** (morale shockwave, brief enemy flee/slow); **Ghost step** (short untargetable dash). Cooldowns long; no instant wipes |
| Formation | Near Hetman or mid line; not a zerg summoner |

### 2.6 Early balance sketch (tunable)

| Unit | Cost | Speed | Melee | Ranged | Survivability |
| --- | --- | --- | --- | --- | --- |
| Hetman | — | Med | High | Low | Med+aura |
| Kozak | Low | High | Med | — | Med |
| Strilets | Med | Low | Low | High burst | Low |
| Plastun | Med | Very high | Low–Med | Low harass | Low |
| Kharakternyk | High | Med | Med | Utility | Med |

---

## 3. Tech Stack & Tool Evaluation (Context7-backed)

### 3.1 Engine options vs this repo

| Option | Fit for browser + stylized 3D + 30–80 units | Verdict |
| --- | --- | --- |
| **Three.js + Vite + TS** | Native browser 3D; skills already installed (`threejs-scene-setup`, `gltf`, `materials`); full control of loop | **Recommended** |
| React Three Fiber + Rapier | Great for UI/tooling; React reconciliation can fight a dense game loop unless carefully isolated | Optional later for HUD/tools; not required for Stage 1 |
| Phaser / Pixi | Excellent 2D; wrong medium for locked stylized 3D | Reject |
| Godot 4 (web export) | Strong character/AI/physics story; heavier web payload; skills not the current focus | Backup if browser perf fails |
| Unity / Unreal | Best offline AAA tooling; **conflicts with browser-first repo architecture** | Reject unless platform decision changes |

### 3.2 Recommended stack (Stage 1 → 2)

| Layer | Choice | Why |
| --- | --- | --- |
| Language / bundler | **TypeScript + Vite** | Matches ADR-001; fast HMR |
| Renderer | **three.js** (pin to skill baseline **r187** when scaffolding) | WebGL; `InstancedMesh` for crowd; official addons |
| Physics | **`@dimforge/rapier3d-compat`** (Rapier.js WASM) | Character controller + capsules + impulses |
| Squad AI (Stage 2) | **Yuka** | NavMesh + steering (FollowPath, flocking) without Unity NavMesh |
| Input | Custom action map (keyboard + gamepad) | Keep engine-agnostic names: Move, Sprint, Jump, Orbit |
| Hosting | Deferred (Alchemy/Cloudflare candidate) | After vertical slice is fun |

**Pin rule:** write exact versions into `docs/decisions/ADR-001-tech-stack.md` before `npm create`; Context7 queries must use those pins.

### 3.3 Context7 findings (APIs to build against)

> **Binding physics / collision / nav contract:** [physics-and-navigation-rules.md](./physics-and-navigation-rules.md) (LAW vs TARGET; live `Layers` bits).

#### A) 3D character controller & third-person camera (three.js)

Verified against Context7 `/mrdoob/three.js`:

- Use `WebGLRenderer` + `renderer.setAnimationLoop(animate)` for ownership of the game loop; on resize update `camera.aspect`, `camera.updateProjectionMatrix()`, `renderer.setSize`.
- `OrbitControls` (`three/addons/controls/OrbitControls.js`) is ideal for **debug orbit**, damping via `controls.update()` each frame — **not** a complete third-person combat camera.
- Production Stage 1 camera should be **custom follow/orbit**:
  - Spring/lerp follow behind Hetman yaw.
  - Mouse/stick orbit yaw/pitch with clamps.
  - Zoom min/max.
  - **Collision:** ray/sphere cast from Hetman head to desired camera position; pull camera forward on hit (same idea as three’s capsule/ray patterns in game examples).
- Capsule-based player motion patterns exist in three examples (`capsuleIntersect` / gravity / floor normal); for Peak, prefer **Rapier** as source of truth so knockback dummies share one world.

#### B) Arcade physics (Rapier.js)

Verified against Context7 `/dimforge/rapier.js`:

- Player: `RigidBodyDesc.kinematicPositionBased()` + collider (`ColliderDesc.capsule(halfHeight, radius)`).
- Controller: `world.createCharacterController(offset)` → `enableAutostep` / `enableSnapToGround` → each tick bake gravity into desired delta → `computeColliderMovement(collider, desiredTranslationDelta)` → `setNextKinematicTranslation`.
- Push dummies: `setApplyImpulsesToDynamicBodies(true)` on the character controller; dynamic bodies use `applyImpulse(impulse, wakeUp)`.
- Stage 1 dummies: dynamic capsules/boxes on a fixed ground collider; Hetman shove applies impulse along facing.

#### C) Squad AI & group movement (Yuka — Stage 2+)

Verified against Context7 `/mugen87/yuka`:

- `NavMeshLoader` + `navMesh.findPath(from, to)` for ground pathing.
- `Vehicle` + `FollowPathBehavior` / `OnPathBehavior` for slot approach.
- Flocking: `AlignmentBehavior` + `CohesionBehavior` + `SeparationBehavior` (weight-tuned) for loose Sich “cloud” when not in strict formation.
- Sync pattern: `vehicle.setRenderComponent(mesh, sync)` copying `entity.worldMatrix` → three.js mesh (`matrixAutoUpdate = false`).

**Stage 1:** do **not** integrate Yuka yet — leave hooks (`units/`, empty `ai/`).

### 3.4 Performance budget (revised for party-of-10 + open map)

| Risk | Mitigation |
| --- | --- |
| Ally count | Hard cap **10** skinned allies (Hetman + ≤9 Kozaks); hostiles **≤20–25 animated** in test arena (waves beyond that) |
| Draw calls | Shared materials; `InstancedMesh` for grass/trees/props (three.js pattern) |
| Open map | Chunked terrain; stream/activate props by proximity; no full-world physics |
| Foliage | GPU-friendly: painted heightfield first, then instanced near cover + clumps; density LOD by distance — [ground-and-vegetation.md](./art/ground-and-vegetation.md) |
| Lighting | **One** warm directional + Sky PMREM bounce (`environmentIntensity`); Exp2 fog; post split-tone + strict bloom — [lighting-and-atmosphere.md](./art/lighting-and-atmosphere.md) |
| Shadows | Single shadow cascade / map tuned small; blob shadows under units first |
| Physics | Fixed step; sleep bodies; Hetman kinematic; dummies/enemies dynamic only when near |
| AI (Stage 2) | 10–20 Hz squad updates; render 60 |

**Target:** 60 FPS desktop Chrome with 10 stylized allies + busy mid-poly village chunk + fog/plants.

### 3.5 Open-world presentation (browser-safe “autogenerated” look)

Stage 1 uses a **hand-authored greybox strip**. Later world gen should still look “alive” without AAA tooling:

| Layer | Practice |
| --- | --- |
| Terrain | Heightfield / noise chunks + stylized mask paint and one detail tile ([ground-and-vegetation.md](./art/ground-and-vegetation.md)) |
| Biomes | Village clearing, dirt path, grass verge, pine/steppe edge |
| Plants | Ground paint carries the far grass read; instanced near cover + Kenney clumps + tree masses |
| Fog | `Scene.fog` Exp2 or linear in warm amber-grey (art brief) |
| Lights | Fixed golden-hour sun + sky bounce; warm-dark grade; hub pinpricks; forest sunbeams mid-strip |
| Villages | Modular kits (izba, fence, well, market) placed by [settlement rules](./architecture/SETTLEMENT-BUILD-RULES.md), not 1:1 maps |
| Nav | Bake/load per-chunk NavMesh for Yuka when exploration AI exists |

Player-supplied art replaces kits later; keep numeric scales in `packages/game-config/src/scale-table.json` (manifest notes point there).

**Stage 3+ regions / depth-stack / V0 vista / streaming / minimap:** see [architecture/OPEN-WORLD-REGIONS.md](./architecture/OPEN-WORLD-REGIONS.md) (owns depth-stack A–F + V0 plan on the live strip; W1+ streaming). **Procedural height / AP / path / ecology rules** for later location generators: [architecture/WORLD-GEN-CONTRACT.md](./architecture/WORLD-GEN-CONTRACT.md). **Village / fort lot grammar:** [architecture/SETTLEMENT-BUILD-RULES.md](./architecture/SETTLEMENT-BUILD-RULES.md). **Ground paint / plant LOD:** [art/ground-and-vegetation.md](./art/ground-and-vegetation.md).

#### DEFERRED (post-sandbox) — structural boundaries only

Do **not** implement in the current test chunk; keep hooks clean so later work is not blocked:

| Feature | Sandbox rule | Later |
| --- | --- | --- |
| Open-world **streaming** | Single elongated strip / one loaded chunk | W1+ per OPEN-WORLD-REGIONS |
| **Procedural** village/map layout | Hand-placed kits + rules in one arena | Chunk generators + region graph; lot grammar = [SETTLEMENT-BUILD-RULES](./architecture/SETTLEMENT-BUILD-RULES.md) |
| **Dynamic Tabor** wagons | Wagons = **static or kinematic** dressing colliders only | Moving cover + squad Tabor order |
| Multiplayer transport | Single-player loop first | [Colyseus](https://github.com/colyseus/colyseus) on future `apps/api`; server-authoritative hits; local hit-stop only — [FUTURE-MULTIPLAYER.md](./architecture/FUTURE-MULTIPLAYER.md) |

**Test-arena cover:** barrels, crates, fence posts, houses, palisade = **fixed** `RigidBodyDesc.fixed()` primitives (`Cuboid` / `Capsule`) on `Layers.PROP` / `GROUND` — no trimesh hulls, no dynamic wagon physics in sandbox.

### 3.6 Recommendation summary

**Locked: Vite + TypeScript + three.js r187 + Rapier3D (+ Yuka from Stage 2).**

---

## 4. Stage 1 Prototype Scope (Vertical Slice)

**Goal:** Prove Hetman locomotion + high follow camera + jump + arcade shove in a **warm autumn foggy greybox** that hints at village/nature (lights, fog, instanced plant placeholders).  
**Out of scope:** Squad AI, hiring UI, open-world streaming, combat damage FSM, VO, networking.

### 4.1 Requirements

| ID | Requirement |
| --- | --- |
| S1-01 | Camera-relative WASD / left stick; sprint; **jump** when grounded |
| S1-02 | Character yaw eases toward move direction on XZ |
| S1-03 | High follow camera (behind, look-down); mouse/stick orbit; pitch/zoom clamps (§1.5) |
| S1-04 | Camera collision pull-in (ray/sphere) — no wall clipping |
| S1-05 | Rapier kinematic capsule + autostep/snap + gravity |
| S1-06 | Greybox “approach path”: ground, ≥2 ramps, stakes/blocks, simple fort/gate silhouettes |
| S1-07 | Warm directional light + fog + instanced grass/plant placeholders (swap-ready) |
| S1-08 | ≥5 dynamic dummies; shove/knockback impulses |
| S1-09 | HP readout stub: **Arsenal SC** for `current/max`; optional **Monomakh** accent label — English only; bar OK |
| S1-10 | Runs via `apps/game/` Vite dev server |

### 4.2 Acceptance criteria

1. `pnpm install && pnpm --filter @peak/game dev` → playable.  
2. Sprint, jump, ramp climb without jitter.  
3. Camera matches §1.5 framing (player lower-third, look into path) and does not clip.  
4. Dummy knockback reads clearly.  
5. Scene reads “warm autumn + fog + plants” even with placeholders.  
6. Arsenal SC + Monomakh load for HP UI (fallback system font if load fails).  
7. No squad AI required to pass.

### 4.3 Proposed `apps/game/` folder structure (ready for Stage 2)

```text
apps/game/
  package.json
  index.html
  vite.config.ts
  tsconfig.json
  public/
    favicon.svg
    apple-touch-icon.png
    ui/title/campfire-hetman.webp
    ui/title/og-volya.webp
  src/
    main.ts                 # boot renderer + loop
    config.ts               # speeds, camera clamps, physics constants
    input/
      actions.ts            # Move, Sprint, Jump, Look, Zoom
    rendering/
      createRenderer.ts
      lights.ts             # warm key + soft fill (autumn)
      fog.ts
    camera/
      followCamera.ts       # high follow + orbit + collision
    player/
      hetmanController.ts   # Rapier kinematic + camera-relative move + jump
    physics/
      world.ts
      layers.ts
    world/
      buildStripChunk.ts    # strip midground dress (path / palisade / foliage)
      foliage.ts            # InstancedMesh plant placeholders
      dummies.ts
    units/                  # Stage 2 roster
    ai/                     # Stage 2 Follow slots / Yuka
    villages/               # Stage 3 hire hubs
    audio/                  # Stage 2+ barks/SFX hooks
    ui/
      hpHud.ts              # Arsenal SC current/max; Monomakh accents
      debugHud.ts
    assets/
    styles/
      main.css
```

Fonts at scaffold: `refs/fonts/Arsenal_SC/*.ttf` + `refs/fonts/Monomakh/Monomakh-Regular.ttf` → `apps/game/public/fonts/` + manifest rows.

### 4.4 Stage map

| Stage | Focus |
| --- | --- |
| 1 | Hetman move/jump + follow camera + foggy greybox + knockback + Arsenal/Monomakh HP stub |
| 2 | Tight Follow squad (≤10) + Hold/Charge + English order barks + SFX |
| **2b** | **Combat readability (still greybox)** — saber hitbox + dummy HP, §1.6 impact-core juice, KayKit idle/walk/run |
| **P0** | **Scale contract (blocking before villages)** — 1 unit = 1 m; `CONFIG.world` + `scale-table.json`; debug ruler |
| **P1** | **Dress approach strip** — continuous palisade + gate, Builder cabin/tower silhouettes, verge props, Kenney grass/tree masses; still one chunk, no hire UI |
| **2c** | **Close the skirmish loop** — hostile damage, ally melee, saber swing read, skinned guards, clear-gate objective |
| **P3** | **Identity pass** — Hetman warm-earth recolor; KayKit sword kept; punchy SFX one-shots. Procedural sash/plume later removed (rigid clip) |
| **P4 / 3a** | **Village hub + hire** — elongated strip, khutir hub (well + izbas + market/crofts), hire to `partyHireableMax()`; path hub→fort; streaming deferred |
| **M1** | **Choke-aware Follow** — Hetman trail + lateral compress + trail/file retarget (§4.8) |
| **M2** | **Obstacle micro-steer** — capsule whiskers for Follow/Hold/Charge + hostiles; throat precision (§4.8d) |
| **P1 solids** | **Solid props** — local scale-table templates → fixed `Layers.PROP` at dressing/foliage; grass none (§4.8b) |
| 3b | Chunk streaming / wider map ([OPEN-WORLD-REGIONS](./architecture/OPEN-WORLD-REGIONS.md) W1+) |
| 4 | Volley / Tabor / Kharakternyk + capture/gold skirmish rules |

### 4.4b P0 — Scale contract (1 unit = 1 m)

**Goal:** One meter language for people, props, and colliders so Stage 3 kits are not authored against dollhouse/giant proportions.

| ID | Requirement |
| --- | --- |
| P0-01 | `CONFIG.world` holds `humanHeight` / `allyHeight` / `fenceHeight` / canopy band / `rockHeight` / `doorClearance` (`metersPerUnit = 1`) |
| P0-02 | Kit natives + `runtimeScale` + gate/palisade collider half-extents in `packages/game-config/src/scale-table.json` |
| P0-03 | `fitHeight` / `placeProp` in `loadGltf.ts`; characters use `world.humanHeight` / `allyHeight` |
| P0-04 | Test-chunk fence/trees/rocks + Rapier gate colliders derived from the table (no magic `5.5` / `1.2–1.6`) |
| P0-05 | Debug scale ruler (1 m / 2 m posts + silhouette); toggle with `` ` `` |

**Acceptance:** Standing next to fence/tree/rock, proportions feel intentional; ruler posts match world meters; capsule totals ≈ human/ally heights.

### 4.4c P1 — Dress the approach strip

**Goal:** Same playable chunk as Stage 1 (then **80×80**; live strip is now **~80×160**), but a screenshot that shares DNA with `refs/inspiration/art/world.jpeg` / fort approach — continuous palisade, cabin/tower silhouettes, verge clutter, foliage masses. Still one map; no hire UI / no open-world streaming.

| ID | Requirement |
| --- | --- |
| P1-01 | Hero architecture = KayKit Medieval Builder (`house`, `watchtower`, `well`); keep Hexagon fence/gate for palisade; Quaternius only for missing props (wagon, barrels/crates) |
| P1-02 | Continuous open-gate palisade + rear wall; remove greybox stakes / bare gate-floor box (dirt path through threshold) |
| P1-03 | Path verge: sparse along-road Kenney rails near hub/fort only + Quaternius settlement clutter/wagon |
| P1-04 | Cone placeholders → instanced Kenney grass/bush clumps; 15–30 tree masses + FG rock/tree frames |
| P1-05 | Warmer amber fog/lights/tint; all new ships in `asset-manifest.json` + `scale-table.json`. Raised bank **boxes** were dropped at V0 — heightfield is the sole ground. |

**Acceptance:** “Empty” complaint dies; approach still playable (ramps, gate opening, squad); screenshot reads fort approach / autumn depth.

### 4.4d P3 — Identity pass

**Goal:** Party reads as *your* fantasy host, not a generic KayKit Adventurers demo. Still not authentic Kozak kit.

| ID | Requirement |
| --- | --- |
| P3-01 | Hetman silhouette accent — procedural crimson sash (+ plume on BearHat) shipped, then removed (rigid meshes clipped inside the skinned root) |
| P3-02 | Warm-earth material nudge on Barbarian; muted earth on Knights; keep KayKit squat heights |
| P3-03 | Keep KayKit 1H sword on `handslotr` until a curved-saber props pipeline exists |
| P3-04 | Combat / order / horn use decoded CC0 one-shots under `apps/game/public/audio/sfx/` (oscillator fallback) |

**Acceptance:** Palette is warm earth not stock kit; saber/orders no longer pure beeps. Hetman still reads from Knights via hat/earth tint at follow-cam distance.

### 4.4e P4 — Stage 3 hub (before streaming)

**Goal:** One hire clearing south of the fort on an always-loaded elongated strip; grow the party toward cap. No W1 streaming yet.

| ID | Requirement |
| --- | --- |
| P4-01 | ~80×160 strip; hub clearing = well + ~5 izbas (`house.glb`) + market/lumbermill/farm/yard dress; N wander hireable Rogue villagers (no hire ring) |
| P4-02 | `E` on nearest villager in `hub.interactRadius` promotes them while `allies.length < partyHireableMax()`; toast Hired / Party full |
| P4-03 | Dirt path continuous hub → fort gate; spawn at the south-meadow camp sit; same scale table |
| P4-04 | Streaming / WorldGraph / minimap **out of scope** (next: OPEN-WORLD-REGIONS W1) |
| P4-05 | Ambient-only life NPCs (`hub.ambientCount`) cycle forever through authored POIs: walk / blacksmith (anvil) / horseCare (wagon stand-in) / relax (bench); KayKit sit/hammer/interact clips; not hireable |
| P4-06 | Hub west crofts denser (east dropped: river bank at hub z); Kenney crops + plank rings; full UAA fauna — forest band + hub livestock; alert/return + temperament AI; atmosphere only — [fauna-behaviour-rules](fauna-behaviour-rules.md) |

**Acceptance:** Sit at camp, stand on first move/order, walk camp → maidan → mill → bank → fort; hire villagers from 4 toward 9 allies; ambient NPCs keep cycling benches/forge/wagon/walks without stealing hire outlines; scale/gate/squad still playable. Ground reads autumn paint, not ochre fill ([ground-and-vegetation](./art/ground-and-vegetation.md)). L4 buffers and the settlement generator stay future.

### 4.5 Stage 2 — Squad Follow / Orders

**Goal:** Commander-in-the-fray — default **no order** (loose slow catch-up); bark Follow / Hold / Charge; toggle active order or Esc clears back to none.

**Out of scope:** Yuka/NavMesh (optional 2e if ramps break lerp), hiring UI, Volley/Tabor, Ukrainian VO, full §1.6 saber VFX stack.

**Starting roles (2026-12-20):** mix `fighter, fighter, archer, mage` (`allyCount` 4). Follow-cam read: Knight + sword + `shield_round`, Ranger + `bow_withString`, Mage + staff. Archer range ~8; mage ~7. Hired Rogues stay sword fighters (full 1H pool; no hire class picker). Combat only on Follow / Hold / Charge. Hetman stays melee. No muskets, no `Ranged_Magic_Summon`, hero Phase B later.

#### Requirements

| ID | Requirement |
| --- | --- |
| S2-01 | Spawn `CONFIG.party.allyCount` kinematic allies (Stage 2 start = 4) on a soft orbit; ground-ray Y independent of hero jump |
| S2-02 | Default **`none`**: allies idle near hero; only slowly catch up beyond `looseLeash` at `looseMaxSpeed` — no orbit pressure, no combat seek |
| S2-03 | **Form Up** (`1`): living keep-up flock — hear→ack, jittered orbit at `keepUpComfort` ± `keepUpJitter`, `formWalk` / `formCatchUp`, floor `formMinKeepSpeed`; toggle again → `none` |
| S2-04 | **Hold** (`2`): Hetman-anchored front arc (`holdArc*` + `holdAnchorLagSec`) drifts with hero; shuffle at `holdShuffle`; fighters front + brace (`setBrace` / `Melee_Blocking`); ranged sit `holdRangedBackM` behind and shoot (no brace); fight in range only — no chase off the line |
| S2-05 | **Charge** (`3`): staggered hear→ack→`Dodge_Forward`→seek at `chargeJog` (not catch-up sprint); Hetman-leashed aggro; fighters close to melee; ranged stop at fire range; Horn = damage mult + small jog nudge; empty aggro → auto `none` |
| S2-06 | Clear: press active order again or **Esc** → `none` (no bark) |
| S2-07 | English bark toasts (Monomakh): `Form up!` / `Hold the line!` / `Charge!` |
| S2-08 | Horn (`R`): toast + cooldown; timed buff (`hornBuffMs`) grants Charge damage mult + small jog nudge (`hornChargeSpeedMult` ≤ 1.08) |
| S2-09 | Party tunables live in `@peak/game-config` (`CONFIG.party` / `CONFIG.orders`); `Layers.ALLY` |
| S2-10 | Cap growth later toward `partyHireableMax()`; do not exceed `maxIncludingMainCharacter` |
| S2-11 | Ally anim verbs per [ally-animation-matrix.md](./art/ally-animation-matrix.md) (ack + Charge dodge + fighter Hold brace/riposte + fighter melee + archer bow + mage cast). Loco: speed ramp, honest displacement, relative strafe/back on Hold/Form, sequence lock, `Idle_B` seed. Melee: strike clock + sweep; planted `playFull` |

#### Acceptance criteria

1. `pnpm --filter @peak/game dev` → spawn with no order highlighted; walk far → slow catch-up only.
2. `1` → Form Up living cloud (no idle freeze >0.3 s while ordered); `1` again or Esc → none.
3. Near hostiles, `2` → fighters on the front arc brace when settled; archer/mage sit rear and shoot; wall **drifts** when you move; fight in range without abandoning the line.
4. `3` → rear ranks delay, ack, dodge, then jog (not catch-up sprint); fighters close to melee; ranged stop at fire range; empty aggro → none.
5. Order barks + horn cooldown toast readable (Arsenal/Monomakh hierarchy).
6. Yuka not required to pass — add only if ground-seek fails on ramps/stakes.

### 4.6 Stage 2b — Combat readability (greybox skirmish)

**Goal:** Still inside the test chunk — saber hits that damage dummies, impact-core juice, and locomotion anims so the greybox feels like a skirmish, not a walking simulator.

**Out of scope:** Villages / hire / open map, Yuka, pistol, full §1.6 arc-ribbon melee stack, enemy AI / damage to Hetman, Ukrainian VO, role variety.

#### Requirements

| ID | Requirement |
| --- | --- |
| S2b-01 | F / LMB saber cone (`CONFIG.combat`) damages alive dummies + knockback; returns hit list |
| S2b-02 | Dummies have HP / death / respawn (`CONFIG.dummy`); Charge contact applies `chargeDamage` |
| S2b-03 | On saber connect: §1.6 impact core — hitstop + emissive flash + stylized splat + follow-cam shake (`CONFIG.juice`); `prefers-reduced-motion` skips shake |
| S2b-04 | Impact SFX only when at least one dummy is hit |
| S2b-05 | KayKit `Idle_A` / `Walking_B` / `Running_B` on main hero + 4 Knight allies via `AnimationMixer`; speed-driven crossfade (see `docs/art/main-hero-animation-matrix.md`, `docs/art/ally-animation-matrix.md`) |
| S2b-06 | Combat / juice / dummy tunables live in `@peak/game-config`; shipped GLBs listed in `docs/art/asset-manifest.json` |

#### Acceptance criteria

1. `pnpm --filter @peak/game dev` → F/LMB saber reduces dummy HP; knockback still reads; dead dummies grey out and respawn.
2. On hit: brief hitstop + flash + warm splat + short shake (reduced-motion: no shake).
3. Hetman (Barbarian) + 4 Knight allies play idle/walk/run matching horizontal speed on Follow/Charge.
4. Greybox reads as a skirmish loop, not a walking sim.

The live strip no longer spawns the gray practice capsules (`encounter.dummies` is empty). Saber practice on the map is the hostile Knights — see S2c-04. Live start mix is Knight / Ranger / Mage — see §4.5 starting roles.

### 4.7 Stage 2c — Close the skirmish loop (P2)

**Goal:** Fighting with the host feels dangerous and responsive — Follow into fight → Hold → Charge → saber — without the fight feeling one-directional. Still one dressed chunk (Stage 2c **80×80**; live strip **~80×160**).

**Out of scope:** Pistol, Volley, Tabor, Yuka/NavMesh, roles, capture A–F letters, ally HP/downed, horn buff, curved Hetman blade / atlas recolor (P3), §1.6 trail layers 3–5.

#### Requirements

| ID | Requirement |
| --- | --- |
| S2c-00 | Shared `Damageable` + `sweepCone` + combat event queue; saber / Charge / juice no longer hard-typed to `Dummy`; player-involved hitstop only; mixers get `dt = 0` during freeze |
| S2c-01 | Hostile melee strings (each beat windup ≥250 ms, coil + glint tell), attack tokens (≤2 on Hetman), stagger that cancels the string; Hetman HP → `hpHud.setHp`; i-frames + knockback; soft-fail death overlay + Space respawn; out-of-combat regen |
| S2c-02 | Allies fight by role on Follow / Hold (in range only) / Charge (per-ally nearest): fighters melee, archer/mage shoot then point-blank punch; KayKit hit/death parity + `squadRoles.*.maxHp`; corpse despawn frees hire slot |
| S2c-03 | KayKit weapon-class pool clip (`playFull` on the hero) + sword on `handslotr`; attack buffer; whoosh on swing vs impact on connect |
| S2c-04 | Hostile mix: shield guards / 2H brutes / rogue raiders; one ground life ring = HP; wind-up tell is coil + weapon-tip glint. Practice dummy capsules are not spawned |
| S2c-04a | **Fort duty (2026-12-20):** Before aggro, guards run `CONFIG.enemy.duty` travel/act (post, patrol, pace, skirmish, lookout, drill) with per-spawn loadouts; `alert` faces/braces (`alertLingerSec`) before chase; neighbour wake → alert; leash/disengage resumes **home post** not spawn freeze. Duty/alert unchanged; combat is melee strings + tokens — [hostile-duty-rules.md](./hostile-duty-rules.md). |
| S2c-05 | One objective: clear 6 gate guards; banner flips blue→red; objective HUD + win toast; Enter restarts |

#### Acceptance criteria

1. Host can be killed; every hit on the Hetman was telegraphed by a readable coil (≥250 ms) + glint; HP bar, death tip-down camera, and Space rise work.
2. Allies kill hostiles without the player on Follow / Hold / Charge; miss SFX ≠ hit SFX; full scrum does not stutter from global hitstop.
3. Follow into fight → Hold → Charge → saber → gate taken (banner + toast) reads as a two-sided skirmish.

Tunables: `CONFIG.enemy` / `CONFIG.encounter` / extended `CONFIG.combat` / `CONFIG.hp` / `CONFIG.juice` in `@peak/game-config`.

### 4.8 Independent hero + squad orders (was M1 formation)

**Goal:** Main hero moves freely with camera-facing directional loco. Default squad state is **no command** (loose leash). Form Up is an explicit living flock; Hold is a Hetman-anchored drifting saber-wall; Charge is a staggered hear→dodge→jog attack signal.

**Out of scope:** ally directional strafe/back clips, Yuka/NavMesh. Whiskers: §4.8d. Solid props: §4.8b. Full order table: §4.5.

#### Requirements

| ID | Requirement |
| --- | --- |
| M1-01 | Keep player↔ally (and ally↔ally) Rapier non-colliding; soft separation only |
| M1-02 | Main-hero body yaw tracks camera forward; WASD camera-relative; loco uses walk/run / `Walking_Backwards` / `Running_Strafe_*` |
| M1-03 | Default `none`: catch up only beyond `looseLeash` at `looseMaxSpeed`; Form Up = liquid jittered keep-up (`keepUp*` + `formWalk` / `formCatchUp` / `formMinKeepSpeed`) |
| M1-04 | Form Up: if path to target blocked → trail breadcrumb fallback; stuck snap near hero |
| M1-05 | Hold = drifting front arc (`holdAnchorLagSec`); Charge = hear→ack→dodge→`chargeJog`; empty Charge aggro → `none`; trail resets on reform/respawn |

#### Acceptance criteria

1. Hire to `partyHireableMax()` (9); Follow through the open gate without requiring a rear-file snake.
2. W/S/A/D at fixed camera: forward walk/run, back walk, left/right strafe; body stays camera-facing.
3. Main character never stops because of allies (collision filters unchanged).
4. Open-field Follow reads as a liquid cloud; no-command reads as idle until distance grows large.

Tunables: `CONFIG.party.loose*` / `keepUp*` / `form*` / `hold*` / `chargeJog*` / `orderReact*` / `trail*` in `@peak/game-config`.

### 4.8b Solid props — map collision (P1 follow-on)

**Goal:** Every play-ring solid sits on the heightfield at its base and blocks Hetman, allies, and hostiles, without jamming the open-gate throat or z-fighting the ground. Grass stays non-solid.

#### Requirements

| ID | Requirement |
| --- | --- |
| SP-01 | Scale-table keeps destructible HP. Box sizes come from the seated visible bounds in meters (prop scale included), not a second hand-placed layout |
| SP-02 | `mountSolid` / `solidify` at every solid place site. Upright props sit on the height sample under the support band (lowest ~12 cm of the mesh) plus ~4 cm. Long palisade, wagon, and path-verge rails use `conform`; rocks use `embed` (pitch when long, then centroid-neighborhood plant ~0.45 m + ~1 cm — not full-AABB max-lift). Keep rock heights near `world.rockHeight` (flat Kenney meshes explode XZ when over-scaled). Palisade and gate stay `Layers.GROUND`; other solids stay `Layers.PROP` |
| SP-03 | Grass/bushes/distance proxies = no collider. Rocks/crates = visible AABB; **houses** = `building` (Stone/White/Metal meshes); **market/lumbermill** = `workshop`; **hub crops** = visible + soft candy; **fences** = `rail`+cap; **wagon** = `shell`; **trees** = trunk |
| SP-04 | Hetman, allies, and hostiles already filter `GROUND \| PROP`. A hidden door mesh is omitted from the gate box so the throat stays open |
| SP-05 | Hire-hub houses, both wells, fort buildings, verge rails, and loot chests use the same helper. A new blocking kit that only calls `placeProp` is a hole |

#### Acceptance criteria

1. Palisade and verge rails stop the Hetman; the base sits on the dirt without a texture slash.
2. Rocks, trees, crates, houses, and wells block. Grass does not.
3. Hire a full party; Follow through the open gate still clear.
4. No gray practice capsules on the strip.

**Out of scope (at P1 solids ship):** micro-steer (later §4.8d), trimesh hulls, migrating the gate off `GROUND`. (Verge fence posts and barrels/crates stay destructible in §4.8c; the body is the seated mesh, HP stays on the scale-table row.)

### 4.8c Destructible wood + soft candy (D1–D3)

**Goal:** Saber / Charge / ally melee break tagged **wood** clutter — collider removed, wood-plank shards + squash anticipation, path opens. Hub yard fences/stalls/crates/benches smash the same way. Hub crops use **`visible` PROP** blockers **and** soft-candy part on saber/dash (`dirtRow` dress-only). Verge grass parts with no collider. Fort houses, wagon, palisade, rocks, wells, loot chests, fauna stay solid / non-combat. Walk/dash contact does **not** drain prop HP.

#### Requirements

| ID | Requirement |
| --- | --- |
| DP-01 | Scale-table: `destructible: true` + `hp` + `breakProfile: wood` (`fence-post` ~2, `barrel` ~3, `crate` ~4 sabers; hub fence/stall/crate/bench rows). Helper `hitsToBreakHp` documents saber math |
| DP-02 | `CONFIG.destructibles` — shard pool 24, sink ~2.5 s, despawn ~4 s, `maxBreaksPerSec` 12, `colliderScale` ~1.02, break squash ms |
| DP-03 | Intact = fixed `PROP` (visible AABB or `footprint` slab / trunk capsule); shards = dynamic `DEBRIS` (no KCC block) |
| DP-04 | Hetman + ally melee cones **and** Charge body-contact (`chargeDamage` / `chargeContactRange`) call `takeHit`; walk/dash do not |
| DP-05 | `propBreak` — wood SFX + smoke/dust + shake (no kill hitstop); non-lethal = chip SFX + wobble |
| DP-06 | Swings hit **all** neutrals in cone (nearest-first); break budget still caps shard VFX |
| DP-07 | Soft foliage (hub crops + verge grass instances) part on saber cone / dash radius — no HP, no fauna |

#### Acceptance criteria

1. Smash barrels/crates/fence during a gate fight; walk through broken spots; shards gone by ~4 s.
2. Hub wood smash opens yard gaps; houses / wagon / palisade / chests do not break.
3. Charge body-contact opens clutter; walk/dash into a barrel leaves it intact.
4. Several props in one saber cone can all take damage; FPS holds under pool + breaks/sec.
5. Prop hit: wood flash/splat/wobble + chip SFX; break: squash → plank shards + smoke/dust.
6. Crops/grass part on swing/dash; fauna untouched.
7. Autostep ~0.85 m walks onto benches; Hetman jump / NPC hop mounts taller crates.

### 4.8d M2 — Obstacle micro-steer + precise holes

**Goal:** Allies and hostiles bypass solid props on the way to their goals; Hetman and the party fit open gate throats without jamming. Local whisker steering only — **no** NavMesh / Yuka / hostile KCC migration.

**Out of scope:** Macro pathfinding, ally↔player Rapier collision, Rapier debug wireframe, trimesh world colliders.

#### Requirements

| ID | Requirement |
| --- | --- |
| M2-01 | Shared capsule shape-cast whiskers ([`apps/game/src/ai/obstacleSteer.ts`](../apps/game/src/ai/obstacleSteer.ts)) vs `GROUND \| PROP`; secondary ±75°/±110° + zero seek-blend when fully blocked |
| M2-02 | Follow / Hold / Charge ally seek uses the shared helper before KCC `moveAlly` (Charge kept); ~0.85 s stuck → trail snap recovery |
| M2-03 | Hostile chase / home / ring locomotion steers desired XZ before Dynamic `setLinvel`; stuck → side-slide then home |
| M2-04 | Door cutouts inflate ~6 cm on the opening axis; Hetman capsule + `controllerOffset` stay hole-friendly |
| M2-05 | M1 trail / choke compress unchanged; party↔party still non-colliding |
| M2-06 | Trees block with trunk capsules only; destructible smash uses AABB closest-point |

#### Acceptance criteria

1. Hire to `partyHireableMax()`; Follow through the fort open gate without allies pinning on jambs.
2. Allies walk around verge trees/crates toward slots instead of pressing into them; no permanent freeze in props.
3. Hostiles chase around solids into melee range (still Dynamic bodies); jammed chase recovers or returns home.
4. Hetman walks the visual throat and between trees / under canopy; PROP/GROUND still block dash/walk.
5. Saber/Charge barrels and fence rails (including near an end) break.

Tunables: `CONFIG.party.chargeWhisker*`, `CONFIG.enemy.steerWhisker*`, `CONFIG.physics.controllerOffset`, `CONFIG.player.capsule*`.

### 4.9 Hetman double-tap dash (playable)

**Goal:** Hetman **dashes** on **double-tap Shift** while moving (camera-relative), so the commander can pop through a scrum or out of a shove. Feel follows §1.7 (clip-timed plant → ease-out burst → plant/recover) around the **0.40 s** KayKit `Dodge_*` clips, not a 160 ms blink.

**Out of scope:** Gamepad flick, ally dash, Ghost step (Kharakternyk), dash-strike, new locomotion clips, cooldown toasts, WASD double-tap. Air-dodge is §1.11, not this ground verb.

#### Rules

1. Double-tap **Shift**: press, release, press again within `tapWindowMs`, while a move key is held. First Shift is sprint. Standing still does not dash.
2. Dash direction = camera-relative `getMove()` at commit. Body stays camera-facing.
3. Burst uses the Rapier KCC (PROP/GROUND block and slide). Distance is **attempted** metres, not guaranteed. Walls may cut burst into recover.
4. During wind-up / burst / recover, WASD does not steer. After recover, held keys resume walk/sprint.
5. Ground dash while downed, airborne, or while saber is in anticipation/active, is ignored. Recover may dash. Cooldown starts at commit and covers the full verb. Airborne double-tap Shift uses the short air-dodge (§1.11), once per air.
6. Juice layers per **Dash** recipe in §1.6; ship motion + whoosh/skid first. `Dodge_*` plays at about authored speed for the whole verb.

#### Numbers

All **[ASSUMPTION]** until host playtest. Own them in `CONFIG.player` / `CONFIG.juice` when coded — do not fork copies in `apps/game`.

| Name | Value | Unit | Watch in playtest |
| --- | --- | --- | --- |
| `tapWindowMs` | 250 | ms | Accidental dashes while stutter-sprinting vs missed skilled taps |
| `distance` | 4.5 | m | ~2× capsule stack; enough to leave a melee cone, not skip the gate throat |
| `windupMs` | 70 | ms | Coil / plant must read before travel |
| `burstMs` | 240 | ms | Travel window; ease-out |
| `recoverMs` | 90 | ms | Plant / clip settle |
| `dashEaseK` | 1.8 | — | Higher = more front-loaded |
| `dashCooldown` | 0.70 | s | Must stay ≥ wind-up+burst+recover (0.40 s) |
| `dashIFrames` | wind-up + burst | s | Recover is hittable |
| `dashStretch` | 0.18 | scale | Mesh only |
| `dashGhostCount` | 4 | — | Readability vs fill rate |
| `dashCameraLead` | 1.1 | m | Hetman must stay in lower third (§1.5) |

Walk 6.8 m/s · sprint 11.5 m/s stay as they are. Verb total **400 ms** matches `Dodge_*`. Dash peak ≫ sprint during burst, then plant.

#### Requirements

| ID | Requirement |
| --- | --- |
| HD-01 | `InputActions` exposes `consumeDash(): { x: number; z: number } \| null` from double-tap Shift while moving; `e.repeat` ignored; blur clears tap memory |
| HD-02 | Dash FSM in `player/dash.ts`: wind-up / burst / recover; KCC + ease-out; no teleport |
| HD-03 | Camera-relative dir; yaw snaps to camera-facing; clip = `Dodge_Forward` / `Back` / `Left` / `Right` |
| HD-04 | Whoosh on burst start, skid on recover/plant (CC0 one-shots; manifest row) |
| HD-05 | Wind-up / burst / recover mesh squash (reduced-motion: skip) |
| HD-06 | Pooled afterimages + dust puffs (reuse smoke pool); optional camera-space speed lines |
| HD-07 | Follow cam look-at lead along dash dir, then decay; collision pull-in unchanged |
| HD-08 | Follow allies do not dash; trail/catch-up unchanged |
| HD-09 | Controls hint: `double-tap Shift dash` |
| HD-10 | Tunables only in `@peak/game-config` + validate (`windupMs`/`burstMs`/`recoverMs` > 0, distance > 0, tap window in (100, 400] ms, cooldown ≥ full verb) |

#### Acceptance criteria

1. Double-tap Shift + W (camera-forward) pops the Hetman ~4–5 m along the look direction across the ~0.40 s verb; Shift alone still sprints; standing still does not dash.
2. Shift-dash + A/D strafes camera-left/right; S dashes camera-back. Matching `Dodge_*` plays at about real clip speed, with a visible plant before and after travel.
3. Dash into a house/barrel **slides or stops** — no clipping through PROP.
4. First W still walks with **no extra delay** vs today’s locomotion. First Shift still sprints.
5. Burst reads as **not** an ice slide: visible coil, stretch, whoosh, skid (even before afterimages).
6. Four Follow allies remain a blob/snake; they catch up, they do not teleport.
7. Saber swing cannot be dashed away mid-active; after recover, dash works.
8. `prefers-reduced-motion`: dash still moves; whoosh/skid remain; no speed lines / lead / squash / ghosts.

Tunables: `CONFIG.player.dash`, `CONFIG.camera.dashLookLeadM` / `dashLeadDecayMs`, `CONFIG.juice.dashGhost*` in `@peak/game-config`.

### 4.10 Loot box reveal (sandbox playable)

**Goal:** Three **metal chests in a row** (gold / light / heavy); full RewardReveal open; contents **arc to the floor**; `E` picks gold or weapons with **primary drop-swap**; **world E prompt** on nearest interactable.

**Out of scope:** Inventory UI, gold ledger, networking, smashable loot chests, OutlinePass, `Chest_Legendary` re-export.

#### Requirements

| ID | Requirement |
| --- | --- |
| LB-01 | Straight row, shared yaw, `rowGapM` clearance; verge `Crate_Wooden` smash-only |
| LB-01b | Ship `Chest_Iron` + `Coin_Pile` + bronze sword/axe; `prop-loot-chest-iron` |
| LB-02 | Phased open per §1.8 ms table + `Chest_Open` |
| LB-03 | Outcomes `gold` / `weapon_light` / `weapon_heavy` eject to floor pickups |
| LB-04 | Weapon `E` equips and drops previous primary as floor pickup; gold `E` consumes |
| LB-05 | Screen-projected E chip on nearest of pickup → chest → villager |
| LB-06 | Pooled VFX + trauma; no runtime lights |
| LB-07 | `prefers-reduced-motion` short path |
| LB-08 | Tunables in `CONFIG.loot` + validate |

#### Acceptance criteria

1. Three metal chests in a straight line with a small gap; same facing.
2. Open = anticipation → lid → juice → eject (gold pile or weapon on ground).
3. Weapons on ground; `E` equips and old weapon appears on the floor; can swap back.
4. Gold pile `E` → “Gold!” toast; no hand mesh.
5. Nearest interactable shows a gold E chip above it until you leave range.
6. Wooden verge crates still smash-only.

Tunables: `CONFIG.loot` in `@peak/game-config`.

---

## 5. Locked decisions (grill resolved)

| # | Decision | Lock |
| --- | --- | --- |
| 1 | Stack | Vite + TS + **three.js r187** + **Rapier3D** (+ Yuka Stage 2) |
| 2 | Move | **Camera-relative WASD** |
| 3 | Stage 1 mesh | **Capsules / greybox** first (squat glTF when art ready) |
| 4 | Jump | **Yes** (arcade hop; §1.5) |
| 5 | Camera | High follow, look-down, player lower-third, orbit clamps, collision pull-in |
| 6 | Squad default | Tight Follow blob behind Hetman (elastic seek, ground-clamped, irregular slots) |
| 7 | Party size | **Max 10 including Hetman** |
| 8 | World | Open stylized villages + nature; vibe > historical accuracy |
| 9 | Hire | At villages / hubs (Stage 3) |
| 10 | HP UI | Arsenal SC `current/max` (+ optional regen tick); Monomakh accents; English |
| 11 | Audio | Punchy SFX + shouted order barks (EN placeholders → UK later) |
| 12 | Multiplayer | Not before single-player fun; planned stack = Colyseus — [FUTURE-MULTIPLAYER.md](./architecture/FUTURE-MULTIPLAYER.md) |

**Still soft:** exact Sich death fantasy copy beyond command-transfer; horn buff gameplay; Hetman dash numbers (§4.9, designed). **Locked:** party **10 including Hetman**; test-arena **≤25** active animated units; skirmish win for 2c = clear gate guards (banner flip). Camera-relative WASD remains the move basis; dash is the same basis, double-tap Shift while moving.

---

## 6. Sources checked

### Context7

- `/mrdoob/three.js` — `setAnimationLoop`, resize, capsule/camera patterns, `InstancedMesh`
- `/dimforge/rapier.js` — kinematic character controller, capsules, impulses
- `/mugen87/yuka` — NavMesh + steering (Stage 2+)

### Local refs

- `refs/inspiration/play/play-ref-final-battle.mp4` — camera, Follow density, HUD, horn cooldown toast, jump/death, bark cadence (local-only; ADR-002)
- Hetman dash juice layers — §1.7 (wind-up, squash/stretch, whoosh/skid, afterimages, speed lines, camera lead)
- `refs/fonts/Arsenal_SC/`, `refs/fonts/Monomakh/` — OFL UI fonts (primary + accents)
- `docs/art/art-direction-brief.md` — warm autumn stylized 3D
