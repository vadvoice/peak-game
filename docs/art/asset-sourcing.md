# Asset Sourcing Recommendation

> Status: **Pipeline locked; kits organized by role under `refs/assets/` (payloads gitignored; including Fantasy Props).** Matches [art-direction-brief.md](./art-direction-brief.md) squat heroic silhouettes + browser three.js.  
> Rule: every shipped file → `docs/art/asset-manifest.json`. Inventory / restore: `refs/assets/README.md`. Ready checklist: `docs/architecture/stage-1-ready.md`.

---

## Verdict (one stack)

| Layer | Primary pick | Why |
| --- | --- | --- |
| **Characters** | **KayKit Adventurers** (+ KayKit Character Animations) | Chunky / toy-like / large-head energy closest to locked squat proportions |
| **Weapons / props** | KayKit accessories first; **Quaternius Fantasy Props / Modular Weapons** for sabers, wagons, flags, coins | KayKit covers swords/shields/bows/staff; Quaternius fills **Tabor wagons**, curved blades, camp clutter |
| **Environment** | **KayKit Medieval Builder** (and Hex if you want hex tiles) as default; **Quaternius Medieval Village MegaKit** as Sich kit expansion | Same palette/proportions as KayKit chars; Quaternius for denser wooden palisade / cabin modularity |
| **Nature** | **Kenney Nature Kit** (+ Castle Kit pieces as needed) | Flat-shaded trees/rocks/fences; cheap to instance in three.js; remint colors toward warm autumn |
| **Fauna** | **Quaternius Ultimate Animated Animals** | CC0 Deer / Stag / Fox (+ livestock later); shared AnimalArmature clips — forest atmosphere only ([fauna-behaviour-rules](../systems/fauna-behaviour-rules.md)) |
| **Animations** | **KayKit Character Animations** first; **Quaternius Universal Animation Library** only if you later adopt Quaternius bases | Avoid mixing two humanoid scales unless you retarget deliberately |
| **Mixamo** | **Optional supplement**, not primary | Great rifle/musket & sword packs, but **not CC0** — Adobe Mixamo terms; extra export/retarget friction for three.js |

**Do not** lead with Quaternius Universal Base Characters for heroes if you want squat silhouettes: those bases are **Superhero / Regular / Teen** humanoids (~realistic ratios), which fight the locked “squat heroic silhouettes” rule.

---

## 1. Heroes & roster

### KayKit Adventurers — **primary**

| Fit | Notes |
| --- | --- |
| Style | Stylized low-poly, chunky limbs, big readable helmets/heads — closest free match to squat arcade heroic |
| Perf | ~4–7k tris/character; **one 1024 atlas** → downsample to 256/128 for party-of-10 + enemies |
| Formats | `.gltf` / `.fbx` — fine for three.js `GLTFLoader` |
| License | **CC0** (itch free tier) |
| Role mapping (approximate) | Knight/Barbarian → Hetman or Kozak; Rogue → Plastun; Ranger → Strilets (bow/crossbow proxy until musket mesh); Mage/Druid → Kharakternyk; Engineer extras optional |

**Gaps:** No authentic Kozak kit (papakha, sharovary, shablya). Plan: recolor atlas (warm autumn + folk sash accents) and/or swap Quaternius/KayKit weapon meshes onto hand sockets.

### Quaternius Universal Base + Modular Fantasy Outfits — **secondary / later**

| Fit | Notes |
| --- | --- |
| Style | Clean stylized PBR-ish humanoids — **taller, less squat** than art brief |
| Strength | True modular outfits (62 parts), 3 colorways, mix Hetman/Kozak looks fast |
| License | **CC0** |
| Use if | You consciously soften chunky KayKit scale toward `refs/` painterly characters, **or** need modular fashion after KayKit prototypes ship |

### Quaternius Fantasy Props & Modular Weapons — **yes, adopt**

- Sabers/curved swords, spears, shields, flags, coins, **wooden wagons** → Tabor cover + capture camp props.
- Attach to KayKit characters via socket offsets; scale-check in Blender once.
- **Loot (§1.8):** three **iron chests** in a row (`Chest_Iron` from kit `Chest_Wood`). Outcomes: **gold** (`Coin_Pile`), light `Sword_Bronze`, heavy `Axe_Bronze` — eject to floor pickups. Verge smash crates stay `Crate_Wooden` only.

---

## 2. Environments (Sich / steppe / forts)

| Pack | Role | License |
| --- | --- | --- |
| **KayKit Medieval Builder** | Default village/barricade kit — matches Adventurers scale & gradient atlas language | CC0 |
| **KayKit Hexagon Pack** | Wood palisade + gate shipped. Hex/square tiles are **not** playable ground (Tier C) | CC0 |
| **Quaternius Medieval Village MegaKit** | High-value **Sich expansion**: 170+ modular walls, cabins, towers, stairs, wagons — snap grid | CC0 |
| **Kenney Nature Kit** | Trees, rocks, grass proxies, fences — instanced foliage for open map | CC0 |
| **Kenney Castle Kit** | Extra fort bits if Quaternius/KayKit gaps appear | CC0 |

**Pipeline tip:** Author villages as modular prefabs (fence, izba shell, gate, watchtower). Stream by chunk. Soft single-pass remint on Kenney greens (muted moss + light amber — keep forest green readable) in materials, not in Photoshop per tree.

**Avoid:** Mixing three building kits at full density in one view — pick KayKit OR Quaternius as the “hero architecture,” use the other only for missing pieces.

### Rebuild brick tiers

A later “rebuild the world from scratch” consumes these tiers. Settlement roles → bricks: [settlement-build-rules.md](../architecture/settlement-build-rules.md). Mesh paths: [region-palettes.md](./region-palettes.md).

| Tier | Rule | What |
| --- | --- | --- |
| **A — shipped** | Rebuild with these now. Public mesh + `asset-manifest.json` + `scale-table.json`. Legacy house (`house`) is not used in villages | KayKit Builder `well` / `market` / `lumbermill` / `farm_plot` / `watchtower`; Hexagon wood palisade + gate; Kenney fall trees, grass/bush, play rocks, verge fences, shipped crops; Quaternius stalls / crates / barrels / bench / anvil / wagon / bucket; flags; UAA fauna; Rogue villagers. Water = code ribbon. Edge-cap cliffs + `rock_tall*`, `fence_simpleLow`, and `plant_bushLarge` are shipped and manifested; **scale-table rows still debt** (edge cap uses `edgeCap.ts` authored heights). |
| **B — local reserve** | On disk under `refs/assets/` (gitignored). Propose only; do not load until copy-in + manifest + scale-table + palette row | Builder `bridge` / `mill` / `watermill` / `mine` / `barracks` / `castle` / walls; Hexagon church / tavern / blacksmith / watermill / stone wall; Kenney wood/stone bridges, campfires, logs, tents, extra fences; Quaternius Village MegaKit (176 modular pieces — Sich fill only if a gap is real); Kenney Castle drawbridge / stone towers (`pontic` later); Fantasy Props lanterns / torches / furniture. |
| **C — not world bricks** | Never as playable ground or hero kit | KayKit hex/square tiles; Kenney `ground_path*` / `ground_river*`; Hexagon hills/mountains as terrain; mixing Builder + Quaternius + Hexagon as co-equal hero architecture; Mediterranean city-builder houses / sea walls / plaza fountains. |

Heightfield stays the sole ground. Dirt path is a stamp + verge, not a tile mesh. Ground **paint** (mask color + one detail tile) is [ground-and-vegetation.md](./ground-and-vegetation.md), not a Kenney path tile. No shipped bridge, dock, or promenade mesh — live crossing is a ford on the carved channel.

---

## 3. Animations

| Source | Best for | License / friction |
| --- | --- | --- |
| **KayKit Character Animations** | Walk/run/jump, 1H melee, block, hit, death, ranged aim/reload/shoot — Stage 1–2 on KayKit rigs. Clip catalog: [kaykit-character-animations.md](../animation/kaykit-character-animations.md). Main-hero defaults + Phase A/B: [main-hero-animation-matrix.md](../animation/main-hero-animation-matrix.md). Playback quality: [animation-principles.md](../animation/animation-principles.md) | CC0, same family |
| **Quaternius Universal Animation Library (+ UAL 2)** | Broad locomotion + combat + gun if you move to Quaternius bases; Mixamo-compatible naming | **CC0** |
| **Mixamo** Pro Sword/Shield, Pro Rifle/Musket, Magic packs | Musket reload theater, shield-wall idles, horn/spell gestures | **Not CC0** — free with Adobe account; check current Mixamo/Adobe terms before shipping commercially; FBX → glTF conversion step |

### Recommended animation path

1. **Stage 1:** Capsules (no skinned anim) *or* one KayKit body + KayKit jump/run.  
2. **Stage 2 squad:** KayKit clips for Follow/Charge melee; ranged clips for Strilets (crossbow/gun proxy).  
3. **Musket authenticity:** Prefer Mixamo rifle pack *or* Quaternius gun anims **retargeted** onto KayKit only if silhouette still reads; else keep arcade “bang + reload” with KayKit ranged.  
4. **Hetman / Kharakternyk commands:** KayKit cheer/interact/spellcast; Mixamo magic only if needed for horn/aura juice.

**three.js note:** Prefer **in-place** clips + root motion disabled for Follow slots; apply locomotion in code (Rapier). Convert FBX→glTF in Blender; one shared skeleton per KayKit size class (Medium vs Large barbarian).

---

## 4. Match to Peak roles (practical kit)

| Role | Body (KayKit) | Kit accents | Anims first |
| --- | --- | --- | --- |
| Hetman | Knight / Barbarian + unique hat/cape recolor | Quaternius saber + flag | Melee + command/cheer |
| Kozak | Barbarian / Knight variant | Saber or spear + small shield | Walk/run/slash/hit |
| Strilets | Ranger | Crossbow→later musket mesh; Quaternius gun if available | Aim/shoot/reload |
| Plastun | Rogue (hooded) | Daggers / light bow | Strafe, attack, hit |
| Kharakternyk | Mage / Druid | Staff + charm props | Spellcast / dash proxy |

Party cap **10** → atlas downsample + shared materials matter more than ultra-modular Quaternius fashion for v1.

---

## 5. What to download first (when you say go)

1. KayKit Adventurers (Free) + KayKit Character Animations  
2. KayKit Medieval Builder  
3. Kenney Nature Kit  
4. Quaternius Fantasy Props / Modular Weapons (wagons + sabers)  
5. Quaternius Medieval Village MegaKit (Sich density)  
6. Mixamo rifle pack **only if** Strilets musket anims feel wrong after KayKit ranged

Skip for v1 hero pipeline: Quaternius Universal Base + Modular Outfits (keep bookmarked if proportions policy changes).

---

## 6. License checklist

| Asset family | Typical license | Action |
| --- | --- | --- |
| KayKit | CC0 | Manifest entry; credit optional but nice |
| Quaternius | CC0 | Manifest entry |
| Kenney | CC0 | Manifest entry |
| Mixamo | Adobe / Mixamo ToS | Do **not** treat as CC0; record ToS date + account use in manifest |

Never commit API keys; Unsplash/Freesound/Epidemic are for **reference/SFX/music**, not replacements for these CC0 mesh kits.

### Audio / SFX / music

Curated free/CC0-first world audio (region beds, footsteps, combat, music) — search standards, vibe gate, and when to use `FREESOUND_API_KEY` / `EPIDEMIC_SOUND_API_KEY` / `ELEVENLABS_API_KEY` — live in **[audio-world-strategy.md](./audio-world-strategy.md)**. Do not dump random packs into `apps/game/`.

---

## 7. Open question (one)

Keep **KayKit as hero silhouette** (chunky squat), and use Quaternius only for **props/buildings**?  

**Recommended: Yes.** Reply if you instead want Quaternius humanoids (more modular fashion, less squat).
