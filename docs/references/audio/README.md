# Audio references

Production assets: `docs/art/asset-manifest.json`. Strategy & vibe gate: [audio-world-strategy.md](../../art/audio-world-strategy.md).

## Rule: Kenney first

Sources, in order of preference:

1. **Kenney CC0** (`refs/assets/audio/`), baked by one script, for every one-shot it matches.
2. **Mirli** (generated one-shots, local Stable Audio 3.0 SFX server, `scripts/gen-sfx-mirli.py`) where Kenney has no match. Its manifest rows carry the Stability AI Community License, free commercial use below the revenue threshold it states. Before a paid release ships Mirli clips, the owner confirms the threshold or buys an enterprise licence.
3. **Freesound CC0** (author and URL recorded in the manifest), only for what Kenney and Mirli do not cover:

| Freesound CC0, kept external | Why |
| --- | --- |
| Ambience beds (`ambience/`) and music loops (`music/`) | Kenney has no beds or loops |
| Fauna alert / return (`sfx/fauna/forest_*`, `hub_*`) | Kenney has no animals |
| Enemy pain grunts, duty alert call, village murmur `poi_village_murmur_02–03` | Kenney has no human voices |

Known stand-ins (accepted): fire bolts use cloth and metal-pot clips, arrows a knife slice, the war horn bells, the bow a knife draw and metal latch.

## General rules for any environment

Apply these to every region, hub, POI and lab scene. They restate the vibe gate above as things to check per scene.

1. **One bed per place.** Each environment has one ambience bed (`ambience/`) on the `ambience` bus, crossfaded through its loop layer. Do not stack a second bed of the same kind.
2. **Surfaces decide footsteps and impacts.** Pick the cue by the surface under the foot or the target (wood, cloth, grass, swamp, metal), not by the place name. Footsteps stay in the 0.2 to 0.6 s range.
3. **Props answer the hit.** A breakable plays its material clip (`hit_wood_*`, `sfx_prop_break_*`); a keg or cannon plays its own blast. Do not reuse one prop clip for every object.
4. **Cues are short and trimmed.** Trim silence at both ends, peak near -3 dBFS, and keep the start on the first sample. Long tails cost voices.
5. **Music and ambience duck, never fight.** Heavy voices and blows duck the music and ambience bus gains (`AUDIO_MIX.duck`), not the loop itself.
6. **Every clip has a row.** Each new environment clip gets a manifest row and passes `pnpm --filter @peak/game check-audio`.

## Scripts

| Script | Purpose |
| --- | --- |
| `apps/game/scripts/bake-audio-from-refs.sh` | The only Kenney bake script (the `cannon_*` clips are not Kenney: the manifest says they are Mirli-generated, see the manifest notes). Writes every other Kenney clip under `sfx/` (hero combat, orders, POI, hire, hostile block and death, hit layer). Re-running overwrites those files. |
| `apps/game/scripts/fetch-freesound-world-sfx.py` | External one-shots (fauna, grunts, alert, murmur, `amb_dnipro_a`). Needs `FREESOUND_API_KEY`; skips files already on disk. |
| `apps/game/scripts/fetch-freesound-beds.py` | Ambience and music beds (Freesound CC0). |
| `apps/game/scripts/check-audio.mjs` | Self-check: every clip decodes, is used by code, has a manifest row; every named path exists. |

One-shots: `silenceremove` at both ends (`areverse`), then `loudnorm=I=-24`. Loops: `dynaudnorm` at 160k. Keys: host env only, never commit or log values.

## Sourcing checklist

Before a file ships under `apps/game/public/audio/`:

1. **Vibe**: warm autumn / steppe / wood village; reject sci-fi, chiptune beds, horror jumps, modern city.
2. **Licence**: Kenney CC0 first; Mirli only where Kenney has no match, after the licence gate above; Freesound `filter=license:"Creative Commons 0"` only for the kept-external list above.
3. **Technical**: trimmed silence at both ends; about -24 LUFS one-shots.
4. **Manifest**: one row per file in `docs/art/asset-manifest.json`.
5. **Check**: `pnpm --filter @peak/game check-audio` passes.

## Runtime paths

Bus graph, loop layers and ducking: [ADR-005](../../decisions/ADR-005-audio-mix-graph.md). Bus gains, voice caps, duck depths and limiter settings: `AUDIO_MIX` in `packages/game-config/src/AudioConfig.ts`. Hit layer on the `combat` bus; hostile swings, windups, blocks and falls on `hostile`; alert on `voice`.

Combat sound mapping is one file: `packages/game-config/src/AudioConfig.ts`. It holds the clip files (`SOUND_FILES`), the hit surfaces (`HIT_SURFACES`: blunt, blade on flesh, blade on armour, wood) and each hostile archetype's clips, gain and pitch (`HOSTILE_SFX`). Code picks a surface or archetype and never names a clip. Gain and pitch values live there, not in the audio modules.

| Path (under `apps/game/public/audio/`) | Used by |
| --- | --- |
| `sfx/hit/hit_*` | `audio/hitSfx.ts` (body layer of every melee connect; surfaces in `AudioConfig.ts`) |
| `sfx/hostile/block_01–02`, `death_fall_01–02` | `audio/hostileSfx.ts` |
| `sfx/hostile/hurt_grunt_01–02`, `alert_stub_01` | `audio/hostileSfx.ts` (external) |
| `sfx/whoosh_*`, `windup*`, `impact_*`, `hurt*` | hero combat and shared hostile swings (`audio/sfx.ts`, `hostileSfx.ts`) |
| `sfx/fauna/forest_*`, `hub_*` | `audio/faunaSfx.ts` (external) |
| `sfx/npc/*`, `sfx/poi_*`, `sfx/vo_hire_*` | `audio/worldAudio.ts` |
| `sfx/cannon_*` | `audio/cannonAudio.ts` (Mirli-generated per the manifest; not from the bake script) |

Follow-up (code, not edited here): the header comment of `apps/game/src/audio/hitSfx.ts` says the `hit_*` clips are baked from Kenney by the bake script. Verify the hit clips' real source and correct that comment in a code change.

## Host playtest (audio)

- Hub walk: `amb_hub_village` overlay + sparse village murmur.
- River band: crossfade toward `amb_dnipro_a` in the corridor.
- Fort skirmish: hostile swings and blocks use the shared hero clips with a per-archetype pitch.
- Fauna: alert/return one-shots debounced (max 2 voices); forest vs hub band.
- Combat: every melee connect plays the body layer; blocks play the plate clip.
- Loop seams: crossfade ~1.2 s base, ~2 s overlay.

## Further reading in this folder

- [synth-vs-sample.md](synth-vs-sample.md): when a sound should be generated in code and when it should be a file.
- [indie-sound-tips.md](indie-sound-tips.md): budget and process tips, with Peak's status against each.
- [sfx-download-and-tuning.md](sfx-download-and-tuning.md): common rules for all game sound effects: what makes Peak's sound unique, download and licence rules, recording, layering and pitch tuning steps.
