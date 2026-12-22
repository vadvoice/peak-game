#!/usr/bin/env python3
"""Patch asset-manifest.json rows for audio identity redo (Kenney + CC0 beds)."""
from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
MANIFEST = ROOT / "docs/art/asset-manifest.json"

KENNEY = {
    "kind": "third_party",
    "name": "Kenney.nl CC0 audio packs",
    "url": "https://kenney.nl/assets/category:Audio",
    "author": "Kenney",
}

KENNEY_NOTES = {
    "whoosh_a": "RPG Audio knifeSlice.ogg — sfx.melee.whoosh",
    "whoosh_b": "RPG Audio chop.ogg",
    "whoosh_c": "RPG Audio knifeSlice2.ogg",
    "impact_a": "Impact Sounds impactMetal_medium_001.ogg",
    "impact_b": "Impact Sounds impactMetal_light_002.ogg",
    "impact_c": "Impact Sounds impactWood_medium_001.ogg",
    "hurt": "Impact Sounds impactSoft_medium_000.ogg — hurt react",
    "hurt_b": "Impact Sounds impactSoft_medium_002.ogg",
    "windup": "RPG Audio drawKnife1.ogg",
    "windup_b": "RPG Audio drawKnife2.ogg",
    "death": "Impact Sounds impactSoft_heavy_003.ogg — body fall",
    "victory": "Music Jingles jingles_PIZZI05.ogg — win stinger",
    "horn_a": "Impact Sounds impactBell_heavy_001.ogg",
    "horn_b": "Impact Sounds impactBell_heavy_003.ogg",
    "sfx_foot_dirt_walk_01": "RPG Audio footstep00.ogg",
    "sfx_foot_dirt_walk_02": "RPG Audio footstep01.ogg",
    "sfx_foot_dirt_walk_03": "RPG Audio footstep02.ogg",
    "sfx_prop_break_01": "Impact Sounds impactWood_heavy_000.ogg",
    "sfx_prop_break_02": "Impact Sounds impactPlank_medium_001.ogg",
}

NEW_ROWS = [
    {
        "id": "shipped-sfx-order_follow_01",
        "path": "apps/game/public/audio/sfx/order_follow_01.mp3",
        "role": "sfx",
        "source": {
            "kind": "third_party",
            "name": "Kenney Voiceover Pack — hurry_up.ogg",
            "url": "https://kenney.nl/assets/voiceover-pack",
            "author": "Kenney",
        },
        "license": "CC0-1.0",
        "ai_generated": False,
        "notes": "Order bark stub Follow; voice bus.",
    },
    {
        "id": "shipped-sfx-order_hold_01",
        "path": "apps/game/public/audio/sfx/order_hold_01.mp3",
        "role": "sfx",
        "source": {
            "kind": "third_party",
            "name": "Kenney Voiceover Pack — hold.ogg",
            "url": "https://kenney.nl/assets/voiceover-pack",
            "author": "Kenney",
        },
        "license": "CC0-1.0",
        "ai_generated": False,
        "notes": "Order bark stub Hold; voice bus.",
    },
    {
        "id": "shipped-sfx-order_charge_01",
        "path": "apps/game/public/audio/sfx/order_charge_01.mp3",
        "role": "sfx",
        "source": {
            "kind": "third_party",
            "name": "Kenney Voiceover Pack — war_go_go_go.ogg",
            "url": "https://kenney.nl/assets/voiceover-pack",
            "author": "Kenney",
        },
        "license": "CC0-1.0",
        "ai_generated": False,
        "notes": "Order bark stub Charge; voice bus.",
    },
    {
        "id": "shipped-amb-hub_village_a",
        "path": "apps/game/public/audio/ambience/amb_hub_village_a.mp3",
        "role": "ambience",
        "source": {
            "kind": "third_party",
            "name": "Freesound #729235 — Meadow in summer 2",
            "url": "https://freesound.org/s/729235/",
            "author": "CC0",
        },
        "license": "CC0-1.0",
        "ai_generated": False,
        "notes": "amb.hub_village overlay near well; dynaudnorm bake.",
    },
    {
        "id": "shipped-amb-camp_a",
        "path": "apps/game/public/audio/ambience/amb_camp_a.mp3",
        "role": "ambience",
        "source": {
            "kind": "third_party",
            "name": "Freesound #809834 — Camp fire #2",
            "url": "https://freesound.org/s/809834/",
            "author": "CC0",
        },
        "license": "CC0-1.0",
        "ai_generated": False,
        "notes": "amb.camp overlay at south meadow fire POI.",
    },
]


def main() -> None:
    data = json.loads(MANIFEST.read_text(encoding="utf-8"))
    by_path: dict[str, dict] = {row["path"]: row for row in data}

    for row in data:
        base = Path(row["path"]).name.replace(".mp3", "")
        if base in KENNEY_NOTES and row.get("role") == "sfx":
            row["source"] = dict(KENNEY)
            row["notes"] = KENNEY_NOTES[base]
            row["license"] = "CC0-1.0"

    for row in NEW_ROWS:
        if row["path"] not in by_path:
            data.append(row)

    # Patch fort + skirmish if scratch meta exists
    scratch = ROOT / "apps/game/scripts/_audio_scratch"
    for name, manifest_id, path_suffix in [
        ("amb_fort_approach_a", "shipped-amb-fort_approach_a", "ambience/amb_fort_approach_a.mp3"),
        ("mus_skirmish_a", "shipped-mus-skirmish_a", "music/mus_skirmish_a.mp3"),
    ]:
        meta_f = scratch / f"{name}.json"
        if not meta_f.exists():
            continue
        hit = json.loads(meta_f.read_text())
        for row in data:
            if row.get("id") == manifest_id:
                row["source"] = {
                    "kind": "third_party",
                    "name": f"Freesound #{hit['id']} — {hit.get('name', '')[:80]}",
                    "url": f"https://freesound.org/s/{hit['id']}/",
                    "author": hit.get("username", "CC0"),
                }
                row["notes"] = f"Audio identity redo; CC0 bed {path_suffix}."

    MANIFEST.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print("manifest updated", len(data), "rows")


if __name__ == "__main__":
    main()