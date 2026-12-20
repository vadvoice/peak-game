#!/usr/bin/env python3
"""Download CC0 ambience/music previews from Freesound into public/audio (API key from env)."""
from __future__ import annotations

import json
import os
import subprocess
import sys
import urllib.parse
import urllib.request

API = "https://freesound.org/apiv2"


def search_cc0(query: str, **extra: str) -> list[dict]:
    token = os.environ.get("FREESOUND_API_KEY", "")
    if not token:
        print("FREESOUND_API_KEY unset; skip beds", file=sys.stderr)
        return []
    flt = 'license:"Creative Commons 0"'
    if "duration" in extra:
        lo, _, hi = extra["duration"].partition(" TO ")
        flt += f" duration:[{lo} TO {hi}]"
    qs = urllib.parse.urlencode({"query": query, "filter": flt, "page_size": 5, "sort": "rating_desc"})
    req = urllib.request.Request(
        f"{API}/search/text/?{qs}",
        headers={"Authorization": f"Token {token}"},
    )
    with urllib.request.urlopen(req, timeout=60) as resp:
        data = json.load(resp)
    return data.get("results", [])


def download_preview(sound_id: int, dest: str) -> None:
    token = os.environ.get("FREESOUND_API_KEY", "")
    req = urllib.request.Request(
        f"{API}/sounds/{sound_id}/",
        headers={"Authorization": f"Token {token}"},
    )
    with urllib.request.urlopen(req, timeout=60) as resp:
        meta = json.load(resp)
    url = meta.get("previews", {}).get("preview-hq-mp3") or meta.get("previews", {}).get("preview-lq-mp3")
    if not url:
        raise RuntimeError(f"no preview for {sound_id}")
    urllib.request.urlretrieve(url, dest + ".part")
    os.rename(dest + ".part", dest)
    print(f"  id={sound_id} name={meta.get('name', '')[:60]} -> {dest}")


def loudnorm_mp3(src: str, dest: str) -> None:
    # dynaudnorm: fast one-pass leveling for long ambience/music loops.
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


# Phase A beds: (output base, folder, freesound_id or None, fallback search query).
PICKS: list[tuple[str, str, int | None, str]] = [
    ("amb_forest_steppe_a", "ambience", 487183, "birds wind meadow"),
    ("amb_fort_approach_a", "ambience", 624737, "trees creaking wind"),
    ("amb_hub_village_a", "ambience", 729235, "meadow summer birds"),
    ("amb_camp_a", "ambience", 809834, "camp fire crackle"),
    ("mus_hub_a", "music", 449812, "acoustic guitar calm instrumental"),
    ("mus_skirmish_a", "music", 534623, "percussion loop tense instrumental"),
]


def main() -> None:
    root = os.path.abspath(os.path.join(os.path.dirname(__file__), "../../.."))
    for base, folder, sound_id, fallback_q in PICKS:
        dest_dir = os.path.join(root, "apps/game/public/audio", folder)
        os.makedirs(dest_dir, exist_ok=True)
        dest = os.path.join(dest_dir, f"{base}.mp3")
        scratch = os.path.join(root, "apps/game/scripts/_audio_scratch", f"{base}_raw.mp3")
        os.makedirs(os.path.dirname(scratch), exist_ok=True)
        candidates: list[dict] = []
        if sound_id is not None:
            candidates.append({"id": sound_id})
        candidates.extend(search_cc0(fallback_q))
        for hit in candidates:
            try:
                sid = int(hit["id"])
                download_preview(sid, scratch)
                loudnorm_mp3(scratch, dest)
                meta_path = os.path.join(root, "apps/game/scripts/_audio_scratch", f"{base}.json")
                with open(meta_path, "w", encoding="utf-8") as f:
                    json.dump(hit, f, indent=2)
                break
            except Exception as e:
                print(f"  try {hit.get('id')} failed: {e}", file=sys.stderr)
        else:
            print(f"skip {base}: downloads failed", file=sys.stderr)


if __name__ == "__main__":
    main()