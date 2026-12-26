"""Retarget three Mixamo berserk clips onto the hero skeleton (Rig_Medium_CombatMelee).

Run from the repo root (Blender 5.x, headless):
  apps/game/scripts/blender-cli.sh -b --factory-startup --python apps/game/scripts/mixamo/retarget_hero.py
  # or: /opt/homebrew/bin/blender -b --factory-startup --python apps/game/scripts/mixamo/retarget_hero.py

Inputs:  refs/assets/animations/maximo/*.fbx (Mixamo, gitignored payload)
         apps/game/public/models/animations/Rig_Medium_CombatMelee.glb (skeleton reference)
Outputs: apps/game/public/models/animations/berserk-mixamo.glb  (armature + 3 actions, no mesh)
         apps/game/public/models/animations/berserk-mixamo.json (durations, contact frames)

Method: per mapped bone, the source world rotation delta from its rest pose is
applied to the target rest orientation (both in Blender world/armature space), so
rest-axis differences cancel. Hips translation is scaled by the hip-height ratio.
Contact frame = frame of peak speed of the strike hand (clip-relative, 0-based).
Clip names are the glTF animation names (CharacterAnimator finds clips by name).
"""
import bpy
import json
import os
import sys
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", "..", "..", ".."))
ANIM_DIR = os.path.join(REPO, "apps", "game", "public", "models", "animations")
TARGET_GLB = os.path.join(ANIM_DIR, "Rig_Medium_CombatMelee.glb")
SRC_DIR = os.path.join(REPO, "refs", "assets", "animations", "maximo")
OUT_GLB = os.path.join(ANIM_DIR, "berserk-mixamo.glb")
OUT_JSON = os.path.join(ANIM_DIR, "berserk-mixamo.json")
FPS = 30

# (clip name, FBX file, first frame, last frame, strike hand for contact)
CLIPS = [
    ("BerserkTaunt", "Standing Taunt Battlecry.fbx", 1, 86, None),
    ("BerserkComboAttack", "Standing Melee Combo Attack Ver. 2.fbx", 1, 127, "auto"),
    ("BerserkHorizontalAttack", "Standing Melee Attack Horizontal.fbx", 1, 73, "auto"),
]

# hero bone -> Mixamo bone (prefix "mixamorig:"). Spine1 is dropped; Neck is folded into Head.
BONE_MAP = {
    "hips": "Hips",
    "spine": "Spine",
    "chest": "Spine2",
    "head": "Head",
    "upperarm.l": "LeftArm", "lowerarm.l": "LeftForeArm", "hand.l": "LeftHand",
    "upperarm.r": "RightArm", "lowerarm.r": "RightForeArm", "hand.r": "RightHand",
    "upperleg.l": "LeftUpLeg", "lowerleg.l": "LeftLeg", "foot.l": "LeftFoot", "toes.l": "LeftToeBase",
    "upperleg.r": "RightUpLeg", "lowerleg.r": "RightLeg", "foot.r": "RightFoot", "toes.r": "RightToeBase",
}
# Bones with no Mixamo counterpart (wrist, handslot, root): kept at rest.
CHECK = {"hand.r": "RightHand", "hand.l": "LeftHand", "foot.r": "RightFoot",
         "foot.l": "LeftFoot", "head": "Head", "chest": "Spine2"}
JOINTS = ["hand.r", "hand.l", "foot.r", "foot.l", "head"]


def rot3(m):
    return m.to_3x3().normalized()


def src_world_rest(src):
    ms = src.matrix_world.copy()
    return ms, {b.name: ms @ b.matrix_local for b in src.data.bones}


def sample_source(src, first, last):
    """World pose matrices per frame for every source bone."""
    scene = bpy.context.scene
    ms = src.matrix_world.copy()
    frames = []
    for f in range(first, last + 1):
        scene.frame_set(f)
        bpy.context.view_layer.update()
        frames.append({pb.name: ms @ pb.matrix for pb in src.pose.bones})
    return frames


def bone_depth(b):
    d = 0
    while b.parent:
        d += 1
        b = b.parent
    return d


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.fps = FPS
    scene.render.fps_base = 1.0

    # Target skeleton: keep the armature only, drop its mesh and imported actions.
    bpy.ops.import_scene.gltf(filepath=TARGET_GLB)
    arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    for o in list(bpy.data.objects):
        if o is not arm:
            bpy.data.objects.remove(o, do_unlink=True)
    arm.animation_data_clear()
    for a in list(bpy.data.actions):
        bpy.data.actions.remove(a)

    mt = arm.matrix_world.copy()
    mt3 = rot3(mt)
    mt3i = mt3.inverted()
    rest_t = {b.name: b.matrix_local.copy() for b in arm.data.bones}
    bones = sorted(arm.data.bones, key=bone_depth)
    assert len(bones) == 23, f"expected 23 hero bones, got {len(bones)}"

    arm.animation_data_create()
    adt = arm.animation_data
    results = {}
    clip_frames = {}  # name -> list of {hero: Vector} hero check positions (world)
    src_check = {}  # name -> list of {hero: Vector} source check positions (world)

    for name, fbx, first, last, strike in CLIPS:
        before = {o.name for o in bpy.data.objects}
        bpy.ops.import_scene.fbx(filepath=os.path.join(SRC_DIR, fbx), automatic_bone_orientation=False)
        new = [o for o in bpy.data.objects if o.name not in before]
        src = next(o for o in new if o.type == "ARMATURE")
        print(f"[{name}] source action frames {src.animation_data.action.frame_range[:]}")
        ms, rest_s = src_world_rest(src)
        frames = sample_source(src, first, last)

        hips_s = "mixamorig:Hips"
        ratio = (mt @ rest_t["hips"]).translation.z / rest_s[hips_s].translation.z
        print(f"[{name}] hip-height ratio target/source {ratio:.4f}, source Hips z {rest_s[hips_s].translation.z:.3f}")

        # Source delta rotations per mapped hero bone, per frame, in target armature space.
        poses = []
        checks = []
        src_pos = []
        for pose_w in frames:
            # Pose matrices in armature space (Mixamo world -> target world -> target armature).
            N = {}
            out = {}
            for b in bones:
                h = b.name
                par = b.parent
                np_ = N[par.name] if par else Matrix.Identity(4)
                lrest = (rest_t[par.name].inverted() @ rest_t[h]) if par else rest_t[h]
                base = np_ @ lrest
                if h in BONE_MAP:
                    m = "mixamorig:" + BONE_MAP[h]
                    d_world = rot3(pose_w[m]) @ rot3(rest_s[m]).inverted()
                    d_arm = mt3i @ d_world @ mt3
                    rot = d_arm @ rot3(rest_t[h])
                    loc = base.translation
                    if h == "hips":
                        dw = pose_w[m].translation - rest_s[m].translation
                        loc = rest_t["hips"].translation + mt3i @ (dw * ratio)
                    nb = Matrix.Translation(loc) @ rot.to_4x4()
                else:
                    nb = base
                N[h] = nb
                basis = lrest.inverted() @ np_.inverted() @ nb
                out[h] = (basis.translation.copy(), basis.to_quaternion())
            poses.append(out)
            # Source check positions, world space.
            checks.append({k: pose_w["mixamorig:" + v].translation.copy() for k, v in CHECK.items()})
        src_check[name] = checks
        speed = {}
        for side, bone in (("R", "mixamorig:RightHand"), ("L", "mixamorig:LeftHand")):
            p = [fr[bone].translation for fr in frames]
            speed[side] = [0.0] + [(p[i + 1] - p[i]).length * FPS for i in range(len(p) - 1)]

        # Key the target armature with this clip.
        act = bpy.data.actions.new(name)
        adt.action = act
        for i, out in enumerate(poses):
            for h, (loc, quat) in out.items():
                pb = arm.pose.bones[h]
                pb.rotation_mode = "QUATERNION"
                pb.location = loc
                pb.rotation_quaternion = quat
                pb.keyframe_insert("location", frame=i, group=h)
                pb.keyframe_insert("rotation_quaternion", frame=i, group=h)

        # Verify the keyed action by evaluating the target pose per frame.
        hero_checks = []
        for i in range(len(poses)):
            scene.frame_set(i)
            bpy.context.view_layer.update()
            hero_checks.append({k: mt @ arm.pose.bones[k].matrix.translation for k in CHECK})
        clip_frames[name] = hero_checks

        # Stash as NLA strip so the glTF exporter (ACTIONS mode) writes it.
        track = adt.nla_tracks.new()
        track.name = name
        track.strips.new(name, 0, act)
        adt.action = None

        contact = None
        peak = 0.0
        if strike:
            # Fastest strike-hand frame across both hands (clip-relative, 0-based).
            cands = [(max(v), v.index(max(v))) for v in speed.values()]
            peak, contact = max(cands)
        results[name] = {
            "duration": round((last - first) / FPS, 4),
            "fps": FPS,
            "frames": last - first + 1,
            "contactFrame": contact,
            "strike": strike,
            "source_peak_speed_m_s": round(peak, 3) if strike else None,
        }
        # Source hand speeds for the report.
        results[name]["peakSpeed"] = {s: round(max(v), 3) for s, v in speed.items()}
        results[name]["peakFrame"] = {s: v.index(max(v)) for s, v in speed.items()}

        # Remove the imported source rig and its FBX action (must not reach the export).
        src_act = src.animation_data.action
        for o in new:
            bpy.data.objects.remove(o, do_unlink=True)
        if src_act is not None:
            bpy.data.actions.remove(src_act)
        for a in list(bpy.data.armatures):
            if a.users == 0:
                bpy.data.armatures.remove(a)

    # Export animations plus skeleton only.
    bpy.ops.object.select_all(action="DESELECT")
    arm.select_set(True)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.export_scene.gltf(
        filepath=OUT_GLB,
        export_format="GLB",
        use_selection=True,
        export_animations=True,
        export_animation_mode="ACTIONS",
        export_force_sampling=True,
        export_skins=True,
        export_yup=True,
    )

    # Verification error in cm: absolute world position, and chest-relative
    # (removes the hips/torso proportion offset to isolate rotation quality).
    def compare(hero, src):
        ab = {k: [] for k in JOINTS}
        rel = {k: [] for k in JOINTS}
        for hc, sc in zip(hero, src):
            for k in JOINTS:
                ab[k].append((hc[k] - sc[k]).length * 100.0)
                rel[k].append(((hc[k] - hc["chest"]) - (sc[k] - sc["chest"])).length * 100.0)
        allab = [v for vs in ab.values() for v in vs]
        allrel = [v for vs in rel.values() for v in vs]
        stat = lambda vs: {"max": round(max(vs), 2), "mean": round(sum(vs) / len(vs), 2)}
        return {
            "abs": stat(allab),
            "chestRel": stat(allrel),
            "perJoint": {k: {"abs": stat(ab[k]), "chestRel": stat(rel[k])} for k in JOINTS},
        }

    for name, _, _, _, _ in CLIPS:
        results[name]["error_cm"] = compare(clip_frames[name], src_check[name])

    payload = {"clips": {}}
    for nm, r in results.items():
        entry = {"duration": r["duration"], "fps": FPS}
        if r["contactFrame"] is not None:
            entry["contactFrame"] = r["contactFrame"]
        payload["clips"][nm] = entry
    with open(OUT_JSON, "w") as fh:
        json.dump(payload, fh, indent=2)
        fh.write("\n")

    print("REPORT " + json.dumps(results, indent=1))

    # Re-import the exported GLB and check actions, bone count and evaluated hand/foot/head positions.
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.render.fps = FPS  # glTF import maps seconds to frames at scene fps
    bpy.context.scene.render.fps_base = 1.0
    bpy.ops.import_scene.gltf(filepath=OUT_GLB)
    rarm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    print("REIMPORT actions:", sorted(a.name for a in bpy.data.actions))
    print("REIMPORT bones:", len(rarm.data.bones))
    for nm in [c[0] for c in CLIPS]:
        act = bpy.data.actions.get(nm)
        if act is None:
            print("REIMPORT missing action", nm)
            continue
        rarm.animation_data_create().action = act
        rmt = rarm.matrix_world.copy()
        hero = []
        for i in range(len(src_check[nm])):
            bpy.context.scene.frame_set(i)
            bpy.context.view_layer.update()
            hero.append({k: rmt @ rarm.pose.bones[k].matrix.translation for k in CHECK})
        errs = compare(hero, src_check[nm])
        print(f"REIMPORT {nm}: frames={len(src_check[nm])} abs={errs['abs']} chestRel={errs['chestRel']}")


main()
