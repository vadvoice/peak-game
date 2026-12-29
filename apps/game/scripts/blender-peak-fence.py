"""
Peak destruction fence: offline cut of the lab wooden straight fence into a run of
bays, each bay split into one panel (picket run) and posts at the joints.

The source fence_wood_straight.gltf is one closed picket bay (welded: 108 verts, 212 tris,
manifold, no open edges) with no separate posts. Each bay is cut at BAY_CUT (native metres
from the bay centre along the run axis): the middle becomes a panel, the two ends become
half posts. A post sits at each joint and is the two end slices that meet there, so a
BAYS-bay run has BAYS panels and BAYS + 1 posts. Pieces stay where they were assembled, in
native units (the lab scale is applied at runtime from scale-table.json shipped-fence-wood-straight).

Support rule: posts are grounded; a panel rests on its two neighbouring posts with
minSupports 2, so the panel falls as soon as either of its posts falls.

Usage:
  apps/game/scripts/blender-cli.sh -b --python-exit-code 1 -P apps/game/scripts/blender-peak-fence.py
Env (all optional, defaults are the repo paths):
  PEAK_FENCE_SRC, PEAK_FENCE_OUT_DIR, PEAK_FENCE_SUPPORT, PEAK_FENCE_CONTACT (PNG, optional)
"""
from __future__ import annotations

import json
import os
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[3]
SRC = Path(os.environ.get("PEAK_FENCE_SRC", ROOT / "apps/game/public/models/environment/fence_wood_straight.gltf")).resolve()
OUT = Path(os.environ.get("PEAK_FENCE_OUT_DIR", ROOT / "apps/game/public/models/destruction/fence")).resolve()
SUPPORT = Path(os.environ.get("PEAK_FENCE_SUPPORT", ROOT / "apps/game/public/data/destruction/fence.support.json")).resolve()
CONTACT = os.environ.get("PEAK_FENCE_CONTACT", "")

SECTIONS = "Fence_Sections"
ASSET = f"/models/destruction/fence/{SECTIONS}.gltf"
BAYS = 4
BAY_CUT = 0.5  # native metres from the bay centre: panel inside, post halves outside
EXPECTED_SRC_VERTS = 108  # welded source vertex count, asserted so a changed source fails loudly
EXPECTED_SRC_TRIS = 212
BOUNDS_TOL = 0.02


def load_source():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(SRC))
    obj = next(o for o in bpy.context.scene.objects if o.type == "MESH")
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.transform(obj.matrix_world)
    # The import is one unwelded soup: weld by position so the cut sees a closed mesh.
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-5)
    bm.verts.ensure_lookup_table()
    bm.faces.ensure_lookup_table()
    bm.normal_update()
    mats = [s.material for s in obj.material_slots]
    bpy.data.objects.remove(obj, do_unlink=True)
    return bm, mats


def open_edges(bm) -> int:
    return sum(1 for e in bm.edges if len(e.link_faces) != 2)


def cut_keep(bm, y0: float, keep_above: bool) -> None:
    """Cut bm on the plane y = y0 (Blender Y is the run axis) and drop the side not kept."""
    geom = list(bm.verts) + list(bm.edges) + list(bm.faces)
    bmesh.ops.bisect_plane(bm, geom=geom, plane_co=Vector((0, y0, 0)), plane_no=Vector((0, 1, 0)), dist=1e-6)
    if keep_above:
        drop = [f for f in bm.faces if f.calc_center_median().y < y0 - 1e-5]
    else:
        drop = [f for f in bm.faces if f.calc_center_median().y > y0 + 1e-5]
    bmesh.ops.delete(bm, geom=drop, context="FACES")
    bmesh.ops.delete(bm, geom=[e for e in bm.edges if not e.link_faces], context="EDGES")
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    # Cap the new open boundary on the cut plane.
    rim = [e for e in bm.edges if len(e.link_faces) == 1]
    if rim:
        bmesh.ops.holes_fill(bm, edges=rim, sides=0)
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-5)


def bay_slice(src, k: int, span: float, lo: float | None, hi: float | None):
    """Copy of bay k (centred on the run axis), cut to bay-local y in [lo, hi]. None = keep that end."""
    bm = src.copy()
    centre = (k - (BAYS - 1) / 2) * span
    bmesh.ops.translate(bm, vec=(0, centre, 0), verts=bm.verts)
    if lo is not None:
        cut_keep(bm, centre + lo, keep_above=True)
    if hi is not None:
        cut_keep(bm, centre + hi, keep_above=False)
    return bm


def append(target, src) -> None:
    """Copy src faces into target as their own shells, keeping material index and UVs."""
    vmap = {v: target.verts.new(v.co) for v in src.verts}
    src_uv = src.loops.layers.uv.active
    tgt_uv = target.loops.layers.uv.active or target.loops.layers.uv.new("UVMap")
    for f in src.faces:
        nf = target.faces.new([vmap[v] for v in f.verts])
        nf.material_index = f.material_index
        if src_uv:
            for tl, sl in zip(nf.loops, f.loops):
                tl[tgt_uv].uv = sl[src_uv].uv


def build_pieces(src):
    span = max(v.co.y for v in src.verts) - min(v.co.y for v in src.verts)
    pieces = []  # (node name, bmesh)
    for k in range(BAYS):
        panel = bay_slice(src, k, span, -BAY_CUT, BAY_CUT)
        tgt = bmesh.new()
        append(tgt, panel)
        pieces.append((f"fence_panel_{k}", tgt))
    for j in range(BAYS + 1):
        tgt = bmesh.new()
        if j > 0:  # right end of bay j-1
            append(tgt, bay_slice(src, j - 1, span, BAY_CUT, None))
        if j < BAYS:  # left end of bay j
            append(tgt, bay_slice(src, j, span, None, -BAY_CUT))
        pieces.append((f"fence_post_{j}", tgt))
    return pieces, span


def export(pieces, mats) -> list:
    bpy.ops.object.select_all(action="DESELECT")
    objects = []
    for name, bm in pieces:
        me = bpy.data.meshes.new(name)
        for m in mats:
            me.materials.append(m)
        bm.to_mesh(me)
        me.update()
        ob = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(ob)
        ob.select_set(True)
        objects.append(ob)
        bm.free()
    bpy.context.view_layer.objects.active = objects[0]
    OUT.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(OUT / f"{SECTIONS}.gltf"),
        export_format="GLTF_SEPARATE",
        use_selection=True,
        export_yup=True,
        export_apply=False,
        export_materials="EXPORT",
        export_cameras=False,
        export_lights=False,
        export_texcoords=True,
        export_normals=True,
    )
    return objects


def write_support() -> None:
    def piece(pid, grounded, rests=None, min_supports=None):
        e = {"id": pid, "grounded": grounded, "asset": ASSET, "node": pid, "position": [0.0, 0.0, 0.0]}
        if rests is not None:
            e["restsOn"] = rests
            e["minSupports"] = min_supports
        return e

    entries = [piece(f"fence_post_{j}", True) for j in range(BAYS + 1)]
    for k in range(BAYS):
        entries.append(piece(f"fence_panel_{k}", False, [f"fence_post_{k}", f"fence_post_{k + 1}"], 2))
    SUPPORT.write_text(json.dumps({"id": "fence_pilot", "pieces": entries}, indent=2) + "\n")


def check(src, span, pieces, tris_by_name) -> None:
    doc = json.loads((OUT / f"{SECTIONS}.gltf").read_text())
    nodes = [n for n in doc["nodes"] if "mesh" in n]
    names = sorted(n["name"] for n in nodes)
    expected = sorted(n for n, _ in pieces)
    assert names == expected, f"nodes {names}"
    lo = np.array([np.inf] * 3)
    hi = np.array([-np.inf] * 3)
    total = 0
    for n in nodes:
        for prim in doc["meshes"][n["mesh"]]["primitives"]:
            acc = doc["accessors"][prim["attributes"]["POSITION"]]
            lo = np.minimum(lo, acc["min"])
            hi = np.maximum(hi, acc["max"])
            total += doc["accessors"][prim["indices"]]["count"] // 3
    # glTF axes: x thickness, y height, z run. Source bounds with the run extended to the full span.
    src_lo = np.array([-1.05, -0.05, -BAYS * span / 2])
    src_hi = np.array([-0.95, 0.5, BAYS * span / 2])
    size = src_hi - src_lo
    drift = float(max((np.abs(lo - src_lo) / size).max(), (np.abs(hi - src_hi) / size).max()))
    assert drift < BOUNDS_TOL, f"bounds drift {drift:.4f} lo {lo} hi {hi}"
    assert all(t > 0 for t in tris_by_name.values())
    print(json.dumps({
        "nodes": len(nodes),
        "panels": BAYS,
        "posts": BAYS + 1,
        "bay_width_native": round(span, 4),
        "tris_total": total,
        "bounds_drift": round(drift, 5),
        "run_lo": [round(float(v), 4) for v in lo],
        "run_hi": [round(float(v), 4) for v in hi],
    }))


def render_contact(objects) -> None:
    scene = bpy.context.scene
    exploded = []
    for ob in objects:  # copies lifted above the intact run
        copy = ob.copy()
        copy.location = Vector((0.0, 0.0, 1.2))
        scene.collection.objects.link(copy)
        exploded.append(copy)
    world = bpy.data.worlds.new("w")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.6, 0.65, 0.75, 1)
    scene.world = world
    for energy, rot in ((3.0, (0.7, 0.3, 0.5)), (1.0, (2.6, 0.4, 0))):
        sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
        sun.data.energy, sun.rotation_euler = energy, rot
        scene.collection.objects.link(sun)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    scene.collection.objects.link(cam)
    scene.camera = cam
    scene.view_settings.view_transform = "Standard"
    width, height = 1200, 640
    scene.render.resolution_x, scene.render.resolution_y = width, height
    shots = (
        ((-8.0, 0.0, 0.6), (-1.0, 0.0, 0.6), None),  # side: intact run low, exploded run lifted
        ((-5.0, -6.0, 2.2), (-1.0, 0.0, 0.4), 40),  # three-quarter perspective
    )
    rows = []
    for i, (eye, target, lens) in enumerate(shots):
        cam.location = eye
        cam.rotation_euler = (Vector(target) - Vector(eye)).to_track_quat("-Z", "Y").to_euler()
        cam.data.type = "PERSP" if lens else "ORTHO"
        cam.data.lens = lens or 50
        cam.data.ortho_scale = 6.0
        path = f"{CONTACT}.{i}.png"
        scene.render.filepath = path
        bpy.ops.render.render(write_still=True)
        img = bpy.data.images.load(path)
        rows.append(np.array(img.pixels[:], np.float32).reshape(height, width, 4))
        bpy.data.images.remove(img)
        os.remove(path)
    sheet = bpy.data.images.new("sheet", width, height * len(rows))
    sheet.pixels = np.vstack(rows[::-1]).ravel().tolist()
    sheet.filepath_raw, sheet.file_format = CONTACT, "PNG"
    sheet.save()


def main() -> None:
    src, mats = load_source()
    assert len(src.verts) == EXPECTED_SRC_VERTS, f"source verts {len(src.verts)}"
    assert len(src.faces) == EXPECTED_SRC_TRIS, f"source faces {len(src.faces)}"
    assert open_edges(src) == 0, "source is not closed"
    pieces, span = build_pieces(src)
    tris = {}
    for name, bm in pieces:
        assert len(bm.faces) > 0, f"{name}: empty"
        assert open_edges(bm) == 0, f"{name}: open edges"
        tris[name] = sum(len(f.verts) - 2 for f in bm.faces)
    objects = export(pieces, mats)
    write_support()
    check(src, span, pieces, tris)
    if CONTACT:
        render_contact(objects)


if __name__ == "__main__":
    main()
