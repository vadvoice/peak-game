#!/usr/bin/env python3
"""Download curated CC0 one-shots + beds from Freesound into public/audio subfolders."""
from __future__ import annotations

import json
import os
import subprocess
import sys
import time
import urllib.parse
import urllib.request

API = "https://freesound.org/apiv2"
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "../../.."))
SCRATCH = os.path.join(ROOT, "apps/game/scripts/_audio_scratch")
# (role_id, rel_path_under_public_audio, freesound_id)
PICKS: list[tuple[str, str, int]] = [
    # Hostile melee — paths match apps/game/src/audio/hostileSfx.ts (not hero whoosh_*)
    ("sfx.hostile.whoosh_light", "sfx/hostile/whoosh_light_01.mp3", 475132),
    ("sfx.hostile.whoosh_light", "sfx/hostile/whoosh_light_02.mp3", 733888),
    ("sfx.hostile.whoosh_heavy", "sfx/hostile/whoosh_heavy_01.mp3", 485277),
    ("sfx.hostile.whoosh_heavy", "sfx/hostile/whoosh_heavy_02.mp3", 475133),
    ("sfx.hostile.impact_shield", "sfx/hostile/impact_shield_01.mp3", 641896),
    ("sfx.hostile.impact_shield", "sfx/hostile/impact_shield_02.mp3", 641895),
    ("sfx.hostile.impact_armor", "sfx/hostile/impact_armor_01.mp3", 326841),
    ("sfx.hostile.impact_armor", "sfx/hostile/impact_armor_02.mp3", 326787),
    ("sfx.hostile.block", "sfx/hostile/block_01.mp3", 873756),
    ("sfx.hostile.block", "sfx/hostile/block_02.mp3", 641895),
    ("sfx.hostile.windup_telegraph", "sfx/hostile/windup_telegraph_01.mp3", 577620),
    ("sfx.hostile.windup_telegraph", "sfx/hostile/windup_telegraph_02.mp3", 107590),
    ("sfx.hostile.windup_telegraph", "sfx/hostile/windup_heavy_01.mp3", 485277),
    ("sfx.hostile.windup_telegraph", "sfx/hostile/windup_heavy_02.mp3", 59992),
    ("sfx.hostile.hurt_grunt", "sfx/hostile/hurt_grunt_01.mp3", 547201),
    ("sfx.hostile.hurt_grunt", "sfx/hostile/hurt_grunt_02.mp3", 547205),
    ("sfx.hostile.death_fall", "sfx/hostile/death_fall_01.mp3", 614064),
    ("sfx.hostile.death_fall", "sfx/hostile/death_fall_02.mp3", 346694),
    ("sfx.hostile.alert_stub", "sfx/hostile/alert_stub_01.mp3", 57204),
    # Fauna — faunaSfx.ts forest_* / hub_* alert|return pools only
    ("sfx.fauna.forest_alert", "sfx/fauna/forest_alert_01.mp3", 690392),
    ("sfx.fauna.forest_alert", "sfx/fauna/forest_alert_02.mp3", 872635),
    ("sfx.fauna.forest_return", "sfx/fauna/forest_return_01.mp3", 499679),
    ("sfx.fauna.forest_return", "sfx/fauna/forest_return_02.mp3", 503516),
    ("sfx.fauna.hub_alert", "sfx/fauna/hub_alert_01.mp3", 847404),
    ("sfx.fauna.hub_alert", "sfx/fauna/hub_alert_02.mp3", 475480),
    ("sfx.fauna.hub_return", "sfx/fauna/hub_return_01.mp3", 513557),
    ("sfx.fauna.hub_return", "sfx/fauna/hub_return_02.mp3", 475479),
    # NPC ambient (voice / POI tint)
    ("sfx.npc.village_murmur", "sfx/npc/poi_village_murmur_02.mp3", 466767),
    # Beds
    ("amb.dnipro", "ambience/amb_dnipro_a.mp3", 728092),
    ("amb.forest_steppe", "ambience/amb_forest_steppe_b.mp3", 274498),
]


def token() -> str:
    t = os.environ.get("FREESOUND_API_KEY", "")
    if not t:
        print("FREESOUND_API_KEY unset", file=sys.stderr)
        sys.exit(1)
    return t


def fetch_meta(sound_id: int) -> dict:
    req = urllib.request.Request(
        f"{API}/sounds/{sound_id}/",
        headers={"Authorization": f"Token {token()}"},
    )
    with urllib.request.urlopen(req, timeout=60) as resp:
        return json.load(resp)


def download_preview(sound_id: int, dest: str) -> dict:
    meta = fetch_meta(sound_id)
    url = meta.get("previews", {}).get("preview-hq-mp3") or meta.get("previews", {}).get("preview-lq-mp3")
    if not url:
        raise RuntimeError(f"no preview for {sound_id}")
    part = dest + ".part"
    urllib.request.urlretrieve(url, part)
    os.rename(part, dest)
    return meta


def normalize_one_shot(src: str, dest: str) -> None:
    filt = "silenceremove=start_periods=1:start_threshold=-45dB:stop_periods=1:stop_threshold=-45dB,loudnorm=I=-24:TP=-1:LRA=11"
    subprocess.run(
        [
            "ffmpeg",
            "-hide_banner",
            "-loglevel",
            "error",
            "-y",
            "-i",
            src,
            "-af",
            filt,
            "-ar",
            "44100",
            "-b:a",
            "128k",
            dest,
        ],
        check=True,
    )


def normalize_loop(src: str, dest: str) -> None:
    filt = "dynaudnorm=f=75:g=15"
    subprocess.run(
        [
            "ffmpeg",
            "-hide_banner",
            "-loglevel",
            "error",
            "-y",
            "-i",
            src,
            "-af",
            filt,
            "-ar",
            "44100",
            "-b:a",
            "160k",
            dest,
        ],
        check=True,
    )


def main() -> None:
    os.makedirs(SCRATCH, exist_ok=True)
    manifest_notes: list[dict] = []
    for role_id, rel_path, sound_id in PICKS:
        dest = os.path.join(ROOT, "apps/game/public/audio", rel_path)
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        if os.path.isfile(dest) and os.path.getsize(dest) > 512:
            print(f"skip {rel_path}")
            continue
        base = os.path.splitext(os.path.basename(rel_path))[0]
        raw = os.path.join(SCRATCH, f"{base}_raw.mp3")
        try:
            time.sleep(0.35)
            meta = download_preview(sound_id, raw)
            is_loop = rel_path.startswith("ambience/")
            if is_loop:
                normalize_loop(raw, dest)
            else:
                normalize_one_shot(raw, dest)
            username = meta.get("username", "CC0")
            manifest_notes.append(
                {
                    "role_id": role_id,
                    "rel_path": rel_path,
                    "sound_id": sound_id,
                    "name": meta.get("name", ""),
                    "username": username,
                }
            )
            print(f"ok {rel_path} <- #{sound_id}")
        except Exception as e:
            print(f"FAIL {rel_path} #{sound_id}: {e}", file=sys.stderr)
    out = os.path.join(SCRATCH, "world_sfx_manifest_seed.json")
    with open(out, "w", encoding="utf-8") as f:
        json.dump(manifest_notes, f, indent=2)
    print(f"wrote {out} ({len(manifest_notes)} entries)")


if __name__ == "__main__":
    main()