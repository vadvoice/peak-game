#!/usr/bin/env bash
# Bake Kenney CC0 hit one-shots from refs/assets/audio into apps/game/public/audio/sfx/hit/.
# Trims silence at both ends so the sound starts on the contact frame (see audio/hitSfx.ts).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
REFS="$ROOT/refs/assets/audio"
OUT="$ROOT/apps/game/public/audio/sfx/hit"
FILTER='silenceremove=start_periods=1:start_threshold=-50dB,areverse,silenceremove=start_periods=1:start_threshold=-50dB,areverse,loudnorm=I=-24:TP=-1:LRA=11'
IMP="$REFS/impact-sounds/Audio"

bake() {
  local src="$1" dest="$2"
  ffmpeg -hide_banner -loglevel error -y -i "$src" -af "$FILTER" -ar 44100 -b:a 128k "$OUT/$dest"
  echo "  $dest"
}

mkdir -p "$OUT"
echo "hit layer (Kenney Impact Sounds)"
# Kick / body blows (blunt)
bake "$IMP/impactPunch_heavy_000.ogg" hit_blunt_01.mp3
bake "$IMP/impactPunch_medium_001.ogg" hit_blunt_02.mp3
bake "$IMP/impactPunch_heavy_002.ogg" hit_blunt_03.mp3
# Sword on flesh: no Kenney cut sound; soft impacts are the closest match (gap)
bake "$IMP/impactSoft_medium_000.ogg" hit_blade_flesh_01.mp3
bake "$IMP/impactSoft_medium_002.ogg" hit_blade_flesh_02.mp3
# Sword on armour / plate (hostiles)
bake "$IMP/impactMetal_medium_000.ogg" hit_blade_armor_01.mp3
bake "$IMP/impactMetal_medium_001.ogg" hit_blade_armor_02.mp3
bake "$IMP/impactMetal_heavy_002.ogg" hit_blade_armor_03.mp3
# Props, dummies
bake "$IMP/impactWood_medium_000.ogg" hit_wood_01.mp3
bake "$IMP/impactWood_medium_002.ogg" hit_wood_02.mp3
bake "$IMP/impactWood_heavy_000.ogg" hit_wood_03.mp3
