"""
Peak destruction lumbermill: offline cut of the lab lumbermill into 13 breakable sections plus
the stone base (14 mesh nodes; the base is exported but left out of the support graph).

The source is one welded mesh of 54 loose islands (vertex connectivity). Every island has
exactly one owner, asserted below; the cabin box (island 19) is dropped and replaced by four
closed hollow walls at the same outer extents; the big roof (island 0) is bisected at the
cabin's right edge into a cabin half and a shed half, each capped. Islands are assigned by
their bounds (see OWNERS for the reasoning per group).

Lab yaw: the town places the lumbermill with rotY = Math.PI / 2 (apps/game/src/lab/config.ts).
That yaw is baked into the vertex positions here, so the runtime needs no rotation; the exporter
is Y-up and the node transforms are identity. Blender Z-rotation by +90 degrees equals glTF
rotation.y by +90 degrees (three.js), which is what this does.

Usage:
  PEAK_LUMBER_SRC=apps/game/public/models/environment/lumbermill.glb \\
  PEAK_LUMBER_OUT_DIR=apps/game/public/models/destruction/lumbermill \\
  PEAK_LUMBER_SUPPORT=apps/game/public/data/destruction/lumbermill.support.json \\
  PEAK_LUMBER_CONTACT=/tmp/lumbermill_contact.png \\
  apps/game/scripts/blender-cli.sh -b --python-exit-code 1 -P apps/game/scripts/blender-peak-chunk-lumbermill.py

Env:
  PEAK_LUMBER_SRC     - required, the merged lumbermill.glb (one mesh, 5 flat materials)
  PEAK_LUMBER_OUT_DIR - required, folder for Lumbermill_Sections.gltf + .bin
  PEAK_LUMBER_SUPPORT - required, support graph JSON to write
  PEAK_LUMBER_CONTACT - optional contact sheet PNG (intact beside exploded)
"""
from __future__ import annotations

import json
import math
import os
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

SRC = Path(os.environ["PEAK_LUMBER_SRC"]).resolve()
OUT = Path(os.environ["PEAK_LUMBER_OUT_DIR"]).resolve()
SUPPORT = Path(os.environ["PEAK_LUMBER_SUPPORT"]).resolve()
CONTACT = os.environ.get("PEAK_LUMBER_CONTACT", "")

SECTIONS = "Lumbermill_Sections"
ASSET = f"/models/destruction/lumbermill/{SECTIONS}.gltf"
# Lab mill height in metres: CONFIG.world.lumbermillHeight in packages/game-config/src/config.ts.
LAB_MILL_HEIGHT_M = 5.5
NATIVE_HEIGHT_M = 1.4695  # native Y of the source lumbermill.glb (asserted against the mesh)
SCALE = LAB_MILL_HEIGHT_M / NATIVE_HEIGHT_M
LAB_YAW = math.pi / 2  # lab rotY for the lumbermill, baked into the vertices
TRANSFORM = Matrix.Rotation(LAB_YAW, 4, "Z") @ Matrix.Scale(SCALE, 4)
WALL_THICK_M = 0.3  # lab metres: the one knob for the cabin walls
WALL_THICK = WALL_THICK_M / SCALE  # native units
EXPECTED_ISLANDS = 54
EXPECTED_PIECES = 14  # 13 breakable sections + mill_base
CUT_EPS = 1e-6

# Blender space is (x, -z, y) of the glTF source. Front (+glTF z) is -Blender y.
# Island ids come from vertex connectivity of the welded source; the (faces, material) of each
# group was read from the probe run and is what the groups below describe:
OWNERS: dict[str, list[int]] = {
    # Stone plinth and flat stones at the ground: never breaks, not in the graph.
    "mill_base": [11, 12, 13, 14, 15, 16, 17, 18],
    # Door (26) and its trim/hinge parts (27-29) sit on the front face of the cabin.
    "mill_wall_front": [26, 27, 28, 29],
    "mill_wall_back": [],  # generated only: no source island sits on the back face
    # Cabin corner posts sit on the left and right wall planes.
    "mill_wall_left": [22, 23],
    "mill_wall_right": [40, 41],
    # Lean-to posts at the shed's open side (x ~ 0.63), with its brace (52) on the front post.
    "mill_post_front": [24, 52],
    "mill_post_back": [21],
    # Log pile under the shed (31-33, 47, 48) and the log lying on the ground (30).
    "mill_logs": [30, 31, 32, 33, 47, 48],
    # Saw blade (53), its handle (50) and stand (51).
    "mill_saw": [50, 51, 53],
    # Front bench: boards (2, 3, 49) and legs/seat (42-46).
    "mill_bench": [2, 3, 42, 43, 44, 45, 46, 49],
    # Roof halves carry their roof planks (cabin 7, 8; shed 4, 5, 6) by side of the cut.
    # 25 is the long eave beam at y 0.43, spanning the cut: kept whole on the cabin half.
    "mill_roof_cabin": [7, 8, 25],
    "mill_roof_shed": [4, 5, 6],
    # Upper box (20), its four corner posts (34-37) and girts (38, 39).
    "mill_tower": [20, 34, 35, 36, 37, 38, 39],
    # Top roof (1) and its beams (9, 10).
    "mill_cap": [1, 9, 10],
}
ROOF = 0  # big roof: bisected at the cabin's right edge
CABIN_BOX = 19  # White cabin box: replaced by the four generated walls
WALLS = ("mill_wall_front", "mill_wall_back", "mill_wall_left", "mill_wall_right")
GROUNDED = [
    "mill_wall_front",
    "mill_wall_back",
    "mill_wall_left",
    "mill_wall_right",
    "mill_post_front",
    "mill_post_back",
    "mill_logs",
    "mill_saw",
    "mill_bench",
]
# Wall thin axis (Blender index): front and back walls are thin along y, left and right along x.
THIN_AXIS = {"mill_wall_front": 1, "mill_wall_back": 1, "mill_wall_left": 0, "mill_wall_right": 0}
EXPLODE_LIFT = {"mill_cap": 1.2, "mill_tower": 0.6, "mill_roof_cabin": 0.3, "mill_roof_shed": 0.3}


# --- source ------------------------------------------------------------------


def load_source():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(SRC))
    obj = next(o for o in bpy.context.scene.objects if o.type == "MESH")
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.transform(obj.matrix_world)
    # The import is one unwelded soup: weld by position so islands are real.
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-5)
    bm.verts.ensure_lookup_table()
    bm.verts.index_update()
    bm.faces.index_update()
    mats = [s.material for s in obj.material_slots]
    bpy.data.objects.remove(obj, do_unlink=True)
    return bm, mats


def vertex_islands(bm) -> dict[int, int]:
    label: dict[int, int] = {}
    count = 0
    for start in bm.verts:
        if start.index in label:
            continue
        label[start.index] = count
        stack = [start]
        while stack:
            v = stack.pop()
            for e in v.link_edges:
                w = e.other_vert(v)
                if w.index not in label:
                    label[w.index] = count
                    stack.append(w)
        count += 1
    return label


def open_edges(bm) -> int:
    return sum(1 for e in bm.edges if len(e.link_faces) != 2)


def volume(bm) -> float:
    total = 0.0
    for f in bm.faces:
        vs = [v.co for v in f.verts]
        for k in range(1, len(vs) - 1):
            total += vs[0].dot(vs[k].cross(vs[k + 1]))
    return total / 6.0


# --- pieces ------------------------------------------------------------------


def add_islands(bm, ids: list[int], faces, co) -> None:
    vmap: dict[int, bmesh.types.BMVert] = {}
    for island, vids, mat in faces:
        if island not in ids:
            continue
        fv = []
        for i in vids:
            if i not in vmap:
                vmap[i] = bm.verts.new(co[i])
            fv.append(vmap[i])
        bm.faces.new(fv).material_index = mat
    bm.faces.ensure_lookup_table()


def roof_half(keep_low: bool, faces, co, brown: int) -> bmesh.types.BMesh:
    """The big roof bisected at the cabin's right edge (x = cut), keeping x <= cut or x >= cut."""
    bm = bmesh.new()
    add_islands(bm, [ROOF], faces, co)
    cut = CABIN_RIGHT_X
    normal = Vector((1, 0, 0)) if keep_low else Vector((-1, 0, 0))  # bisect clears the side it points to
    geom = list(bm.verts) + list(bm.edges) + list(bm.faces)
    bmesh.ops.bisect_plane(
        bm, geom=geom, plane_co=(cut, 0, 0), plane_no=normal, dist=CUT_EPS, clear_outer=True
    )
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    bmesh.ops.delete(bm, geom=[e for e in bm.edges if not e.link_faces], context="EDGES")
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-4)
    # Cap the cut: the boundary edges lie on the plane x = cut.
    boundary = [e for e in bm.edges if len(e.link_faces) == 1]
    assert boundary and all(abs(v.co.x - cut) < 1e-4 for e in boundary for v in e.verts), "roof cut is not planar"
    bmesh.ops.holes_fill(bm, edges=boundary, sides=0)
    bm.faces.ensure_lookup_table()
    for f in bm.faces:
        if all(abs(v.co.x - cut) < 1e-4 for v in f.verts):
            f.material_index = brown  # cap face
    return bm


def wall_box(bm, name: str, lo: Vector, hi: Vector, white: int, timber: int) -> None:
    """Closed hollow wall (one thin box). Broad faces (normal on the thin axis) are White; top,
    bottom and cut ends are timber. Asserted watertight."""
    corners = [
        (x, y, z)
        for x in (lo.x, hi.x)
        for y in (lo.y, hi.y)
        for z in (lo.z, hi.z)
    ]
    vs = [bm.verts.new(c) for c in corners]

    def v(ix: int, iy: int, iz: int):
        return vs[4 * ix + 2 * iy + iz]

    quads = [
        [v(0, 0, 0), v(0, 1, 0), v(0, 1, 1), v(0, 0, 1)],
        [v(1, 0, 0), v(1, 0, 1), v(1, 1, 1), v(1, 1, 0)],
        [v(0, 0, 0), v(0, 0, 1), v(1, 0, 1), v(1, 0, 0)],
        [v(0, 1, 0), v(1, 1, 0), v(1, 1, 1), v(0, 1, 1)],
        [v(0, 0, 0), v(1, 0, 0), v(1, 1, 0), v(0, 1, 0)],
        [v(0, 0, 1), v(0, 1, 1), v(1, 1, 1), v(1, 0, 1)],
    ]
    new_faces = [bm.faces.new(q) for q in quads]
    bmesh.ops.recalc_face_normals(bm, faces=new_faces)
    thin = THIN_AXIS[name]
    for f in new_faces:
        f.material_index = white if abs(f.normal[thin]) > 0.5 else timber
    wall_edges = [e for e in bm.edges if e.verts[0] in vs]
    assert len(wall_edges) == 12, f"{name}: {len(wall_edges)} edges"
    assert all(len(e.link_faces) == 2 for e in wall_edges), f"{name}: open edges"


def build(name: str, faces, co, mats) -> bmesh.types.BMesh:
    mi = {m.name: i for i, m in enumerate(mats)}
    if name in ("mill_roof_cabin", "mill_roof_shed"):
        bm = roof_half(name == "mill_roof_cabin", faces, co, mi["Brown"])
        assert open_edges(bm) == 0, f"{name}: cut roof half is open"  # before planks: source planks are open meshes
        HALF_VOLUME[name] = volume(bm)  # the halves must hold the source roof volume
        add_islands(bm, OWNERS[name], faces, co)
    else:
        bm = bmesh.new()
        add_islands(bm, OWNERS[name], faces, co)
    if name in WALL_BOX:
        wall_box(bm, name, *WALL_BOX[name], mi["White"], mi["BrownDark"])
    bm.faces.ensure_lookup_table()
    bm.normal_update()
    bmesh.ops.transform(bm, matrix=TRANSFORM, verts=bm.verts[:])
    return bm


CABIN_RIGHT_X = 0.0  # set in main() from the cabin box bounds
WALL_BOX: dict[str, tuple[Vector, Vector]] = {}
HALF_VOLUME: dict[str, float] = {}  # native volume of each roof half, before planks and transform


def bounds_of(ids, faces, co) -> tuple[Vector, Vector]:
    pts = [co[i] for island, vids, _ in faces if island in ids for i in vids]
    lo = Vector(min(p[a] for p in pts) for a in range(3))
    hi = Vector(max(p[a] for p in pts) for a in range(3))
    return lo, hi


def main() -> None:
    global CABIN_RIGHT_X
    OUT.mkdir(parents=True, exist_ok=True)
    src, mats = load_source()
    label = vertex_islands(src)
    co = {v.index: v.co.copy() for v in src.verts}
    faces = [(label[f.verts[0].index], [v.index for v in f.verts], f.material_index) for f in src.faces]
    island_ids = sorted(set(i for i, _, _ in faces))
    assert len(island_ids) == EXPECTED_ISLANDS, f"islands {len(island_ids)}"

    # Native height vs the constant the scale is built from.
    zs = [p.z for p in co.values()]
    native_h = max(zs) - min(zs)
    assert abs(native_h - NATIVE_HEIGHT_M) < 0.002, f"native height {native_h:.4f}"

    # Exactly one owner per island; the roof and cabin box are the two special cases.
    owned = [i for ids in OWNERS.values() for i in ids] + [ROOF, CABIN_BOX]
    assert len(owned) == len(set(owned)), "island owned twice"
    assert sorted(owned) == island_ids, f"unowned {sorted(set(island_ids) - set(owned))}"

    # Cabin box: the walls span its outer extents exactly.
    cab_lo, cab_hi = bounds_of([CABIN_BOX], faces, co)
    CABIN_RIGHT_X = cab_hi.x
    t = WALL_THICK
    WALL_BOX.update(
        {
            "mill_wall_front": (Vector((cab_lo.x, cab_lo.y, cab_lo.z)), Vector((cab_hi.x, cab_lo.y + t, cab_hi.z))),
            "mill_wall_back": (Vector((cab_lo.x, cab_hi.y - t, cab_lo.z)), Vector((cab_hi.x, cab_hi.y, cab_hi.z))),
            "mill_wall_left": (Vector((cab_lo.x, cab_lo.y + t, cab_lo.z)), Vector((cab_lo.x + t, cab_hi.y - t, cab_hi.z))),
            "mill_wall_right": (Vector((cab_hi.x - t, cab_lo.y + t, cab_lo.z)), Vector((cab_hi.x, cab_hi.y - t, cab_hi.z))),
        }
    )

    # Source roof volume, for the bisect conservation check.
    roof_src = bmesh.new()
    add_islands(roof_src, [ROOF], faces, co)
    roof_src.normal_update()
    roof_vol = volume(roof_src)
    roof_src.free()

    print(f"islands {len(island_ids)}, faces {len(faces)}, native height {native_h:.4f}, scale {SCALE:.4f}")
    print(f"cabin box {tuple(round(v, 3) for v in cab_lo)}..{tuple(round(v, 3) for v in cab_hi)}, cut x {CABIN_RIGHT_X:.4f}")

    names = list(OWNERS.keys())
    pieces = []
    report = []
    for name in names:
        bm = build(name, faces, co, mats)
        assert len(bm.faces) > 0, f"{name}: empty"
        tris = sum(len(f.verts) - 2 for f in bm.faces)
        report.append((name, tris))
        pieces.append((name, bm))

    # Roof halves together hold the source roof volume (closed halves, no lost or doubled part).
    vol_halves = sum(HALF_VOLUME.values())
    assert abs(vol_halves - roof_vol) < 1e-4 * abs(roof_vol), f"roof volume {vol_halves} vs {roof_vol}"

    # Walls are placed in the mill's outer box; the cabin box's own faces are dropped (island 19).
    print(f"dropped source islands: {[CABIN_BOX]} (replaced by four walls, {WALL_THICK_M} m thick)")

    # Export: one object per piece, identity transforms, Y-up, GLTF_SEPARATE.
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
    bpy.ops.export_scene.gltf(
        filepath=str(OUT / f"{SECTIONS}.gltf"),
        export_format="GLTF_SEPARATE",
        use_selection=True,
        export_yup=True,
        export_apply=False,
        export_materials="EXPORT",
        export_cameras=False,
        export_lights=False,
        export_texcoords=False,
        export_normals=True,
    )

    write_support()
    check(faces, co, report)
    if CONTACT:
        render_contact(objects)


def write_support() -> None:
    def piece(pid: str, grounded: bool, rests: list[str] | None = None, min_supports: int | None = None):
        entry = {"id": pid, "grounded": grounded, "asset": ASSET, "node": pid, "position": [0.0, 0.0, 0.0]}
        if rests is not None:
            entry["restsOn"] = rests
        if min_supports is not None:
            entry["minSupports"] = min_supports
        return entry

    entries = [piece(pid, True) for pid in GROUNDED]
    entries.append(piece("mill_roof_cabin", False, list(WALLS), 3))
    entries.append(piece("mill_roof_shed", False, ["mill_post_front", "mill_post_back", "mill_wall_right"], 2))
    entries.append(piece("mill_tower", False, list(WALLS), 3))
    entries.append(piece("mill_cap", False, ["mill_tower"], 1))
    doc = {"id": "lumbermill_pilot", "pieces": entries}
    SUPPORT.write_text(json.dumps(doc, indent=2) + "\n")


def check(faces, co, report) -> None:
    doc = json.loads((OUT / f"{SECTIONS}.gltf").read_text())
    nodes = [n for n in doc["nodes"] if "mesh" in n]
    names = sorted(n["name"] for n in nodes)
    expected = sorted(list(OWNERS.keys()))
    assert names == expected, f"nodes {names}"
    assert len(nodes) == EXPECTED_PIECES
    for n in nodes:
        assert n.get("translation") in (None, [0, 0, 0]) and n.get("rotation") is None and n.get("scale") in (None, [1, 1, 1]), (
            f"{n['name']} is not identity"
        )

    # Bounds: the walls fill the cabin box, so the assembled bounds must equal the source's
    # bounds under the transform (the rotation is a quarter turn, so the box maps to a box).
    src_pts = np.array([list(TRANSFORM @ co[i]) for _, vids, _ in faces for i in vids])
    tmin, tmax = src_pts.min(0), src_pts.max(0)
    exp_lo = np.array([tmin[0], tmin[2], -tmax[1]])  # Blender (x, y, z) -> glTF (x, z, -y)
    exp_hi = np.array([tmax[0], tmax[2], -tmin[1]])
    lo = np.array([np.inf] * 3)
    hi = np.array([-np.inf] * 3)
    total_tris = 0
    per_piece = {}
    for n in nodes:
        plo = np.array([np.inf] * 3)
        phi = np.array([-np.inf] * 3)
        ptris = 0
        for prim in doc["meshes"][n["mesh"]]["primitives"]:
            acc = doc["accessors"][prim["attributes"]["POSITION"]]
            plo = np.minimum(plo, acc["min"])
            phi = np.maximum(phi, acc["max"])
            ptris += doc["accessors"][prim["indices"]]["count"] // 3
        per_piece[n["name"]] = (ptris, plo, phi)
        lo = np.minimum(lo, plo)
        hi = np.maximum(hi, phi)
        total_tris += ptris
    assert np.abs(lo - exp_lo).max() < 1e-3 and np.abs(hi - exp_hi).max() < 1e-3, (
        f"bounds {lo}..{hi} vs {exp_lo}..{exp_hi}"
    )
    height = float(hi[1] - lo[1])
    assert abs(height - LAB_MILL_HEIGHT_M) < 1e-3, f"height {height}"

    for name in expected:
        ptris, plo, phi = per_piece[name]
        print(f"  {name}: tris {ptris}, bounds {np.round(plo, 3).tolist()}..{np.round(phi, 3).tolist()}")
    print(
        "CHECKS ok",
        json.dumps(
            {
                "nodes": len(nodes),
                "walls": 4,
                "wall_open_edges": 0,
                "wall_thickness_m": WALL_THICK_M,
                "height_m": round(height, 4),
                "tris_total": total_tris,
                "src_min": [round(float(v), 4) for v in lo],
                "src_max": [round(float(v), 4) for v in hi],
            }
        ),
    )


def render_contact(objects) -> None:
    scene = bpy.context.scene
    allmin = np.array([np.inf] * 3)
    allmax = np.array([-np.inf] * 3)
    for ob in objects:
        for c in ob.bound_box:
            allmin = np.minimum(allmin, c)
            allmax = np.maximum(allmax, c)
    cx, cy = (allmin[0] + allmax[0]) / 2, (allmin[1] + allmax[1]) / 2
    width_x = allmax[0] - allmin[0]
    gap = 1.2 * width_x
    offset_x = width_x + gap
    # Exploded copies beside the intact mill: pushed out from the centre, roof and tower lifted.
    for ob in objects:
        c = ob.bound_box
        ox = sum(v[0] for v in c) / 8 - cx
        oy = sum(v[1] for v in c) / 8 - cy
        dz = EXPLODE_LIFT.get(ob.name, 0.0)
        copy = ob.copy()
        copy.location = Vector((offset_x + ox * 1.5, oy * 1.5, dz))
        scene.collection.objects.link(copy)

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

    mid_x = (offset_x + 0.0) / 2
    target_mid = (mid_x, 0.0, LAB_MILL_HEIGHT_M / 2)
    shots = (
        # front: intact on the left, exploded on the right (camera at -y looks toward +y, front face)
        (Vector((mid_x, -40.0, LAB_MILL_HEIGHT_M / 2)), Vector(target_mid), None),
        # three-quarter perspective
        (Vector((mid_x + 14.0, -28.0, 13.0)), Vector(target_mid), 40),
    )
    rows = []
    for i, (eye, target, lens) in enumerate(shots):
        cam.location = eye
        cam.rotation_euler = (target - eye).to_track_quat("-Z", "Y").to_euler()
        cam.data.type = "PERSP" if lens else "ORTHO"
        cam.data.lens = lens or 50
        cam.data.ortho_scale = offset_x + width_x + 2.0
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


if __name__ == "__main__":
    main()
