#!/usr/bin/env bash
# Bake additional Kenney CC0 NPC / POI stubs (does not touch hero combat pools).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
OUT="$ROOT/apps/game/public/audio/sfx/npc"
FILTER='silenceremove=start_periods=1:start_threshold=-45dB:stop_periods=1:stop_threshold=-45dB,loudnorm=I=-24:TP=-1:LRA=11'

bake() {
  local src="$1" dest="$2"
  ffmpeg -hide_banner -loglevel error -y -i "$src" -af "$FILTER" -ar 44100 -b:a 128k "$OUT/$dest"
  echo "  $dest"
}

mkdir -p "$OUT"
REFS="$ROOT/refs/assets/audio"
RPG="$REFS/rpg-audio/Audio"
VO="$REFS/voiceover-pack/Male"
VF="$REFS/voiceover-fighter/Audio"

echo "NPC hire + POI (Kenney CC0)"
bake "$VO/ready.ogg" vo_hire_03.mp3
bake "$VO/war_watch_my_back.ogg" vo_hire_04.mp3
bake "$VO/war_cover_me.ogg" vo_hire_05.mp3
bake "$RPG/metalPot1.ogg" poi_blacksmith_02.mp3
bake "$RPG/creak3.ogg" poi_horse_02.mp3
bake "$RPG/creak1.ogg" poi_wagon_01.mp3
bake "$RPG/bookClose.ogg" poi_bench_01.mp3

echo "Done NPC bake."