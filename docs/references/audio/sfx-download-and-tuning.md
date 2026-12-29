# SFX download, tuning and pitch playbook

> Status: **Working rules** (2026-12-27). Hands-on steps for finding, checking, recording, layering and pitching effects. Vibe keywords, source order and the curation gate live in [audio-world-strategy.md](../../art/audio-world-strategy.md) §2, §5 and §6; this doc does not repeat them. Repo bake and check scripts: [README.md](README.md).

## 1. What makes Peak's sound unique

Peak will not stand out by its library. It will stand out by a few things that are cheap to do and easy to skip:

1. **Signature materials, recorded by us.** Sabre, shield, horse, cloth, leather and the war cry carry the game's character. Store packs have these, but so does every other game that buys them. Our own takes are the part nobody else has.
2. **Layered hits.** Each connect is a body, a texture and a tail (see §4). A library hit used alone sounds like a library hit; the same hit with our own texture layer does not.
3. **A pitch signature per archetype and material.** The same clip at a lower or higher base rate tells the player who they hit: a heavier hostile sits lower, a light scout sits higher. Config already holds per-archetype pitch in `AudioConfig.ts`; use it on purpose, not by accident.
4. **Variety without noise.** A shuffle bag (`playFromPool` in `sfx.ts`, `shuffleBag.ts`) plays every clip in a pool once per cycle, in random order, so no clip repeats audibly. A small random pitch (`pitch()` in `sfx.ts`) adds more. Keep that jitter small, so the signature from point 3 still reads.
5. **Co-op readability (2026-12-28).** In a co-op game, each player's sound should be identifiable. A small per-player pitch offset or tint on the same clip does this without new files. Keep the offset small, so the sound still reads as the same material.
6. **Heavy before cute.** Co-op playful tone comes from weight and timing, not from pitch cartoons. Heavy metal, wood and anvil-type sources are a reasonable base, even when the final sound is exaggerated. (Basis: interview excerpts on the search summary; the source pages returned 403, so unverified.)
7. **Room-size tails (unverified, from interview excerpts).** Baked tails for small and large spaces, so the same footstep reads right indoors and outdoors. Check the source before relying on it.
8. **One consistent finish.** All one-shots at the same loudness target (the bake handles it), the same trim, and the same rough tone. A mix where one clip is bright and dry next to a muddy one feels cheap faster than a plain sound does.
9. **Restraint.** Fewer, well-chosen cues beat many generic ones. Stingers (victory, order acknowledge) should be distinct from combat cues.

## 2. Download rules (apply before anything enters the tree)

Run these in order. Stop at the first failure and discard or keep as personal reference only.

1. **Vibe first.** Check the candidate against the keywords and negative list in [audio-world-strategy.md](../../art/audio-world-strategy.md) §2. Reject modern, sci-fi, comedy, chiptune, horror and epic-brass candidates even if they are free.
2. **Licence, on the clip's own page.** Read the licence on the specific clip, not the site or pack summary.
   - Kenney CC0: ship freely, record the pack in the manifest.
   - Freesound CC0: no credit required, but record the author and URL anyway.
   - Freesound CC-BY: credit required in the game's credits. Record author, title and URL.
   - Freesound CC-BY-NC or Sampling+: **do not ship** in a paid game.
   - Sonniss GDC bundles: check the current year's licence on sonniss.com. Secondary sources say royalty-free for commercial use, but check for ML-training restrictions.
   - ElevenLabs: free tier is not for commercial use. Ship only from a paid plan, after reading the sound-effects terms (Exhibit 4, Section 2) on the day you generate.
   - Mirli (local Stable Audio 3.0 SFX server, `apps/game/scripts/gen-sfx-mirli.py`, raw takes in `refs/assets/audio/mirli/`): a sanctioned generator for one-shots. Its manifest rows carry the Stability AI Community License (free commercial use below the revenue threshold it states). Before a paid release ships Mirli clips, the owner confirms the revenue threshold or buys an enterprise licence.
   - Epidemic Sound: prototype and shortlist only. Never ship from the Free plan (see [strategy §4.2](../../art/audio-world-strategy.md)).
3. **Role fit.** Pick the right type: a loopable bed for ambience, a dry short one-shot for combat, a stinger for victory or order cues. A long tail in a combat slot costs voices.
4. **Preview before download.** Use preview clips where the API or site offers them. Downloads and generations cost credits and time.
5. **Record the source at download time.** Put the URL, author, licence and date in the manifest row (`docs/art/asset-manifest.json`) when the file lands, not later.

## 3. Record our own (the uniqueness step)

Recording needs no studio. A phone or a small handheld recorder in a quiet room is enough for the first pass.

**Priority list for Peak (signature first):**

| Sound | How to make it | Layer role |
| --- | --- | --- |
| Sabre swing | A thin stick, cane or metal rod cut through air, slowed or pitched down later | Whoosh |
| Blade on flesh | Light stick or wooden board on a soft target (cushion, padded sack) | Body |
| Shield or armour block | Metal lid, tin sheet, wooden board struck flat | Body |
| Horse hooves | Coconut shells or wood blocks on dirt or gravel, then a cloth or leather tack layer | Footstep |
| Leather, cloth, saddle creak | Hand on leather strap, rub cloth, stretch a belt | Texture |
| Voice grunts and a short war cry | Several takes, short and dry, at different efforts | Voice |

**Recording rules:**
- Record each source at least three times. Choose the best take later; do not re-record in a rush.
- Keep the mic close and dry. Room tone and reverb are added in the game, not on the take.
- Record at 44.1 kHz or 48 kHz, 24-bit if the device allows it. Keep the raw take as a master in `refs/` (gitignored), not in `apps/game/`.
- Note what you used and how in the manifest row. A future replacement needs the same recipe.

## 4. Layer each effect

Most effects should be three layers, all short:

- **Body**: the main hit or sweep. Carries the weight.
- **Texture**: the material (cloth, grit, metal, wood). Quieter than the body.
- **Tail**: a short trailing decay, trimmed hard. Long tails cost voices (see the tail-length action in [indie-sound-tips.md](indie-sound-tips.md)).

Layer in an editor (Audacity or Reaper trial). Align transients by eye, then listen at game volume, not on headphones only. Keep the sum below clipping. The bake normalises loudness afterwards, so the layered file does not need to be loud.

### Layers in the game (co-op one-shots)

- **Roles:** `transient` (the first few milliseconds, the attack click), `body` (the weight) and `tail` (decay; heavy hits only). The runtime plays each role as its own clip through `playLayered` (`apps/game/src/audio/layeredSfx.ts`). Mix and delays live in `COOP_LAYERS` and `LAYER_HEAR` in `AudioConfig.ts`.
- **Alignment:** each layer has a small per-layer delay in config, so the transients line up. All layers of one play share one pitch jitter, so they move together.
- **Clip names:** role-based. `hit_t_*` (transient), `hit_b_*` (body), `hit_tail_*` (tail), plus `swing_move`, `down_body` and `down_tail`. A layer with no file stays silent until its clip is generated.
- **Takes:** 3 takes per role; keep the best.
- **Prompts:** layer roles need dry prompts, with no tail in the sound. Tails are generated separately as their own role. (The single-clip hit prompts still say "with a short decaying tail"; that is for the non-layered set only.)

## 5. Pitch variation and tuning

**Two kinds of pitch variation, used together:**

1. **Baked variants (fixed, per file).** Render two to four pitch copies of a signature recording, a few percent apart. Each copy becomes its own file in the pool. Use this for signature sounds you want to keep distinct from each other.
2. **Runtime jitter (per play).** `pitch()` in `apps/game/src/audio/sfx.ts` randomises the rate on each play. Its range is in code; do not copy the number into docs. Keep the runtime range smaller than the difference between two archetypes, so the archetype signature survives.

**Tuning checklist (for each new sound):**
- Does it sit in its own frequency band? Two cues in the same low mids will blur together. Check against the other combat cues.
- Does the attack land within a frame of the animation's contact point? Late sounds read as lag.
- Is the length under the game's voice budget? Trim the tail before blaming the mix.
- Does the repeat sound fresh over ten plays? Listen to a short loop, not one hit.
- Is the loudness consistent with its siblings after the bake? Compare the ones next to each other.

**Pitch rules:**
- Do not pitch a voice (grunt, war cry) far from its natural range; it turns comic. Small variation only.
- Lower pitch suggests weight, higher suggests speed or lightness. Use this to link sound to the archetype or action.
- Do not stack two pitch shifts (baked and runtime) on the same sound without listening to the result.

## 6. Repo steps when a file is added

1. Place the file under `apps/game/public/audio/` (see the folder layout in the strategy doc §8).
2. Add the clip name in `apps/game/src/audio/sfx.ts` or in `packages/game-config/src/AudioConfig.ts` (the only place clip names and pitch values belong).
3. Add a row to `docs/art/asset-manifest.json` with path, role, source, licence and notes.
4. Run `pnpm --filter @peak/game check-audio`. It checks that every clip decodes, is used, and has a manifest row.
5. Listen in the game (`/lab.html`), not only in a DAW. Host listen is the gate.

## 7. Open items

- Choose the first recording session: sabre, shield and hooves (highest value for the Kozak identity).
- Decide whether the Sonniss bundle fills any of the remaining texture gaps (wood, metal scrape), after its current licence is read.
- Add the status column (missing, needs change, final) from `indie-sound-tips.md` to the audio README table.
- Measure how many simultaneous hit and hostile sounds stack before clipping, then set the export level.
