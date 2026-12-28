#!/usr/bin/env bash
# The only Kenney CC0 bake. Writes every Kenney one-shot the game ships into apps/game/public/audio/sfx/.
# Silence is trimmed at both ends (areverse), so a sound starts on its first sample, then loudness-normalized.
# External Freesound files (fauna, voices, ambience, music) are NOT touched here; see fetch-freesound-*.py.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
REFS="$ROOT/refs/assets/audio"
OUT="$ROOT/apps/game/public/audio/sfx"
FILTER='silenceremove=start_periods=1:start_threshold=-50dB,areverse,silenceremove=start_periods=1:start_threshold=-50dB,areverse,loudnorm=I=-24:TP=-1:LRA=11'

bake() {
  local src="$1" dest="$2"
  mkdir -p "$(dirname "$OUT/$dest")"
  ffmpeg -hide_banner -loglevel error -y -i "$src" -af "$FILTER" -ar 44100 -b:a 128k "$OUT/$dest"
  # A fully silent source trims to a near-empty, undecodable file and ffmpeg still exits 0.
  if [ "$(stat -f%z "$OUT/$dest")" -lt 1000 ]; then
    echo "  silent or empty output: $dest (check the source $src)" >&2
    exit 1
  fi
  echo "  $dest"
}

# Deeper "bounce" one-shot: pitch down ~3 semitones (length kept), plus a short falling sub thump, then the same trim and loudness.
bake_deep() {
  local src="$1" dest="$2" tmp
  local SUB='aevalsrc=0.6*sin(2*PI*(10*(1-exp(-12*t))+50*t))*exp(-18*t):s=44100:d=0.3'
  mkdir -p "$(dirname "$OUT/$dest")"
  tmp="$(mktemp /tmp/bake-deep.XXXXXX.wav)"
  ffmpeg -hide_banner -loglevel error -y -i "$src" -f lavfi -i "$SUB" -filter_complex "[0:a]asetrate=44100*0.84,aresample=44100,atempo=1.19[v];[v][1:a]amix=inputs=2:weights=1|0.7:duration=longest[o]" -map "[o]" -ar 44100 "$tmp"
  ffmpeg -hide_banner -loglevel error -y -i "$tmp" -af "$FILTER" -ar 44100 -b:a 128k "$OUT/$dest"
  rm -f "$tmp"
  echo "  $dest (deep)"
}

# Finish one layered cue: the shared trim, then a common peak (-3 dBFS) so quiet and loud moves sit level.
finish_peak() {
  local in="$1" dest="$2" extra="${3:-}" tmp m gain
  tmp="$(mktemp /tmp/bake-fin.XXXXXX.wav)"
  ffmpeg -hide_banner -loglevel error -y -i "$in" -af "$FILTER$extra" -ar 44100 "$tmp"
  m="$(ffmpeg -hide_banner -i "$tmp" -af volumedetect -f null - 2>&1 | awk -F'max_volume: ' '/max_volume/{split($2,a," "); print a[1]}')"
  gain="$(awk -v m="$m" 'BEGIN{printf "%.2f", -3 - m}')"
  ffmpeg -hide_banner -loglevel error -y -i "$tmp" -af "volume=${gain}dB" -ar 44100 -b:a 128k "$OUT/$dest"
  rm -f "$tmp"
}

# Real recordings layered into one cue (body + texture), then finished.
bake_layer() {
  local a="$1" b="$2" dest="$3" w="${4:-1|0.6}" tmp
  mkdir -p "$(dirname "$OUT/$dest")"
  tmp="$(mktemp /tmp/bake-layer.XXXXXX.wav)"
  ffmpeg -hide_banner -loglevel error -y -i "$a" -i "$b" -filter_complex "[0:a][1:a]amix=inputs=2:weights=$w:duration=longest[o]" -map "[o]" -ar 44100 "$tmp"
  finish_peak "$tmp" "$dest"
  rm -f "$tmp"
  echo "  $dest (layered)"
}

# Body + texture + a real voice or sword swing (three layers), then finished.
bake_voiced() {
  local a="$1" b="$2" v="$3" dest="$4" tmp
  mkdir -p "$(dirname "$OUT/$dest")"
  tmp="$(mktemp /tmp/bake-voice.XXXXXX.wav)"
  ffmpeg -hide_banner -loglevel error -y -i "$a" -i "$b" -i "$v" -filter_complex "[0:a][1:a][2:a]amix=inputs=3:weights=1|0.6|0.7:duration=longest[o]" -map "[o]" -ar 44100 "$tmp"
  finish_peak "$tmp" "$dest"
  rm -f "$tmp"
  echo "  $dest (voiced)"
}

# Two real layers pitched down about three semitones, so wood and walls read deeper and heavier.
bake_layer_deep() {
  local a="$1" b="$2" dest="$3" tmp
  mkdir -p "$(dirname "$OUT/$dest")"
  tmp="$(mktemp /tmp/bake-deep-layer.XXXXXX.wav)"
  ffmpeg -hide_banner -loglevel error -y -i "$a" -i "$b" -filter_complex "[0:a][1:a]amix=inputs=2:weights=1|0.8:duration=longest[o]" -map "[o]" -ar 44100 "$tmp"
  finish_peak "$tmp" "$dest" ",asetrate=44100*0.84,aresample=44100,atempo=1.19"
  rm -f "$tmp"
  echo "  $dest (deep layered)"
}

RPG="$REFS/rpg-audio/Audio"
IMP="$REFS/impact-sounds/Audio"
VO="$REFS/voiceover-pack/Male"
VF="$REFS/voiceover-fighter/Audio"
IF="$REFS/interface-sounds/Audio"
MJ="$REFS/music-jingles/Audio"
FSX="$REFS/freesound-sfx"

echo "Hero combat + loco"
bake "$REFS/freesound-combat/60004.mp3" whoosh_a.mp3
bake "$REFS/freesound-combat/59992.mp3" whoosh_b.mp3
bake "$REFS/freesound-combat/60024.mp3" whoosh_c.mp3
bake "$IMP/impactMetal_medium_001.ogg" impact_a.mp3
bake "$IMP/impactMetal_light_002.ogg" impact_b.mp3
bake "$IMP/impactWood_medium_001.ogg" impact_c.mp3
bake "$REFS/freesound-combat/59999.mp3" windup.mp3
bake "$MJ/Pizzicato jingles/jingles_PIZZI05.ogg" victory.mp3
bake "$IMP/impactBell_heavy_001.ogg" horn_a.mp3
bake "$IMP/impactBell_heavy_003.ogg" horn_b.mp3
bake "$RPG/footstep00.ogg" sfx_foot_dirt_walk_01.mp3
bake "$RPG/footstep01.ogg" sfx_foot_dirt_walk_02.mp3
bake "$RPG/footstep02.ogg" sfx_foot_dirt_walk_03.mp3
bake "$RPG/footstep04.ogg" sfx_foot_hero_b_01.mp3
bake "$RPG/footstep06.ogg" sfx_foot_hero_b_02.mp3
bake "$RPG/footstep09.ogg" sfx_foot_hero_b_03.mp3
# Hero combat move cues: real recordings. Body + texture (Kenney), voice or sword swing (Freesound CC0, freesound-combat/).
FS="$REFS/freesound-combat"
bake_layer "$FS/59999.mp3" "$IMP/impactPunch_medium_000.ogg" sfx_move_hopakKick.mp3 "1|0.35"
bake_layer "$FS/59992.mp3" "$IMP/impactSoft_medium_000.ogg" sfx_move_hopakSweep.mp3
bake_layer "$FS/60024.mp3" "$IMP/impactPunch_medium_001.ogg" sfx_move_spinKick.mp3
bake_voiced "$IMP/impactPunch_heavy_000.ogg" "$IMP/impactSoft_heavy_001.ogg" "$FS/464495.mp3" sfx_move_butterflyKick.mp3
bake_layer "$IMP/impactPunch_medium_002.ogg" "$RPG/clothBelt.ogg" sfx_move_launcher.mp3
bake_layer "$IMP/impactPunch_medium_003.ogg" "$IMP/impactGeneric_light_000.ogg" sfx_move_airKick.mp3
bake_layer "$FS/59999.mp3" "$IMP/impactPunch_heavy_001.ogg" sfx_move_airSpinKick.mp3
bake_voiced "$IMP/impactPlank_medium_002.ogg" "$IMP/impactWood_heavy_000.ogg" "$FS/661242.mp3" sfx_move_airSlam.mp3
# Double-Shift vault: a clean whoosh only; the thud and cloth ending were removed.
bake "$FS/60024.mp3" sfx_move_vault.mp3
bake_layer "$FS/60004.mp3" "$FS/59992.mp3" sfx_move_saberSlice.mp3
bake_layer "$FS/60024.mp3" "$FS/59999.mp3" sfx_move_saberSpin.mp3
bake_voiced "$FS/60004.mp3" "$FS/840715.mp3" "$FS/661242.mp3" sfx_move_saberChop.mp3
bake_layer "$RPG/chop.ogg" "$IMP/impactWood_light_000.ogg" sfx_move_axeSlice.mp3
bake_layer "$RPG/chop.ogg" "$IMP/impactWood_medium_000.ogg" sfx_move_axeSpin.mp3
bake_voiced "$RPG/chop.ogg" "$IMP/impactWood_heavy_001.ogg" "$FS/661242.mp3" sfx_move_axeChop.mp3
# Landings from air tricks and dust on a heavy touchdown (Freesound Thud + Kenney texture; Kenney soft impact + cloth).
bake_layer "$FS/536766.mp3" "$IMP/impactWood_heavy_002.ogg" sfx_land_heavy_01.mp3
bake_layer "$IMP/impactSoft_heavy_002.ogg" "$RPG/clothBelt2.ogg" sfx_dust_burst_01.mp3
# Flip: quick swoosh with a cloth layer, for 360 degree stunts.
bake_layer "$FS/59999.mp3" "$RPG/clothBelt.ogg" sfx_flip_01.mp3

# Keg blast: synthesised low boom and noise burst, a wooden barrel clatter 90 ms later, a blast shock layer (Freesound CC0), and Kenney wood debris.
tmp_keg="$(mktemp /tmp/bake-keg.XXXXXX.wav)"
ffmpeg -hide_banner -loglevel error -y -f lavfi -i "aevalsrc=0.9*sin(2*PI*(38+70*exp(-9*t))*t)*exp(-4.5*t):s=44100:d=1.2" -f lavfi -i "anoisesrc=d=1.2:c=pink:a=0.6:s=44100" -i "$IMP/impactWood_heavy_000.ogg" -i "$FSX/520145.mp3" -i "$FSX/855896.mp3" -filter_complex "[1:a]lowpass=f=1100,aeval=val(0)*exp(-5*t)[n];[2:a]adelay=70|70[d];[3:a]atrim=0:1.6,asetpts=PTS-STARTPTS,adelay=90|90[c];[4:a]atrim=0:1.6,asetpts=PTS-STARTPTS[s];[0:a][n][d][c][s]amix=inputs=5:weights=1.2|0.7|0.8|1.3|1.0:duration=longest,acompressor=threshold=0.125:ratio=4:attack=5:release=80:makeup=2[o]" -map "[o]" -ar 44100 "$tmp_keg"
finish_peak "$tmp_keg" sfx_keg_blast_01.mp3
rm -f "$tmp_keg"
echo "  sfx_keg_blast_01.mp3 (synth boom + barrel clatter + shock + debris)"
# Cannonball pickup: a heavy iron lift, pot clang under a cloth belt rub.
bake_layer "$RPG/metalPot3.ogg" "$RPG/clothBelt2.ogg" sfx_cannon_carry_01.mp3

# Tree shake on a blow that does not fell the oak: wood strike with leaves rustling down, two variants (Freesound CC0 + Kenney wood thump).
bake_layer "$FSX/540278.mp3" "$FSX/728851.mp3" sfx_tree_shake_01.mp3
bake_layer "$IMP/impactWood_medium_003.ogg" "$FSX/538152.mp3" sfx_tree_shake_02.mp3
# Enemy battle cries (Freesound CC0, male war cries). Trimmed to one shout each; the dry take is cut to 2.2 s.
bake "$FSX/521830.mp3" hostile/battle_cry_01.mp3
bake "$FSX/521832.mp3" hostile/battle_cry_02.mp3
tmp_cry="$(mktemp /tmp/bake-cry.XXXXXX.wav)"
ffmpeg -hide_banner -loglevel error -y -i "$FSX/621336.mp3" -t 2.2 "$tmp_cry"
bake "$tmp_cry" hostile/battle_cry_03.mp3
rm -f "$tmp_cry"
# Cannon shot (two variants): a gunpowder blast. White-noise crack on the first frames, a deep sub boom, a pink-noise tail,
# the Freesound CC0 explosion body (Big Explosion, 741173) and an iron plate ring from Kenney, then loudness-finished.
cannon_boom() {
  local base="$1" plate="$2" dest="$3" tmp
  tmp="$(mktemp /tmp/bake-cboom.XXXXXX.wav)"
  ffmpeg -hide_banner -loglevel error -y -f lavfi -i "aevalsrc=0.9*sin(2*PI*($base+70*exp(-10*t))*t)*exp(-2.4*t):s=44100:d=1.8" -f lavfi -i "anoisesrc=d=1.8:c=pink:a=0.8:s=44100" -f lavfi -i "anoisesrc=d=0.08:c=white:a=0.9:s=44100" -i "$FSX/741173.mp3" -i "$IMP/$plate" -filter_complex "[1:a]lowpass=f=800,aeval=val(0)*exp(-2.2*t)[n];[2:a]highpass=f=1200,aeval=val(0)*exp(-45*t)[c];[3:a]atrim=0:1.8,asetpts=PTS-STARTPTS[e];[4:a]adelay=15|15[p];[0:a][n][c][e][p]amix=inputs=5:weights=1|0.7|0.9|0.8|0.6:duration=longest,acompressor=threshold=0.125:ratio=3:attack=3:release=100:makeup=2[o]" -map "[o]" -ar 44100 "$tmp"
  finish_peak "$tmp" "$dest"
  rm -f "$tmp"
  echo "  $dest (gunpowder blast: crack, sub, explosion body, plate)"
}
cannon_boom 30 impactPlate_heavy_000.ogg cannon_boom_01.mp3
cannon_boom 24 impactPlate_heavy_001.ogg cannon_boom_02.mp3
# Cannon load: a heavy shot set down on wood, under a belt rub.
bake_layer "$IMP/impactSoft_heavy_001.ogg" "$RPG/clothBelt2.ogg" cannon_load_thud_01.mp3

# Cannon ram: a plate knock with a short cloth drag, redone.
bake_layer "$IMP/impactPlate_heavy_002.ogg" "$RPG/clothBelt.ogg" cannon_ram_01.mp3

# Hero weapon windups, played on move start under the swing cue: saber = blade draw (Kenney) + Freesound swish; axe = cloth + wood creak.
bake_layer "$RPG/drawKnife2.ogg" "$FS/59999.mp3" sfx_windup_saber_01.mp3
bake_layer "$RPG/drawKnife3.ogg" "$FS/59992.mp3" sfx_windup_saber_02.mp3
bake_layer "$RPG/clothBelt.ogg" "$RPG/creak2.ogg" sfx_windup_axe_01.mp3
bake_layer "$RPG/cloth3.ogg" "$RPG/creak3.ogg" sfx_windup_axe_02.mp3

# Hostile windups per archetype: guard = plate and cloth, raider = light and quick, brute = heavy thud and cloth.
bake_layer "$IMP/impactPlate_medium_002.ogg" "$RPG/clothBelt.ogg" hostile/windup_guard_01.mp3
bake_layer "$RPG/cloth4.ogg" "$IMP/impactGeneric_light_004.ogg" hostile/windup_raider_01.mp3
bake_layer "$IMP/impactSoft_heavy_004.ogg" "$RPG/clothBelt2.ogg" hostile/windup_brute_01.mp3

# Hero hurt and death: a soft body thump with a cloth layer, and a heavier fall.
bake_layer "$IMP/impactSoft_medium_003.ogg" "$RPG/cloth2.ogg" sfx_hero_hurt_01.mp3
bake_layer "$IMP/impactSoft_medium_003.ogg" "$RPG/clothBelt.ogg" sfx_hero_hurt_02.mp3
bake_layer "$IMP/impactSoft_heavy_002.ogg" "$RPG/clothBelt2.ogg" sfx_hero_death_01.mp3
# Jump take-off: cloth lift + soft foot plant; the double jump is a lighter, airier push (cloth + light body).
bake_layer "$RPG/cloth1.ogg" "$IMP/impactSoft_medium_000.ogg" sfx_jump_01.mp3
# Double jump: layered, then trimmed to a short fade-out so the impact layer tail does not trail.
tmp_dj="$(mktemp /tmp/bake-dj.XXXXXX.wav)"
ffmpeg -hide_banner -loglevel error -y -i "$RPG/cloth4.ogg" -i "$IMP/impactGeneric_light_002.ogg" -filter_complex "[0:a][1:a]amix=inputs=2:weights=1|0.6:duration=longest[o]" -map "[o]" -ar 44100 "$tmp_dj"
finish_peak "$tmp_dj" sfx_jump_double_01.mp3 ",atrim=0:0.24,afade=t=out:st=0.12:d=0.12"
rm -f "$tmp_dj"
echo "  sfx_jump_double_01.mp3 (layered, trimmed)"

# Hero combat move cues (real foley, layered): body + texture.
bake_deep "$IMP/impactSoft_medium_001.ogg" sfx_foot_bounce_01.mp3
bake_deep "$IMP/impactSoft_medium_002.ogg" sfx_foot_bounce_02.mp3
bake_deep "$IMP/impactWood_light_000.ogg" sfx_foot_bounce_03.mp3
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

echo "Orders, VO, POI, UI"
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

echo "NPC hire + POI"
bake "$VO/ready.ogg" npc/vo_hire_03.mp3
bake "$VO/war_watch_my_back.ogg" npc/vo_hire_04.mp3
bake "$VO/war_cover_me.ogg" npc/vo_hire_05.mp3
bake "$RPG/metalPot1.ogg" npc/poi_blacksmith_02.mp3
bake "$RPG/creak3.ogg" npc/poi_horse_02.mp3
bake "$RPG/creak1.ogg" npc/poi_wagon_01.mp3
bake "$RPG/bookClose.ogg" npc/poi_bench_01.mp3

echo "Hostile block and death"
bake "$IMP/impactPlate_medium_000.ogg" hostile/block_01.mp3
bake "$IMP/impactPlate_medium_001.ogg" hostile/block_02.mp3
bake "$IMP/impactSoft_heavy_000.ogg" hostile/death_fall_01.mp3
bake "$IMP/impactSoft_heavy_001.ogg" hostile/death_fall_02.mp3

echo "Hit layer"
bake "$IMP/impactPunch_heavy_000.ogg" hit/hit_blunt_01.mp3
bake "$IMP/impactPunch_medium_001.ogg" hit/hit_blunt_02.mp3
bake "$IMP/impactPunch_heavy_002.ogg" hit/hit_blunt_03.mp3
finish_peak "$REFS/freesound-combat/35213.mp3" hit/hit_blade_flesh_01.mp3 ",lowpass=f=3500,afade=t=out:st=0.10:d=0.15"
bake "$IMP/impactSoft_medium_002.ogg" hit/hit_blade_flesh_02.mp3
finish_peak "$REFS/freesound-combat/326853.mp3" hit/hit_blade_armor_01.mp3 ",lowpass=f=3500,afade=t=out:st=0.10:d=0.15"
finish_peak "$REFS/freesound-combat/326850.mp3" hit/hit_blade_armor_02.mp3 ",lowpass=f=3500,afade=t=out:st=0.10:d=0.15"
finish_peak "$REFS/freesound-combat/326840.mp3" hit/hit_blade_armor_03.mp3 ",lowpass=f=3500,afade=t=out:st=0.10:d=0.15"
bake_layer_deep "$IMP/impactWood_heavy_001.ogg" "$IMP/impactPlank_medium_000.ogg" hit/hit_wood_01.mp3
bake_layer_deep "$IMP/impactWood_heavy_002.ogg" "$IMP/impactPlank_medium_002.ogg" hit/hit_wood_02.mp3
bake_layer_deep "$IMP/impactWood_heavy_004.ogg" "$IMP/impactPlank_medium_003.ogg" hit/hit_wood_03.mp3

echo "Done Kenney bake."
