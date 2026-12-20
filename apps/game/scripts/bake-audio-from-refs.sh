#!/usr/bin/env bash
# Bake curated Kenney CC0 one-shots into apps/game/public/audio/sfx (normalized MP3).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
REFS="$ROOT/refs/assets/audio"
OUT="$ROOT/apps/game/public/audio/sfx"
FILTER='silenceremove=start_periods=1:start_threshold=-45dB:stop_periods=1:stop_threshold=-45dB,loudnorm=I=-24:TP=-1:LRA=11'

bake() {
  local src="$1" dest="$2"
  ffmpeg -hide_banner -loglevel error -y -i "$src" -af "$FILTER" -ar 44100 -b:a 128k "$OUT/$dest"
  echo "  $dest"
}

mkdir -p "$OUT"
RPG="$REFS/rpg-audio/Audio"
IMP="$REFS/impact-sounds/Audio"
VO="$REFS/voiceover-pack/Male"
VF="$REFS/voiceover-fighter/Audio"
IF="$REFS/interface-sounds/Audio"
MJ="$REFS/music-jingles/Audio"

echo "SFX combat + loco"
bake "$RPG/knifeSlice.ogg" whoosh_a.mp3
bake "$RPG/chop.ogg" whoosh_b.mp3
bake "$RPG/knifeSlice2.ogg" whoosh_c.mp3
bake "$IMP/impactMetal_medium_001.ogg" impact_a.mp3
bake "$IMP/impactMetal_light_002.ogg" impact_b.mp3
bake "$IMP/impactWood_medium_001.ogg" impact_c.mp3
bake "$IMP/impactSoft_medium_000.ogg" hurt.mp3
bake "$IMP/impactSoft_medium_002.ogg" hurt_b.mp3
bake "$RPG/drawKnife1.ogg" windup.mp3
bake "$RPG/drawKnife2.ogg" windup_b.mp3
bake "$IMP/impactSoft_heavy_003.ogg" death.mp3
bake "$MJ/Pizzicato jingles/jingles_PIZZI05.ogg" victory.mp3
bake "$IMP/impactBell_heavy_001.ogg" horn_a.mp3
bake "$IMP/impactBell_heavy_003.ogg" horn_b.mp3
bake "$RPG/footstep00.ogg" sfx_foot_dirt_walk_01.mp3
bake "$RPG/footstep01.ogg" sfx_foot_dirt_walk_02.mp3
bake "$RPG/footstep02.ogg" sfx_foot_dirt_walk_03.mp3
bake "$IMP/impactWood_heavy_000.ogg" sfx_prop_break_01.mp3
bake "$IMP/impactPlank_medium_001.ogg" sfx_prop_break_02.mp3
bake "$RPG/drawKnife3.ogg" sfx_bow_draw_01.mp3
bake "$RPG/clothBelt.ogg" sfx_bow_draw_02.mp3
bake "$RPG/metalClick.ogg" sfx_bow_string_01.mp3
bake "$RPG/metalLatch.ogg" sfx_bow_string_02.mp3
bake "$RPG/knifeSlice.ogg" sfx_arrow_whoosh_01.mp3
bake "$RPG/chop.ogg" sfx_arrow_whoosh_02.mp3
bake "$IMP/impactSoft_medium_001.ogg" sfx_arrow_hit_01.mp3
bake "$IMP/impactSoft_medium_003.ogg" sfx_arrow_hit_02.mp3
bake "$RPG/cloth1.ogg" sfx_staff_raise_01.mp3
bake "$RPG/cloth2.ogg" sfx_staff_raise_02.mp3
bake "$RPG/metalPot1.ogg" sfx_cast_01.mp3
bake "$RPG/metalPot2.ogg" sfx_cast_02.mp3
bake "$RPG/cloth3.ogg" sfx_bolt_travel_01.mp3
bake "$RPG/cloth4.ogg" sfx_bolt_travel_02.mp3
bake "$IMP/impactGeneric_light_001.ogg" sfx_bolt_hit_01.mp3
bake "$IMP/impactGeneric_light_003.ogg" sfx_bolt_hit_02.mp3

echo "Order + VO stubs"
bake "$VO/hurry_up.ogg" order_follow_01.mp3
bake "$VO/ready.ogg" order_follow_02.mp3
bake "$VO/hold.ogg" order_hold_01.mp3
bake "$VO/war_get_down.ogg" order_hold_02.mp3
bake "$VO/war_go_go_go.ogg" order_charge_01.mp3
bake "$VF/fight.ogg" order_charge_02.mp3
bake "$VO/war_look_out.ogg" vo_hire_01.mp3
bake "$VF/prepare_yourself.ogg" vo_hire_02.mp3
bake "$RPG/metalPot3.ogg" poi_blacksmith_01.mp3
bake "$RPG/creak2.ogg" poi_horse_01.mp3
bake "$RPG/cloth3.ogg" poi_village_murmur_01.mp3
bake "$IF/confirmation_002.ogg" ui_confirm_01.mp3
bake "$IF/click_003.ogg" ui_click_01.mp3

echo "Done SFX bake."