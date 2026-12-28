"""
Revenge spirit: Mixamo warrior -> browser-ready GLB with three Mixamo clips.

Imports the Mixamo Idle FBX (mesh + skeleton, metres, feet on z=0), retargets the Mixamo takes
`taunt`, `swingCombo`, `swingHorizontal` (plus the looping `idle`, `walk`, `walkBack`) onto it by bone name (mixamo_clips.py), and exports one
skinned GLB plus spirit.json (clip durations and strike contact frames). The blade is a rigid child
of mixamorig:RightHand.

Run (from the repo root):
  apps/game/scripts/blender-cli.sh -b --factory-startup --python apps/game/scripts/spirit/mixamo_export.py

Env (optional):
  SPIRIT_OUT   output .glb (default apps/game/public/models/revenge/spirit.glb); spirit.json is written beside it

Exit 2 = a QA gate failed; nothing is written.
"""
from __future__ import annotations

import json
import os
import struct
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", "..", "..", ".."))
sys.path.insert(0, HERE)
IDLE = os.path.join(
    REPO,
    "refs/assets/Meshy_AI_ArmoredFieryWarrior_20261223_animated_mixamo_Idle",
    "Meshy_AI_ArmoredFieryWarrior_20261223_animated_mixamo_Idle.fbx",
)
OUT = os.environ.get("SPIRIT_OUT", os.path.join(REPO, "apps/game/public/models/revenge/spirit.glb"))
TARGET_TRIS = 7000
FPS = 30

from mixamo_clips import bake_mixamo_clips  # noqa: E402  (sibling module; needs HERE on sys.path)

EXPECTED_CLIPS = ("taunt", "swingCombo", "swingHorizontal", "idle", "walk", "walkBack")
# Gait of each walk take (measured on the Mixamo source, Blender 5.3.1, one footfall per foot per loop):
# loopM = metres per loop at the authored pace; footFrac = [left, right] foot contact as a fraction of the loop.
GAIT = {
    "walk": {"loopM": 1.753, "footFrac": [0.262, 0.714]},
    "walkBack": {"loopM": 1.300, "footFrac": [0.268, 0.780]},
}


def fail(msg: str) -> None:
    print(f"SPIRIT FAIL: {msg}")
    sys.exit(2)


def tri_count(me) -> int:
    me.calc_loop_triangles()
    return len(me.loop_triangles)


bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=IDLE)
rig = bpy.data.objects.get("Armature")
mesh = bpy.data.objects.get("model")
if rig is None or rig.type != "ARMATURE" or mesh is None or mesh.type != "MESH":
    fail("Idle FBX must contain Armature + model")

# Drop the imported idle action; the Mixamo takes replace it.
if rig.animation_data and rig.animation_data.action:
    bpy.data.actions.remove(rig.animation_data.action)
    rig.animation_data.action = None

clips = bake_mixamo_clips(rig, fps=FPS)
for name, info in clips.items():
    print(f"SPIRIT clip {name}: frames 0..{info['frames']} duration={info['frames'] / FPS:.3f}s contact={info['contact']} lowest={info['lowest']}")

# ---------- decimate to the triangle budget (skin weights survive collapse) ----------
mesh.data.calc_loop_triangles()
pre = len(mesh.data.loop_triangles)
if pre > TARGET_TRIS:
    bpy.context.view_layer.objects.active = mesh
    mod = mesh.modifiers.new("Decimate", "DECIMATE")
    mod.decimate_type = "COLLAPSE"
    mod.ratio = TARGET_TRIS / pre * 0.95
    bpy.ops.object.modifier_move_to_index(modifier=mod.name, index=0)
    bpy.ops.object.modifier_apply(modifier=mod.name)
tris = tri_count(mesh.data)
if tris > TARGET_TRIS:
    fail(f"triangle budget exceeded: {tris} > {TARGET_TRIS}")

# ---------- blade: rigid child of the right hand bone (bone-local: Y along the hand, Z palm normal) ----------
BLADE_LEN = 1.25
BLADE_BEND = 0.10  # metres the blade curves toward +X at the tip


def _add_box(bm, x0, x1, y0, y1, z0, z1):
    res = bmesh.ops.create_cube(bm, size=1.0)
    for v in res["verts"]:
        x, y, z = v.co
        v.co = ((x0 + x1) / 2 + x * (x1 - x0), (y0 + y1) / 2 + y * (y1 - y0), (z0 + z1) / 2 + z * (z1 - z0))


def build_blade(rig, body_mesh):
    bone = rig.data.bones["mixamorig:RightHand"]
    bm = bmesh.new()
    _add_box(bm, -0.014, 0.014, -0.05, 0.10, -0.014, 0.014)  # grip, centred on the palm
    _add_box(bm, -0.07, 0.07, 0.10, 0.125, -0.012, 0.012)  # crossguard
    seg = 16
    for i in range(seg):
        t0, t1 = i / seg, (i + 1) / seg
        y0, y1 = 0.125 + BLADE_LEN * t0, 0.125 + BLADE_LEN * t1
        cx = BLADE_BEND * ((t0 + t1) / 2) ** 2
        hw = 0.035 * (1.0 - 0.85 * ((t0 + t1) / 2))  # tapers to a point
        _add_box(bm, cx - hw, cx + hw, y0, y1 + 0.002, -0.008, 0.008)
    me = bpy.data.meshes.new("kozak_blade")
    bm.to_mesh(me)
    bm.free()
    if body_mesh.data.materials:
        me.materials.append(body_mesh.data.materials[0])  # same material as the body; runtime replaces it anyway
    blade = bpy.data.objects.new("kozak_blade", me)
    bpy.context.scene.collection.objects.link(blade)
    blade.parent = rig
    blade.parent_type = "BONE"
    blade.parent_bone = bone.name
    blade.matrix_parent_inverse = Matrix.Identity(4)
    # Bone parenting places the child origin at the bone tail; shift back to the head so the mesh is bone-local.
    blade.matrix_basis = Matrix.Translation((0.0, -bone.length, 0.0))
    return blade


# ---------- export: one glTF animation per authored action ----------
blade = build_blade(rig, mesh)
bpy.context.view_layer.update()
hand = rig.pose.bones["mixamorig:RightHand"]
print(f"SPIRIT blade parent={blade.parent_type} {blade.parent_bone} origin={tuple(round(c,3) for c in blade.matrix_world.translation)} hand_head={tuple(round(c,3) for c in (rig.matrix_world @ hand.head))}")

bpy.ops.object.select_all(action="SELECT")
rig.animation_data.action = clips["taunt"]["action"]
os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.export_scene.gltf(
    filepath=OUT,
    export_format="GLB",
    use_selection=True,
    export_animations=True,
    export_animation_mode="ACTIONS",
    export_skins=True,
    export_materials="EXPORT",
    export_image_format="NONE",
    export_yup=True,
)

# ---------- verify the written file ----------
with open(OUT, "rb") as fh:
    fh.read(12)
    chunk_len, _ = struct.unpack("<II", fh.read(8))
    doc = json.loads(fh.read(chunk_len))
names = sorted(a.get("name", "") for a in doc.get("animations", []))
print(f"SPIRIT clips in glb: {names}")
if names != sorted(EXPECTED_CLIPS):
    fail(f"glb clips must be exactly {sorted(EXPECTED_CLIPS)}: {names}")

meta = {"clips": {}}
for name in EXPECTED_CLIPS:
    info = clips[name]
    entry = {"duration": round(info["frames"] / FPS, 3), "fps": FPS}
    entry.update(GAIT.get(name, {}))
    if info["loop"]:
        entry["loop"] = True
    elif name != "taunt":
        entry["contactFrame"] = info["contact"]
    meta["clips"][name] = entry
with open(os.path.splitext(OUT)[0] + ".json", "w") as fh:
    json.dump(meta, fh, indent=2)
    fh.write("\n")
print(f"SPIRIT wrote {OUT} tris={tris}")
