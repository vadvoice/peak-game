# Audio World Sourcing Strategy

> Status: **Locked for sourcing** (2026-12-15). Playbook for finding and approving SFX / music / ambience that match Peak’s autumn Kozak world — not a random free-pack dump.  
> Runtime buses / adaptive mixer are **out of scope** here; this doc owns **what to search, where, and how to gate** candidates.  
> Refs: [art-direction-brief.md](./art-direction-brief.md) · [vision.md](../vision.md) · [open-world-regions.md](../architecture/open-world-regions.md) · animation weight SFX: [animation-principles.md](../animation/animation-principles.md) · existing combat stubs in `apps/game/src/audio/sfx.ts`.

---

## 1. Locked decisions

| Decision | Rule |
| --- | --- |
| **Ship preference** | **Kenney first** for every one-shot effect it matches. Mirli (local Stable Audio 3.0 SFX) is a sanctioned generator for one-shots Kenney does not match, under its licence gate. External CC0 (Freesound, Sonniss GDC) only for ambience, music, animals and voices, where Kenney has nothing. Rule and file lists: [references/audio/README.md](../references/audio/README.md). |
| **No random packs** | Every candidate must pass §5 curation gate before it enters `apps/game/` or the manifest. |
| **Epidemic Sound** | Discovery / shortlist / mood reference only until Scale/Custom (or equivalent) **clears games**. Do not put Free-plan downloads in `apps/game/`. |
| **ElevenLabs** | Fill **gaps only** — Peak-unique one-shots, seamless ambience loops, instrumental beds when free catalog fails vibe. Paid commercial use before ship. |
| **Provenance** | Every shipped file → row in [asset-manifest.json](./asset-manifest.json). |
| **Secrets** | Env var **names** only in repo docs. Never commit `.env`, never print or paste key values. |

---

## 2. Audio identity (vibe standards)

Search and generate against these — not against “generic fantasy game audio.”

### Mood keywords (prefer)

- Warm autumn amber, golden-hour haze
- Open steppe / grassland wind
- Wooden Sich / palisade / izba village
- Distant camp, soft smoke, quiet birds
- Earthy, tactile, soft stylized volumes
- **Co-op playful (2026-12-28 direction):** heavy and warm, exaggerated but grounded, readable at a glance, fun to repeat. Feel reference only, not copying: the co-op game family of *It Takes Two* (playful, Pixar-like warmth, sound that tells players what is happening). Each stylised sound still starts from a real material (wood, cloth, wet earth, metal) before it is exaggerated.

### Material language

Wood, dry grass, cloth, leather, dirt path, light iron (saber / horn) — readable arcade punch, not photoreal Foley overload.

### Negative list (reject)

- Cartoon boings, comedy slides, 8-bit chiptune as default beds
- Stylisation that has no real material behind it (a boing, a wobble, a whistle slide). A stylised squelch or pop built from a real wet or wood source is allowed.
- Sci-fi lasers, cyber / neon beds
- Cold horror drones, jump-scare hits
- Modern city traffic, airports, malls
- Vocal pop / EDM stems; Hollywood epic brass spam
- Generic Western “castle RPG” that fights Kozak / steppe tone

---

## 3. Adaptive content matrix

Roles to **search and curate** (targets for packs; runtime wiring comes later). Densities are minimum variants once a role is filled.

### 3.1 Region ambience beds

Aligned with [open-world-regions.md](../architecture/open-world-regions.md) region IDs. Prefer **seamless loops** ~20–60 s (or longer Epidemic previews for shortlisting).

| Role id | Region / feel | Elements | Variants | Example query / prompt |
| --- | --- | --- | ---: | --- |
| `amb.forest_steppe` | Heartland hills, oak clearings | Soft wind, distant birds, light insects | 2 | `open rolling hills autumn oak clearing soft wind distant birds no city no cars` |
| `amb.steppe` | Wild open grass | Dry wind, sparse birds, grass rustle | 2 | `open dry grassland steppe wind gentle autumn sparse birds no traffic` |
| `amb.polissia` | Northern woods / bog edge | Denser birds, soft mist feel, pine/oak | 2 | `dense woodland soft mist birds light wind bog edge quiet no city` |
| `amb.dnipro` | River corridor | Water lap / flow, bank wind, distant birds | 2 | `slow river bank gentle water soft wind autumn birds no boats motors` |
| `amb.carpathians` | Later — steep spruce | Wind in spruce, rock quiet | 1 | `mountain spruce forest wind overlook quiet no ski resort` |
| `amb.pontic` | Later — coast | Soft coastal wind, scrub | 1 | `flat coastal wind light scrub salt air distant gulls soft no city` |

### 3.2 Action-point beds

| Role id | Place | Elements | Variants | Example query / prompt |
| --- | --- | --- | ---: | --- |
| `amb.hub_village` | Hire clearing / izbas | Soft village calm, wood, distant chickens optional | 1–2 | `quiet wooden village yard soft wind distant life no cars no market crowd` |
| `amb.fort_approach` | Path to palisade | Wind + wood presence, less birds | 1–2 | `wooden fort palisade approach light wind dry grass no battle` |
| `amb.gate_throat` | Gate opening | Closer wood creak bed, tighter space | 1 | `wooden gate fort entrance soft creak wind enclosed` |
| `amb.camp` | Sich / campfires | Soft fire crackle distant, night-capable | 1–2 | `distant campfire crackle night camp soft wind no modern` |

### 3.3 Locomotion (one-shots)

| Role id | Surface | Length | Variants | Example query |
| --- | --- | ---: | ---: | --- |
| `sfx.foot.dirt_walk` | Dirt path | &lt;1 s | 3 | `footsteps dirt path slow soft outdoor` |
| `sfx.foot.dirt_run` | Dirt path | &lt;1 s | 3 | `footsteps dirt path running soft` |
| `sfx.foot.grass_walk` | Dry grass | &lt;1 s | 3 | `footsteps dry grass autumn soft` |
| `sfx.foot.wood_walk` | Izba / deck | &lt;1 s | 3 | `footsteps old wood floor soft creak` |

### 3.4 Combat & command (expand existing pool)

Existing stubs: whoosh / impact / hurt / windup / death / victory under `apps/game/public/audio/sfx/`. Prefer **dry** one-shots with punchy onset.

| Role id | Use | Variants | Example query / prompt |
| --- | --- | ---: | --- |
| `sfx.melee.whoosh` | Saber swing | 3+ | `wooden stick swing whoosh short dry` |
| `sfx.melee.impact` | Blade / body connect | 3+ | `sword clash light metal wood hit short` |
| `sfx.melee.hurt` | Hit reaction | 2+ | `body hit cloth thump short no scream` |
| `sfx.melee.windup` | Charge / windup cue | 2 | `blade draw shing short dry` |
| `sfx.prop.break` | Barrel / crate / fence | 2–3 | `wooden crate barrel smash break short` |
| `sfx.horn` | War-horn ability | 2 | `war horn short call wooden brass soft not comedy` |
| `sfx.order.bark_stub` | Order cue (pre-VO) | 1–2 | Keep toast-led; optional short shout stub later via ElevenLabs VO |

### 3.5 Music beds (instrumental, loopable)

Duckable under barks / horn. Prefer no vocals.

| Role id | State | Length target | Variants | Example query / prompt |
| --- | --- | --- | ---: | --- |
| `mus.hub` | Hire hub calm | 60–120 s loop | 1 | `warm autumn folk instrumental calm village loop no vocals soft strings woodwinds` |
| `mus.explore` | Travel / open field | 60–120 s loop | 1 | `gentle travel instrumental open steppe warm autumn loop no vocals` |
| `mus.skirmish` | Combat intensity (battle screens) | 60–90 s loop | 1 | `taiko drums building from sparse hits into a fast driving pattern, huge room, epic and wide` |
| `mus.victory` | Gate clear / win | 5–15 s stinger | 1 | `short victory horn folk stinger warm not chiptune` |

---

## 4. Env keys — when and how to use

Keys live in the **host shell** only. Variable names:

| Env var | When to use | Do not use for | Official docs |
| --- | --- | --- | --- |
| `FREESOUND_API_KEY` | Search for **shippable CC0** ambience, music, animals and voices (not one-shot effects; Kenney first) | Non-CC0 downloads; shipping BY-NC / Sampling+ | [Freesound APIv2](https://freesound.org/docs/api/) |
| `EPIDEMIC_SOUND_API_KEY` | Semantic **shortlist** of music + long ambiences; mood matching | Shipping into `apps/game/` on Free / unclear game licence | [Epidemic Sound API](https://developers.epidemicsound.com/docs/) · [SFX guide](https://developers.epidemicsound.com/docs/sound-effects/) |
| `ELEVENLABS_API_KEY` | Generate **missing** Peak-identity SFX loops, instrumental beds, later VO | First pass when Freesound already has a vibe match | [SFX convert](https://elevenlabs.io/docs/api-reference/text-to-sound-effects/convert) · [Music compose](https://elevenlabs.io/docs/api-reference/music/compose) |

### Shared agent / human rules

1. Read keys from the environment (`process.env` / shell). **Never** commit `.env`, never log or paste secret values into repo files, chat dumps, or manifests.
2. If a key is **unset**: skip that source, continue down §5 hierarchy, note the gap in the working notes (not as a fake “found” asset).
3. Audition before download when the API supports preview.
4. After approve → normalize → place under `apps/game/public/audio/…` (or keep Epidemic shortlists outside ship tree) → add [asset-manifest.json](./asset-manifest.json) row.

### 4.1 `FREESOUND_API_KEY` (primary ship path)

- **Auth:** API token on requests (`token` query param or docs-equivalent header). See [Authentication](https://freesound.org/docs/api/authentication.html).
- **Search:** always constrain licence:

```text
filter=license:"Creative Commons 0"
```

Combine with duration and quality hints from the matrix, e.g. footsteps:

```text
query=<matrix example>
filter=license:"Creative Commons 0" duration:[0 TO 2] avg_rating:[3.5 TO 5]
```

Ambience beds: longer `duration` window (e.g. `[10 TO 120]`), still **CC0 only**.

- **Audition:** use preview URLs from search metadata (no OAuth required).
- **Download:** prefer previews for prototyping; original-quality download needs OAuth2 per Freesound docs — only when a candidate already passed the vibe gate.
- **Reject:** anything not CC0; anything that fails §2 negative list even if free.

### 4.2 `EPIDEMIC_SOUND_API_KEY` (shortlist / reference)

- **Auth:** `Authorization: Bearer <EPIDEMIC_SOUND_API_KEY>` (and partner user id header when the endpoint requires it). Never expose the key in client/browser code.
- **Music:** search / collections → **preview** → shortlist titles that match §2 and §3.5.
- **SFX / ambience:** semantic `term` (plain language from the matrix). Categories for browse; search for intent. Prefer preview; downloads cost credits.
- **Ship rule:** Free API plan is **prototype only** (no commercial game licence). Do **not** copy files into `apps/game/` until Scale/Custom (or written clearance for games) is confirmed. Shortlists may live in personal notes or gitignored scratch — not as shipped assets.
- **Credits:** treat preview/download as paid actions; reuse preview URLs until expiry; don’t burn credits on rejects.

### 4.3 `ELEVENLABS_API_KEY` (gap fill)

- **Auth:** `xi-api-key` header (per ElevenLabs API docs).
- **SFX:** `POST /v1/sound-generation` with prompt built from §2 keywords + matrix role. Prefer model `eleven_text_to_sound_v3`. Use `loop: true` for ambience beds; set `duration_seconds` when you need a fixed length (cost scales with duration).
- **Music:** `POST /v1/music` with `force_instrumental: true` for beds; keep prompts in Peak mood language (warm autumn folk / steppe travel / tense skirmish — not generic trailer).
- **VO (later):** English order barks first; Ukrainian later without changing toast timing — generate only after stub SFX path is solid.
- **Ship rule:** Free tier is not commercial; move to a paid plan before anything enters `apps/game/`. Manifest must name ElevenLabs + prompt/date.

---

## 5. Source hierarchy

Try in order. Stop when a candidate **passes §6** — do not “also grab random packs.”

| Priority | Source | Best for |
| ---: | --- | --- |
| 1 | Kenney audio packs | Every one-shot effect (combat, UI, orders, hostile, hit layer) |
| 2 | Freesound via `FREESOUND_API_KEY` | Ambience, music, animals, voices (CC0), where Kenney has nothing |
| 3 | ElevenLabs via `ELEVENLABS_API_KEY` | Missing Peak-identity loops, horn, instrumental beds |
| 4 | Epidemic via `EPIDEMIC_SOUND_API_KEY` | Mood shortlist for music + long ambiences (ship only when licence cleared) |

Manual UI search on the same sites is fine when APIs are unset — still apply CC0 / vibe / manifest rules.

---

## 6. Curation gate (anti-random)

A candidate enters the game tree only if **all** are true:

1. **Vibe** — matches §2 keywords; fails §2 negatives.
2. **Role** — correct matrix role (loopable bed vs dry one-shot; right surface / region).
3. **Licence** — CC0 / Kenney / Sonniss-allowed / ElevenLabs paid commercial / Epidemic cleared for games.
4. **Technical** — silence trimmed; roughly consistent loudness with siblings; **2–3 variants** for repeating verbs (footsteps, whoosh, impact).
5. **Manifest** — row in [asset-manifest.json](./asset-manifest.json) with path, role, source URL or tool, licence, notes.

If it fails any check: discard or keep as personal reference only — do not ship.

---

## 7. Phased sourcing order

| Phase | When | Fill first |
| --- | --- | --- |
| **A — Now** | Hub→fort strip (Stage 3a) | `amb.forest_steppe`, `amb.fort_approach` / wood creak, dirt footsteps (3), expand combat pool, `mus.hub` + `mus.skirmish`, `sfx.horn` |
| **B — W2** | Region strip | Per-region `amb.*` for `forest_steppe` + `dnipro` + `steppe` or `polissia`; action-point beds |
| **C — Later** | After core beds | `mus.explore` / `mus.victory`; carpathians/pontic; EN→UA bark VO via ElevenLabs |

Do not block gameplay work on missing music — extend existing `sfx.ts` stubs with gated CC0 first.

---

## 8. Folder & naming (when assets land)

Suggested layout under `apps/game/public/audio/` (create folders as roles fill):

```text
audio/
  ambience/     # amb.* loops
  sfx/          # existing combat + footsteps / horn / props
  music/        # mus.* beds / stingers
```

Name files by role id where practical (`amb_forest_steppe_a.ogg`, `sfx_foot_dirt_walk_01.mp3`). Prefer Ogg/MP3 for loops; keep one-shots short.

---

## Related

- [asset-sourcing.md](./asset-sourcing.md) — mesh kits; audio keys called out there
- [asset-manifest.json](./asset-manifest.json) — provenance for every shipped file
- [open-world-regions.md](../architecture/open-world-regions.md) — region IDs for ambience beds
- [docs/design/game-design.md](../design/game-design.md) — bark cadence, horn, impact juice
- Project audio-design skill — buses / ducking / loudness when runtime mixer is built
