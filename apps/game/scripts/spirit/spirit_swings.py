"""
Authors the spirit's sword clips on the Mixamo rig: `hold`, `swingSlash` (wide horizontal cut), and
`swingSlam` (two-handed overhead drop). Imported by mixamo_export.py; run only inside Blender.

Method: each hand is pulled by an IK constraint toward an empty; each empty is keyed to a pose. The
torso leans by Damped Track toward a third empty. Clips are baked to plain pose keys, so the glTF
carries ordinary rotations. Poses are written in a body frame: f = forward, r = the figure's right
hand side, u = up, measured from the hips (for arms) or the chest (for the torso).

Blender facts used: the Mixamo figure faces -Y and its right side is -X (checked on the rest pose).
"""
from __future__ import annotations

import bpy
from mathutils import Matrix, Vector

FWD = Vector((0.0, -1.0, 0.0))
RIGHT = Vector((-1.0, 0.0, 0.0))
UP = Vector((0.0, 0.0, 1.0))
# IK elbow twist (rad). Tune on the render if the elbows flip.
POLE_ANGLE = 0.0

# Poses: hand targets (f, r, u) from the hips, torso target (f, r, u) from the chest.
WINDUP = {"wr": (-0.35, 0.9, 1.25), "wl": (-0.2, -0.9, 1.3), "sp": (-0.1, 0.3, 1.0)}
STRIKE_MID = {"wr": (0.55, 0.0, 1.05), "wl": (0.2, -0.5, 1.2), "sp": (0.12, -0.15, 1.0)}
STRIKE_END = {"wr": (0.45, -0.95, 1.0), "wl": (0.1, -0.8, 1.2), "sp": (0.1, -0.3, 1.0)}
# Right-hand blade frame (world Y = hand bone axis along the blade, Z = palm normal). Only poses with
# "rr" get the right-hand Copy Rotation; the swing clip keeps its free wrist.
HOLD_RR = ((-0.45, 0.0, 0.89), (0.0, -1.0, 0.0))  # blade up and out to the figure's right, palm forward
LIFT_RR = ((0.0, 0.0, 1.0), (0.0, -1.0, 0.0))  # blade vertical, pointing up
SLAM_RR = ((0.0, 0.0, -1.0), (0.0, -1.0, 0.0))  # blade pointing down, forward is the palm side
# Reference pose (refs/inspiration/art/bercerker.png): right hand high and out, blade raised; left hand low and relaxed to the side.
HOLD = {"wr": (0.05, 0.4, 2.2), "wl": (0.15, -0.6, 0.95), "sp": (0.0, 0.0, 1.0), "rr": HOLD_RR}
LIFT = {"wr": (-0.1, 0.2, 2.2), "wl": (0.0, -0.1, 2.15), "sp": (-0.2, 0.0, 1.0), "rr": LIFT_RR}
# Torso folds past horizontal (~100 deg) so the shoulders drop; hands reach low in front (sp is a Damped Track target from the chest); hands reach low in front.
SLAM_DOWN = {"wr": (0.6, 0.05, 0.6), "wl": (0.6, -0.05, 0.6), "sp": (1.0, 0.0, -0.2), "rr": SLAM_RR}

# Clips that drive the right hand's orientation from the "rr" key; the others keep a free wrist.
ROT_CLIPS = {"hold", "swingSlam"}
# frame -> pose. The clip runs from the first key to the last.
CLIPS = {
    "hold": {1: HOLD, 40: HOLD},
    "swingSlash": {1: HOLD, 14: WINDUP, 21: STRIKE_MID, 24: STRIKE_END, 30: STRIKE_END, 44: HOLD},
    "swingSlam": {1: HOLD, 16: LIFT, 26: SLAM_DOWN, 36: SLAM_DOWN, 52: HOLD},
}


def _body(p: tuple, origin: Vector) -> Vector:
    f, r, u = p
    return origin + FWD * f + RIGHT * r + UP * u


def _empty(name: str, size: float = 0.08):
    e = bpy.data.objects.new(name, None)
    e.empty_display_size = size
    bpy.context.scene.collection.objects.link(e)
    return e


def _rot_matrix(y: tuple, z: tuple) -> Matrix:
    """World rotation whose bone Y and Z are the given axes (X = Y x Z)."""
    yv, zv = Vector(y).normalized(), Vector(z).normalized()
    xv = yv.cross(zv).normalized()
    return Matrix((xv, yv, zv)).transposed()


def _constrain(rig, empties: dict, rot: bool) -> None:
    pbs = rig.pose.bones
    for bone_name, target_key, pole_key in (
        ("mixamorig:RightHand", "wr", "pole_r"),
        ("mixamorig:LeftHand", "wl", "pole_l"),
    ):
        c = pbs[bone_name].constraints.new("IK")
        c.target = empties[target_key]
        c.pole_target = empties[pole_key]
        c.pole_angle = POLE_ANGLE
        c.chain_count = 3
        # With a rotation driver the hand's head sits on the wrist target and its orientation is set below.
        c.use_tail = not (rot and bone_name == "mixamorig:RightHand")
    if rot:
        r = pbs["mixamorig:RightHand"].constraints.new("COPY_ROTATION")
        r.target = empties["rr"]
    d = pbs["mixamorig:Spine2"].constraints.new("DAMPED_TRACK")
    d.target = empties["sp"]
    d.track_axis = "TRACK_Y"


def _bake(rig, start: int, end: int):
    bpy.context.view_layer.objects.active = rig
    rig.select_set(True)
    bpy.ops.object.mode_set(mode="POSE")
    bpy.ops.pose.select_all(action="SELECT")
    bpy.ops.nla.bake(
        frame_start=start,
        frame_end=end,
        step=1,
        only_selected=True,
        visual_keying=True,
        clear_constraints=True,
        clear_parents=False,
        use_current_action=False,
        clean_curves=False,
        bake_types={"POSE"},
    )
    bpy.ops.object.mode_set(mode="OBJECT")
    return rig.animation_data.action


def author_clips(rig, fps: int = 30) -> dict:
    """Returns {clip name: baked action}. The rig is left in object mode with no constraints."""
    rig.matrix_world.identity()
    hips = rig.matrix_world @ rig.data.bones["mixamorig:Hips"].head_local
    spine = rig.matrix_world @ rig.data.bones["mixamorig:Spine2"].head_local
    hips_origin = Vector((hips.x, hips.y, 0.0))
    out = {}
    for name, keys in CLIPS.items():
        if rig.animation_data and rig.animation_data.action:
            rig.animation_data.action = None
        empties = {
            "wr": _empty("T_WR"),
            "wl": _empty("T_WL"),
            "pole_r": _empty("T_PR", 0.05),
            "pole_l": _empty("T_PL", 0.05),
            "sp": _empty("T_SP", 0.05),
        }
        empties["pole_r"].location = _body((-0.3, 0.9, 1.2), hips_origin)
        empties["pole_l"].location = _body((-0.3, -0.9, 1.2), hips_origin)
        rot = name in ROT_CLIPS
        if rot:
            empties["rr"] = _empty("T_RR", 0.05)
        for frame, pose in keys.items():
            empties["wr"].location = _body(pose["wr"], hips_origin)
            empties["wl"].location = _body(pose["wl"], hips_origin)
            empties["sp"].location = _body(pose["sp"], spine)
            for e in ("wr", "wl", "sp"):
                empties[e].keyframe_insert(data_path="location", frame=frame)
            if rot:
                empties["rr"].rotation_euler = _rot_matrix(*pose["rr"]).to_euler("XYZ")
                empties["rr"].keyframe_insert(data_path="rotation_euler", frame=frame)
        _constrain(rig, empties, rot)
        start, end = min(keys), max(keys)
        action = _bake(rig, start, end)
        action.name = name
        out[name] = action
        for e in empties.values():
            bpy.data.objects.remove(e, do_unlink=True)
    rig.animation_data.action = None
    return out
