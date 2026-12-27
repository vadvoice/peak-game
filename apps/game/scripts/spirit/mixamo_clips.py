"""
Berserk spirit clips from Mixamo takes: `taunt`, `swingCombo`, `swingHorizontal` (one-shot) and `idle`, `walk`, `walkBack` (seamless loops).

Each take (30 fps, in place, no root motion) is imported next to the spirit rig. Every bone's
absolute world-space orientation is copied onto the same-named spirit bone (the spirit's arms rest
~55 deg from the Mixamo T-pose, so a rest-relative delta would bend the limbs wrong). Hips
translation is scaled by the rig height ratio. Output: plain pose keys on the spirit armature, one
action per take.

Run only inside Blender (imported by mixamo_export.py).
"""
from __future__ import annotations

import os

import bpy
from mathutils import Quaternion, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", "..", "..", ".."))
MAXIMO = os.path.join(REPO, "refs/assets/animations/maximo")
TAKES = {
    "taunt": "Standing Taunt Battlecry.fbx",
    "swingCombo": "Standing Melee Combo Attack Ver. 2.fbx",
    "swingHorizontal": "Standing Melee Attack Horizontal.fbx",
}
# Looping clips: the take's last frame equals its first (seam error 0), so the glTF loop wraps exactly on
# the last key. Horizontal root travel is stripped so the spirit stays in place; the vertical bob is kept.
LOOP_TAKES = {
    "idle": "Standing Idle.fbx",
    "walk": "Walking.fbx",
    "walkBack": "Standing Walk Back.fbx",
}
SEAM_BONES = ("mixamorig:Hips", "mixamorig:LeftHand", "mixamorig:RightHand", "mixamorig:Head", "mixamorig:LeftFoot", "mixamorig:RightFoot")
ROOT = "mixamorig:Hips"
STRIKE_HAND = "mixamorig:RightHand"


def _quat(matrix) -> Quaternion:
    return matrix.to_3x3().normalized().to_quaternion()


def _import_take(path: str):
    before = set(bpy.data.objects.keys())
    bpy.ops.import_scene.fbx(filepath=path)
    new = [o for o in bpy.data.objects if o.name not in before]
    arm = next(o for o in new if o.type == "ARMATURE")
    return arm, new


def _seam_error_cm(src, start: int, end: int) -> float:
    """Worst world-space distance (cm) between the first and last frame over the seam bones."""
    scene = bpy.context.scene
    pts = {}
    for f in (start, end):
        scene.frame_set(f)
        bpy.context.view_layer.update()
        pts[f] = [src.matrix_world @ src.pose.bones[n].head for n in SEAM_BONES]
    return max((a - b).length for a, b in zip(pts[start], pts[end])) * 100.0


def _bake_take(rig, src, fps: int, loop: bool = False):
    """Keys `rig` with the take in `src`. Returns (action, frames, contact_index, lowest_index)."""
    src_action = src.animation_data.action
    start, end = int(src_action.frame_range[0]), int(src_action.frame_range[1])
    if loop:
        seam = _seam_error_cm(src, start, end)
        print(f"SPIRIT loop seam (source last vs first frame): {seam:.2f} cm")
    scene = bpy.context.scene
    scene.render.fps = fps
    scene.render.fps_base = 1.0

    rig.animation_data_create()
    rig.animation_data.action = None
    src.animation_data.action = src_action

    tgt_bones = rig.data.bones
    src_pbs = src.pose.bones
    tgt_rest = {b.name: _quat(rig.matrix_world @ b.matrix_local) for b in tgt_bones}
    ratio = (rig.matrix_world @ tgt_bones[ROOT].head_local).z / (src.matrix_world @ src.data.bones[ROOT].head_local).z

    for f in range(start, end + 1):
        scene.frame_set(f)
        bpy.context.view_layer.update()
        out_f = f - start  # 0-based: glTF time = out_f / fps
        # desired world rotation per target bone: the source's absolute orientation, or the rest where untracked
        desired = {}
        for b in tgt_bones:
            n = b.name
            desired[n] = _quat(src.matrix_world @ src_pbs[n].matrix) if n in src_pbs else tgt_rest[n]
        for b in tgt_bones:
            n = b.name
            if n not in src_pbs:
                continue
            pb = rig.pose.bones[n]
            pb.rotation_mode = "QUATERNION"
            if b.parent:
                parent_w = desired[b.parent.name]
                rest_local = tgt_rest[b.parent.name].inverted() @ tgt_rest[n]
            else:
                parent_w = Quaternion()
                rest_local = tgt_rest[n]
            pb.rotation_quaternion = (parent_w @ rest_local).inverted() @ desired[n]
            pb.keyframe_insert("rotation_quaternion", frame=out_f)
            if n == ROOT:
                src_root = src_pbs[n].matrix.translation
                src_rest_t = src.matrix_world @ src.data.bones[n].head_local
                shift = (src.matrix_world @ src_root - src_rest_t) * ratio
                if loop:
                    shift = Vector((0.0, 0.0, shift.z))  # strip horizontal root travel, keep the bob
                pb.location = tgt_rest[n].inverted() @ shift
                pb.keyframe_insert("location", frame=out_f)

    # Measure the strike hand path on the baked result: contact = fastest frame-to-frame step.
    pts = []
    for out_f in range(0, end - start + 1):
        scene.frame_set(out_f)
        bpy.context.view_layer.update()
        pts.append(rig.matrix_world @ rig.pose.bones[STRIKE_HAND].head)
    steps = [(pts[i + 1] - pts[i]).length for i in range(len(pts) - 1)]
    contact = max(range(len(steps)), key=lambda i: steps[i])
    lowest = min(range(len(pts)), key=lambda i: pts[i].z)

    action = rig.animation_data.action
    rig.animation_data.action = None
    src.animation_data.action = None
    bpy.data.actions.remove(src_action)
    return action, end - start, contact, lowest


def bake_mixamo_clips(rig, fps: int = 30) -> dict:
    """Returns {clip name: {"action", "frames", "contact", "lowest", "loop"}}. Removes all imported takes."""
    out = {}
    takes = [(n, f, False) for n, f in TAKES.items()] + [(n, f, True) for n, f in LOOP_TAKES.items()]
    for name, fname, loop in takes:
        src, new = _import_take(os.path.join(MAXIMO, fname))
        action, frames, contact, lowest = _bake_take(rig, src, fps, loop=loop)
        action.name = name
        action.use_fake_user = True
        out[name] = {"action": action, "frames": frames, "contact": contact, "lowest": lowest, "loop": loop}
        for o in new:
            data = o.data
            bpy.data.objects.remove(o, do_unlink=True)
            if data is not None and data.users == 0:
                if isinstance(data, bpy.types.Mesh):
                    bpy.data.meshes.remove(data)
                elif isinstance(data, bpy.types.Armature):
                    bpy.data.armatures.remove(data)
    return out
