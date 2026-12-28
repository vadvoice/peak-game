# Indie sound tips

Reference notes from a budget-focused indie game audio article, with two sound designers' advice (Minh Ho, Julien Matthey). Each tip has a status line for Peak. Figures from the article are quoted as its own claims; Peak status is our reading of the repo, not a measurement.

## Sources

- Free and cheap libraries: Sonniss (yearly GDC royalty-free packs), Incompetech (CC music by genre), Pixel Prospector (list of free music and SFX), freesound.org (CC0 and CC-BY recordings, quality varies).
- Professional themed libraries are worth a small budget for the core sounds of a theme (fantasy, horror, sci-fi).
- Peak status: Kenney CC0 packs are the main source (see [README](README.md)). Freesound is used only for ambience, music, animals and voices. Sonniss is listed as allowed in the strategy doc but not used yet.

## Priorities

- **Gameplay feedback first.** UI, attacks, hits and anything that tells the player what happened must be the best-quality sounds. Ambient detail (bushes, bumping walls) can be cut to ship.
  - Peak status: matches. Hit layer and hostile feedback are the focus. Dust and bush-level detail are not a priority.
- **Sound gives cues.** Sound warns of things not yet visible (an enemy behind a wall, an NPC inside a building).
  - Peak status: partly. Alert call and hostile whoosh exist. Off-screen cues for hidden enemies are not built.
- **Music sets pace and emotion.** A soundtrack is worth more than many small effects when budget is tight.
  - Peak status: two music loops and five beds. No cue system that reacts to combat yet beyond the spirit chime.

## Budget

- Indie studios in the article spent about 5% to 15% of their budget on sound and music. Voice acting and an orchestra push it higher.
- Peak status: no budget set. The number is a planning input for the sound-design doc, not a tunable.

## Process

- **Learn the basics yourself.** You will implement the sounds and need to brief a composer or sound designer.
- **Include sound early and test it in-game.** A sound that works alone can be buried by music or annoy players. Check punch, length against the animation, and loop seams in the game, not in a DAW.
  - Peak status: matches. Host listen is the test gate in the phase log.
- **List every sound from the start and track status with a colour code.** The article's example: red for missing, orange for not working, yellow for needs changes, green for final.
  - Peak status: the manifest records what exists; there is no missing/needs-change status. Adopt the colour code in the audio README table when the sound list grows.
- **Study other games with a headset, eyes closed at times.** Listen as an analysis, not just play.

## Mix and length

- **Keep It Sweet and Short.** Cut trailing audio so each sound is as short as it can be. Long tails add up in the mix and cost voices at runtime. Reverb can hide a cut at runtime. Footsteps in the article are under a third of a second.
  - Peak status: matches for one-shots. The bake trims silence at both ends. The onset check (`check-audio`) guards the start. Tail length is not checked yet.
- **Export quiet.** Export individual files 9 to 12 dB below full scale so stacked sounds don't clip the mix. Start low and the mix is balanced from the start.
  - Peak status: the bake normalises loudness to a fixed target (-24 LUFS) and true peak. Stacking headroom is not checked. Worth measuring in the mix before tuning `hitSfxGain` values.
- **Blend key and tonality.** Sound effects should respect the music key so they do not clash. Music can be diegetic, with the world sound carrying the rhythm.
  - Peak status: not checked. Only relevant when new music is added.

## Recording and masters

- **Keep lossless masters, ship compressed files.** The article's sound designer wants 44.1 kHz, 16-bit lossless files in the library. Shipping can use compressed files.
  - Peak status: Kenney sources are ogg in `refs/assets/audio/`; shipped files are mp3 at 128 kbps. That fits the rule: masters stay in refs, the game ships mp3.
- **Record your own.** A semi-pro recorder (the article names the Zoom H4N) gives sounds no library has. It takes time but leads to unexpected results.
  - Peak status: not used. Candidate for the sword-on-flesh and shield gaps if no CC0 clip fits.

## Naming

- **Use keyword names.** Put the category and the key words in the file name so a file explorer search finds it: `AMB_INT_Airport 04 - ...`. Names work in any tool; metadata works only in some.
  - Peak status: matches. Names are snake_case with a category prefix (`hit_`, `hostile_`, `amb_`, `mus_`, `fauna`). Mapping lives in `packages/game-config/src/AudioConfig.ts`.

## Action items (not done)

- Add a status column (missing, needs change, final) to the audio README table.
- Add a tail-length check to `check-audio` (cap per category) so long tails are caught.
- Measure how many simultaneous hit and hostile sounds stack before clipping, then decide on the export level.
- Decide if Sonniss packs replace any Kenney gaps (sword-on-flesh, shield) before recording our own.
