# ADR-005: Audio bus graph, loop layers and one mix table

**Status:** Accepted; amended (layered co-op one-shots, shuffle bag)

## Context

Runtime audio is plain Web Audio (no audio library, no engine). Before this decision, buses existed, but each module ran its own loader, its own loop crossfade and its own duck. Loops recorded their state before the file loaded and never retried. Most voice variants never played (first loaded clip only). Combat and hostile one-shots shared one `sfx` bus with no per-bus limit, and the hero's hit could be dropped by the crowd throttle.

## Decision

1. **One graph.** `audio/context.ts`: buses `sfx`, `combat`, `hostile` (both feed `sfx`), `ambience`, `music`, `voice`, `ui` → `master` → a `DynamicsCompressorNode` safety limiter → destination. Base gains, voice caps, duck depths and limiter settings live in `AUDIO_MIX` (`packages/game-config/src/AudioConfig.ts`).
2. **One buffer store.** `audio/buffers.ts` holds every decoded clip by name. Loaders do not keep their own maps.
3. **Loops use a layer.** `audio/loopLayer.ts`: `set(name, gain)` crossfades on its own source and gain. A loop that is still loading starts when it arrives, if still wanted. Music, ambience bed, overlay and river each own a layer.
4. **Ducking is on the bus gain.** `audio/duck.ts` dips the `music` and `ambience` bus gains, so it never fights a loop's crossfade. Triggers are keys of `AUDIO_MIX.duck`.
5. **Voice pools per bus.** Each bus has a cap. The `combat` bus stops its oldest live voice when full (`stealOnFull`). Other buses keep dropping new plays. Voice steals identify their source, so a stopped source cannot free the new owner.
6. **Hero blows skip the crowd window.** Only other fighters are throttled.

## Consequences

- Gain and timing values are tunables in `AUDIO_MIX`; per-clip levels stay in `sfx.ts`, `worldAudio.ts` and `AudioConfig.ts` pools.
- The limiter has no makeup gain (Web Audio's compressor does not add one), so it only changes output when peaks exceed its threshold.
- Versions: Web Audio API, a platform feature. No library version is pinned.
- Amendment (2026-12-29): layered one-shots are built as runtime layers, with no offline mixing, for co-op only (`audio/layeredSfx.ts`, `COOP_LAYERS` in `AudioConfig.ts`). Variant picks use a shuffle bag (`audio/shuffleBag.ts`).
- Not built: positional audio, combat-state music stems. Those are later phases.

## References

- `apps/game/src/audio/` (context, buffers, voices, loopLayer, duck, music, ambience, sfx, worldAudio)
- `docs/references/audio/indie-sound-tips.md` (mix and ducking guidance)
