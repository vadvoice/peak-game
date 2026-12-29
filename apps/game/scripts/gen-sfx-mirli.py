#!/usr/bin/env python3
"""Generate game SFX with the local Mirli server (open-weight Stable Audio 3.0 SFX, no paid API).

Needs the Mirli server running on 127.0.0.1:17494 (`npx mirli` in the Mirli checkout) and the
audiocpp-stable-audio-3-sfx model installed. Raw takes go to refs/assets/audio/mirli/ (gitignored);
trimmed, -3 dBFS peak clips go to apps/game/public/audio/sfx/hit/ (hit) or sfx/ (keg, cannon),
under the names the code uses.
Run: python3 apps/game/scripts/gen-sfx-mirli.py [hit|keg|cannon]   (default: hit)
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

API = "http://127.0.0.1:17494"
MODEL = "audiocpp-stable-audio-3-sfx"
ROOT = Path(__file__).resolve().parents[3]
RAW = ROOT / "refs/assets/audio/mirli"
SFX = ROOT / "apps/game/public/audio/sfx"
TRIM = "silenceremove=start_periods=1:start_threshold=-30dB,areverse,silenceremove=start_periods=1:start_threshold=-30dB,areverse"

# Explosive barrel: a from-scratch boom with splinters; two variants so the pool does not repeat one clip.
KEG: dict[str, tuple[str, float, float]] = {
    "sfx_keg_blast_01": ("wooden barrel explodes, deep punchy boom with a fiery whump and wood splinters scattering, arcade game sound, short tail", 2.0, 0.2),
    "sfx_keg_blast_02": ("gunpowder keg blast, sharp crack then rolling low boom, crackling debris and cracking planks falling, arcade game sound", 2.0, 0.2),
    # sfx_keg_tick_tock_01 is not in this set: it is synthesised with ffmpeg aevalsrc (see its manifest row).
}

# Cannon set: taking, carrying, putting back, loading, ramming, aiming ratchet, fuse, wheels, firing, impacts.
# Every set is (prompt, seconds, minimum take length); clicks need a lower minimum than the 0.2 s default.
CANNON: dict[str, tuple[str, float, float]] = {
    "cannon_carry_01": ("heavy iron cannon being lifted and carried by men, metal clank and rope creak, short, dry", 1.2, 0.2),
    "cannon_pickup_clack_01": ("heavy iron object set down on wooden planks, short metallic clack, dry", 0.8, 0.2),
    "cannon_load_thud_01": ("heavy iron cannonball dropped into a cannon muzzle, dull thud on wood, dry", 1.0, 0.2),
    "cannon_ram_01": ("iron ramrod pushed down a cannon barrel, metallic knock and drag, short, dry", 1.0, 0.2),
    "cannon_boom_01": ("historical black powder cannon fires, deep punchy boom with a sharp crack and rolling tail, dry", 2.0, 0.2),
    "cannon_boom_02": ("large cannon blast, low thump with crackling smoke rumble, arcade game sound, short tail", 2.0, 0.2),
    "cannon_impact_thud_01": ("cannonball hitting a wooden fort palisade, heavy wood crack and thud, short", 1.0, 0.2),
    "cannon_detent_01": ("small metal ratchet click, precise wheel notch, very short, dry", 0.3, 0.02),
    "cannon_fuse_hiss_01": ("burning fuse sizzle, steady short crackle hiss", 1.2, 0.2),
    "cannon_wheel_roll_01": ("wooden cart wheels with iron rims rolling on dirt, short rumble", 1.0, 0.2),
}

# Melee hit layer: stylised thuds and squelches on a real material (wood, cloth, flesh).
HIT: dict[str, tuple[str, float, float]] = {
    "hit_blunt_01": ("dull low thud of a fist into a padded sack, soft wet squish, cartoonish but grounded, dry, with a short decaying tail", 1.0, 0.2),
    "hit_blunt_02": ("quick blunt body hit, wet cloth slap with a small rubbery squelch, dry, with a short decaying tail", 1.0, 0.2),
    "hit_blunt_03": ("heavy blunt body hit, dull thud with a bubbly wobble tail, dry, with a short decaying tail", 1.2, 0.2),
    "hit_blade_flesh_02": ("wet blade slice into soft meat, squelch and tiny bubble burst, short, dry, with a short decaying tail", 1.0, 0.2),
    "hit_wood_01": ("wooden plank smack, hollow thock with a bouncy wobble, dry, with a short decaying tail", 1.0, 0.2),
    "hit_wood_02": ("wooden crate crack, hollow knock with a small bubble pop, dry, with a short decaying tail", 1.0, 0.2),
    "hit_wood_03": ("heavy wooden barrel bonk, deep hollow thock with a squelchy bounce, dry, with a short decaying tail", 1.2, 0.2),
}


def call(method: str, path: str, body: dict | None = None) -> dict:
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(API + path, data=data, method=method,
                                 headers={"Content-Type": "application/json", "X-Soundbox": "1"})
    with urllib.request.urlopen(req, timeout=60) as resp:
        return json.load(resp)


class TakeTooShort(Exception):
    pass


def generate(name: str, prompt: str, seconds: float, min_len: float) -> Path:
    for attempt in range(1, 4):
        try:
            return take(name, prompt, seconds, min_len)
        except TakeTooShort:
            print(f"  {name}: all takes too short, retry {attempt}", file=sys.stderr)
    sys.exit(f"{name}: no usable take after 3 attempts; reword the prompt")


def take(name: str, prompt: str, seconds: float, min_len: float) -> Path:
    # The model returns short one-shots (a single take can be a 0.06 s click), so ask for three
    # and keep the longest take that still has a real body.
    job = call("POST", "/api/generate", {"model": MODEL, "prompt": prompt, "duration_s": seconds, "variations": 3})["job_id"]
    for _ in range(120):  # 120 polls at 5 s: about 10 minutes
        st = call("GET", f"/api/jobs/{job}")
        if st["status"] == "done":
            takes = [call("GET", f"/api/sounds/{sid}") for sid in st["result"]["sounds"]]
            takes = [t for t in takes if t["duration_s"] >= min_len]
            if not takes:
                raise TakeTooShort()
            best = max(takes, key=lambda t: t["duration_s"])
            RAW.mkdir(parents=True, exist_ok=True)
            raw = RAW / f"{name}.wav"
            with urllib.request.urlopen(API + best["file"], timeout=60) as resp:
                raw.write_bytes(resp.read())
            return raw
        if st["status"] in ("failed", "error"):
            sys.exit(f"{name}: generation failed: {st.get('error')}")
        time.sleep(5)
    sys.exit(f"{name}: timed out waiting for job {job}")


def process(raw: Path, dest: Path) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(suffix=".wav")
    os.close(fd)
    tmp = Path(tmp_name)
    subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-i", str(raw), "-af", TRIM, "-ar", "44100", str(tmp)], check=True)
    vd = subprocess.run(["ffmpeg", "-hide_banner", "-i", str(tmp), "-af", "volumedetect", "-f", "null", "-"], capture_output=True, text=True).stderr
    peak = float(next(l.split("max_volume:")[1].split(" dB")[0] for l in vd.splitlines() if "max_volume" in l))
    subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-i", str(tmp), "-af", f"volume={-3 - peak:.2f}dB", "-ar", "44100", "-b:a", "128k", str(dest)], check=True)
    tmp.unlink()
    if dest.stat().st_size < 1000:
        sys.exit(f"{dest.name}: silent or empty output, regenerate this slot")


def main() -> None:
    sets = {"hit": (HIT, SFX / "hit"), "keg": (KEG, SFX), "cannon": (CANNON, SFX)}
    which = sys.argv[1] if len(sys.argv) > 1 else "hit"
    clips, out = sets[which]
    for name, (prompt, seconds, min_len) in clips.items():
        raw = generate(name, prompt, seconds, min_len)
        process(raw, out / f"{name}.mp3")
        print(f"  {name}.mp3")


if __name__ == "__main__":
    main()
