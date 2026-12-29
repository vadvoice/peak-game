#!/usr/bin/env python3
"""Synthesise the swamp step one-shots (proof of concept, no third-party audio).

One step = squelch (sink) + pop (lift) + a short pentatonic bubble tail.
Writes WAV in a temp dir, then bakes each variant to mp3 with the same trim and
loudness filter as bake-audio-from-refs.sh. Output names: sfx_foot_swamp_01..03.mp3.

Run from apps/game: python3 scripts/synth-swamp-steps.py
"""
import math
import os
import random
import subprocess
import tempfile
import wave
from pathlib import Path

SR = 44100
ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "public" / "audio" / "sfx"
FILTER = (
    "silenceremove=start_periods=1:start_threshold=-50dB,areverse,"
    "silenceremove=start_periods=1:start_threshold=-50dB,areverse,"
    "loudnorm=I=-24:TP=-1:LRA=11"
)
# C major pentatonic, one octave above the squelch: bubble plop pitches.
PENTA = [523.25, 587.33, 659.25, 783.99, 880.0]
VARIANTS = [  # (seed, overall pitch factor)
    (11, 0.97),
    (23, 1.00),
    (37, 1.04),
]
DUR = 0.55


def env_exp(t, rate, attack=0.004):
    a = min(1.0, t / attack) if attack > 0 else 1.0
    return a * math.exp(-rate * t)


def squelch(n, rng, k):
    """Wet sink: low-passed brown noise over a falling sub glide."""
    out = [0.0] * n
    brown, lp = 0.0, 0.0
    for i in range(n):
        t = i / SR
        brown = max(-1.0, min(1.0, brown + rng.uniform(-0.08, 0.08)))
        cutoff = 1400.0 * math.exp(-6.0 * t) + 260.0
        alpha = 1 - math.exp(-2 * math.pi * cutoff / SR)
        lp += alpha * (brown - lp)
        noise = lp * 3.2 * env_exp(t, 13.0)
        # Sub glide 80 Hz -> ~60 Hz with a quick drop at the sink.
        phase = 2 * math.pi * (60.0 * t + 22.0 * (1 - math.exp(-14.0 * t)) / 14.0) * k
        sub = 0.55 * math.sin(phase) * env_exp(t, 9.0)
        out[i] = noise * 0.7 + sub
    return out


def pop(n, start, f0, f1, rate, amp):
    """Tonal plop: sine that sweeps up quickly, then decays."""
    out = [0.0] * n
    s0 = int(start * SR)
    m = int(0.09 * SR)
    phase = 0.0
    for j in range(m):
        if s0 + j >= n:
            break
        t = j / SR
        f = f0 + (f1 - f0) * min(1.0, t / 0.04)
        phase += 2 * math.pi * f / SR
        out[s0 + j] += amp * math.sin(phase) * env_exp(t, rate, attack=0.002)
    return out


def mix(a, b):
    return [x + y for x, y in zip(a, b)]


def baritone(n, f0, rng):
    """Voiced 'hmm' of a heavy man: harmonics shaped by two vowel-like formants, slow attack and release."""
    out = [0.0] * n
    f1, f2 = 620.0, 1100.0  # rough 'uh' formants
    harmonics = []
    for h in range(1, 19):
        f = f0 * h
        amp = (1.0 / h) * (math.exp(-((f - f1) / 260.0) ** 2) + 0.6 * math.exp(-((f - f2) / 320.0) ** 2) + 0.05)
        harmonics.append((f, amp))
    phase = [rng.uniform(0, 2 * math.pi) for _ in harmonics]
    for i in range(n):
        t = i / SR
        glide = 1.0 - 0.03 * min(1.0, t / 0.25)  # settles slightly, like a grounded voice
        env = min(1.0, t / 0.06) * math.exp(-max(0.0, t - 0.18) * 7.0)
        acc = 0.0
        for k, (f, amp) in enumerate(harmonics):
            acc += amp * math.sin(phase[k] + 2 * math.pi * f * glide * t)
        out[i] = acc * env
    return out


def thud(n):
    """Low body of the step: a short falling sine under the voice."""
    out = [0.0] * n
    phase = 0.0
    for i in range(n):
        t = i / SR
        f = 45.0 + 25.0 * math.exp(-t * 18.0)
        phase += 2 * math.pi * f / SR
        out[i] = 0.9 * math.sin(phase) * env_exp(t, 9.0, attack=0.002)
    return out


def build_step(seed, factor):
    """One regular step: squelch sink, quiet lift pop and a fixed quiet tail (the 'even' version)."""
    rng = random.Random(seed)
    n = int(DUR * SR)
    body = squelch(n, rng, factor)
    lift = pop(n, 0.20, 320.0 * factor, 700.0 * factor, 38.0, 0.16)
    out = mix(body, lift)
    # Fixed, quiet tail: two plops on the same two pentatonic notes every step.
    for plop_t, note, amp in [(0.32, PENTA[1], 0.06), (0.40, PENTA[3], 0.035)]:
        f0 = note * factor
        out = mix(out, pop(n, plop_t, f0, f0 * 1.5, 55.0, amp))
    # Soft onset: no click or bang at the start of the step (fade in over ~80 ms).
    fade = int(0.080 * SR)
    out = [x * min(1.0, i / fade) for i, x in enumerate(out)]
    peak = max(1e-9, max(abs(x) for x in out))
    return [x / peak * 0.9 for x in out]


def write_wav(path, samples):
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        frames = bytearray()
        for x in samples:
            v = int(max(-1.0, min(1.0, x)) * 32767)
            frames += v.to_bytes(2, "little", signed=True)
        w.writeframes(bytes(frames))


def main():
    tmp = Path(tempfile.mkdtemp(prefix="swamp-steps-"))
    try:
        for i, (seed, factor) in enumerate(VARIANTS, start=1):
            wav = tmp / f"swamp_{i:02d}.wav"
            write_wav(wav, build_step(seed, factor))
            dest = OUT / f"sfx_foot_swamp_{i:02d}.mp3"
            subprocess.run(
                ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-i", str(wav),
                 "-af", FILTER, "-ar", "44100", "-b:a", "128k", str(dest)],
                check=True,
            )
            print(f"  {dest.name}")
    finally:
        for f in tmp.glob("*"):
            f.unlink()
        tmp.rmdir()


if __name__ == "__main__":
    main()
