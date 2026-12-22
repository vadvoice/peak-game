"""
Peak mesh cleanup (fixed order). See docs/art/model-creation-pipeline.md
and docs/art/kozak-model-process.md.
  blender -b input.blend --python blender-peak-mesh-cleanup.py
Env:
  PEAK_CLEANUP_BLEND — optional if -b already opened file
  PEAK_CLEANUP_OUTPUT — required .glb path
  PEAK_CLEANUP_TARGET_TRIS — default 7000
  PEAK_CLEANUP_MESH — object name, default 'model'
"""
from __future__ import annotations

import math
import os
import sys

import bpy
from mathutils import Color, Vector

TARGET_TRIS = int(os.environ.get("PEAK_CLEANUP_TARGET_TRIS", "7000"))
OUT_GLB = os.environ.get("PEAK_CLEANUP_OUTPUT", "")
MESH_NAME = os.environ.get("PEAK_CLEANUP_MESH", "model")

PALETTE = [
    ("skin", 0xE8B89A),
    ("linen", 0xE5DED1),
    ("brown", 0x5D4037),
    ("crimson", 0x8B1E1E),
    ("green", 0x2E4D32),
    ("ink", 0x1A1615),
]


def hex_to_rgb(h: int) -> tuple[float, float, float]:
    return ((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255


def tri_count(mesh: bpy.types.Mesh) -> int:
    return sum(len(p.vertices) for p in mesh.polygons)


def ensure_object_mode() -> None:
    if bpy.context.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")


def get_mesh_ob() -> bpy.types.Object:
    ob = bpy.data.objects.get(MESH_NAME)
    if ob and ob.type == "MESH":
        return ob
    for ob in bpy.data.objects:
        if ob.type == "MESH":
            return ob
    raise RuntimeError("no mesh object")


def sample_palette_from_uv(me: bpy.types.Mesh, img: bpy.types.Image) -> None:
    w, h = img.size
    px = img.pixels
    cols = [hex_to_rgb(hx) for _, hx in PALETTE]

    def nearest(rgb: tuple[float, float, float]) -> int:
        best_i = 0
        best_d = 1e9
        for i, c in enumerate(cols):
            d = sum((a - b) ** 2 for a, b in zip(rgb, c))
            if d < best_d:
                best_d = d
                best_i = i
        return best_i

    uv = me.uv_layers.active.data if me.uv_layers.active else None
    if not uv:
        return
    materials = [bpy.data.materials.new(name=n) for n, _ in PALETTE]
    for i, mat in enumerate(materials):
        mat.use_nodes = True
        bsdf = mat.node_tree.nodes.get("Principled BSDF")
        if bsdf:
            bsdf.inputs["Base Color"].default_value = (*cols[i], 1.0)
            bsdf.inputs["Roughness"].default_value = 0.85
    me.materials.clear()
    for mat in materials:
        me.materials.append(mat)

    counts = [0] * len(PALETTE)
    for poly in me.polygons:
        u, v = 0.0, 0.0
        for li in poly.loop_indices:
            u += uv[li].uv.x
            v += uv[li].uv.y
        u /= len(poly.loop_indices)
        v /= len(poly.loop_indices)
        x = min(w - 1, max(0, int(u * w)))
        y = min(h - 1, max(0, int((1.0 - v) * h)))
        i = (y * w + x) * 4
        rgb = px[i], px[i + 1], px[i + 2]
        slot = nearest(rgb)
        poly.material_index = slot
        counts[slot] += 1
    print("palette face counts", counts)


def run() -> None:
    if not OUT_GLB:
        print("PEAK_CLEANUP_OUTPUT required", file=sys.stderr)
        sys.exit(1)

    ensure_object_mode()
    ob = get_mesh_ob()
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)

    # Applied scale/rot before topology ops
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)

    me = ob.data
    print("tris_start", tri_count(me))

    # 1 merge by distance
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.remove_doubles(threshold=0.0005)
    bpy.ops.object.mode_set(mode="OBJECT")

    # 2 decimate to budget (full mesh; mirror later restores symmetry ~same count)
    for _ in range(4):
        tris = tri_count(me)
        if tris <= TARGET_TRIS:
            break
        ratio = min(1.0, TARGET_TRIS / max(tris, 1))
        dec = ob.modifiers.new("PeakDecimate", "DECIMATE")
        dec.ratio = ratio
        dec.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier="PeakDecimate")
    print("tris_after_decimate", tri_count(me))

    # 3 recolorize ≤6 flat (sample UV → palette)
    tex = bpy.data.images.get("texture_0.png")
    if tex:
        sample_palette_from_uv(me, tex)
    else:
        mat = bpy.data.materials.new("flat_skin")
        mat.use_nodes = True
        bsdf = mat.node_tree.nodes.get("Principled BSDF")
        if bsdf:
            bsdf.inputs["Base Color"].default_value = (*hex_to_rgb(0xE8B89A), 1.0)
        me.materials.clear()
        me.materials.append(mat)

    # 4 cut half + mirror (X axis)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.bisect(
        plane_co=(0, 0, 0),
        plane_no=(1, 0, 0),
        clear_inner=True,
        clear_outer=False,
    )
    bpy.ops.object.mode_set(mode="OBJECT")
    mir = ob.modifiers.new("PeakMirror", "MIRROR")
    mir.use_axis[0] = True
    bpy.ops.object.modifier_apply(modifier="PeakMirror")

    # 5 degenerate dissolve + delete loose
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.dissolve_degenerate()
    bpy.ops.mesh.delete_loose()
    bpy.ops.object.mode_set(mode="OBJECT")

    # 6 shade smooth by angle
    if hasattr(bpy.ops.object, "shade_smooth_by_angle"):
        bpy.ops.object.shade_smooth_by_angle(angle=math.radians(40))
    else:
        bpy.ops.object.shade_smooth()
        me.use_auto_smooth = True
        me.auto_smooth_angle = math.radians(40)

    # 7 fix bad faces (light pass)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="DESELECT")
    bpy.ops.mesh.select_non_manifold()
    bpy.ops.mesh.dissolve_degenerate()
    bpy.ops.mesh.delete_loose()
    bpy.ops.object.mode_set(mode="OBJECT")

    # scale to ~1.6 m human height (Peak CONFIG.world.humanHeight)
    zs = [ob.matrix_world @ Vector(v.co) for v in me.vertices]
    height = max(v.z for v in zs) - min(v.z for v in zs)
    if height > 0.01:
        s = 1.6 / height
        ob.scale = (s, s, s)
        bpy.ops.object.transform_apply(scale=True)
        print("scaled_to_humanHeight", 1.6, "was", height)

    print("tris_final", tri_count(me))

    os.makedirs(os.path.dirname(os.path.abspath(OUT_GLB)), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=os.path.abspath(OUT_GLB),
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_texcoords=True,
        export_materials="EXPORT",
        export_image_format="AUTO",
    )
    print("exported", OUT_GLB)


if __name__ == "__main__":
    run()