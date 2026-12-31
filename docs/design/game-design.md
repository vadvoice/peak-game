# Volya — Game Design

> Pitch and pillars live in [../vision.md](../vision.md).

> **Scope:** core loop, world flow, roster and lore. Feel rules: [feel.md](./feel.md). Stage scope: [../stages.md](../stages.md). Locked decisions: [../decisions/locked-decisions.md](../decisions/locked-decisions.md). Section numbers (§) are stable; code comments cite them.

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

> Derived from local study per [ADR-002](../decisions/ADR-002-play-feel-reference.md). Do not name third-party titles in shipped/marketing copy.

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

Nearest **`E` target** in range (closed chest, floor pickup, hireable villager) gets a **screen-projected gold E chip** above the object (Helldivers-style). Priority: **pickup → closed chest → villager**. Action bar interact slot enables in parallel; no proximity toast. Implementation: [interact-prompt-rules.md](../systems/interact-prompt-rules.md).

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
- **Coins (strip):** gold chests pay `CONFIG.economy.chestCoins` coins, which fly to the hero and add on landing. A run starts at `startCoins` with `startAllies` allies. A villager hire, E-hold or beacon, costs `hireCost` on completion; with too few coins the hold doesn't start. Coins last one run; a dead ally is not refunded. Status: [phase log](../log/phase-log.md).

### 1.9 Title shell + critical-path preload

> In-app start screen (same Vite URL). Not a separate marketing site. Pause/settings deferred.

**Screen stack:** overworld landing (`/`, 3D map) → strip (`/strip.html`, entered from a distress signal with `?mission=<id>`). The strip shows a boot loader and starts at once; the title shell was removed.

**Engage:** the overworld landing is a 3D walk across the stylised Greater Ukraine (`src/overworld/`): aurora border, textured surrounding lands, dark matter beyond, distress beacons at signal sites. E at a signal starts that strip mission.

**Critical path (gates Play):** renderer/lights/atmosphere → Rapier → strip midground **without** nature kit + edge cliffs → hire hub + loot → character clips → village hireables + Hetman + squad + hostiles + banner.

**Background (after Play):** nature kit trees/rocks, perimeter edge cliffs, ambient hub NPCs, fauna. Shared `loadGltf` URL cache so strip/hub do not double-fetch.

**Art:** Title still = quiet campfire rest tableau (dignified Kozak kit, warm amber). Typography/mood per art brief. No third-party game names in UI or committed prompts.

**Motion:** Retired with the title shell (Ken Burns still, hearth embers). The overworld uses shader motion: starfield twinkle, dark-matter wobble, aurora border.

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

