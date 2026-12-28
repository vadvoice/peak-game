# Synthesized vs sampled sound

Reference notes for deciding when a Peak sound should be generated in code (Web Audio) and when it should be a recorded file. Source: Noah Taublieb, "Game Sound Design: Principles, Software, Examples" (Game Design Skills). The article covers design principles; the size and runtime trade-offs below are our analysis, not from the article.

## Verdict

Partly true. Generated sound needs no download, so it saves bytes. It is not automatically lighter or better:

- Synthesis is cheap for tones, sweeps and noise bursts. It runs per play on the CPU, so a dense crowd of them costs frame time.
- Synthesis sounds artificial for anything with a real texture: blood, wood, cloth, voices, animals, music.
- A decoded sample sits in memory as raw PCM, which is much larger than its mp3. Float stereo at 44.1 kHz is about 350 KB per second of audio. A compressed file's size is not its RAM cost.

## Our numbers (2026-12-27)

| Group | Size | Files |
| --- | ---: | ---: |
| Sound effects (`sfx/`) | 5.8 MB | 89 (average about 61 KB) |
| Ambience beds | 16.8 MB | 5 |
| Music loops | 4.0 MB | 2 |

Ambience and music are about 78% of the audio download. Generating every effect would save at most the 5.8 MB sound-effect share, and only for the effects that synthesize well. Beds and music stay sampled.

## Key ideas from the article, applied

- **Sound directs attention.** The ear is overloaded by too many sounds across too wide a frequency range. Keep each cue in its own band so it reads. Combat cues should not all sit in the same low mids.
- **Stingers reward and inform.** A short, distinct cue marks a success or a failure (Sekiro's clash, Candy Crush's combo stingers). Stingers are usually tonal and short, so they suit synthesis.
- **Randomise repeats.** The same sample at the same pitch every time fatigues the ear. Peak already does this with no-repeat pools and a pitch jitter (see `audio/sfx.ts`).
- **Adaptive audio** follows game state (Pikmin's layers, Devil May Cry's style meter). Layers and filters are cheap in Web Audio, so this is a good fit whatever the source of the sound.
- **Game sound design document.** The article's GSDD sections (assets, technical info, implementation, workflow) are a useful checklist. Peak's equivalent is `docs/references/audio/README.md` plus the manifest.

## Where synthesis fits in Peak

Already synthesized (`audio/spiritSfx.ts`): the revenge summon swell, the blood-landing boom, slam thud, footfall thumps, return tone and ready chime. These use oscillators and filtered noise, with no file.

Good candidates to keep synthesized or move to synthesis (not decided):
- UI blips and confirms.
- Tonal stingers (a level or meter reaching full, a rising chime).
- Wind and whoosh beds, when they are noise-shaped.
- Simple impacts with a body (sub thud, click).

Keep sampled:
- Ambience beds and music (the bulk of the weight).
- Voices, grunts and murmur.
- Animals (fauna).
- Blood, wood and cloth textures.

## Rule of thumb

Synthesize when the sound is a tone, a sweep or a noise burst with a short envelope. Sample when the sound has a real-world texture or speech. Measure both before deciding: the memory cost of a decoded sample and the per-play CPU of a synth chain, with headless numbers treated as relative only.

## Open

- Measure the decoded RAM of the current sound-effect pool and the CPU cost of one synth chain on a real GPU and CPU. No numbers yet.
- Pick the first two sound effects to try as synthesis (for example the UI click and one stinger), and compare them by ear on the host.
