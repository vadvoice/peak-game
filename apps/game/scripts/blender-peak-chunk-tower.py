"""
Peak destruction watchtower: offline cut of the lab watchtower into 13 in-place sections.

Three tiers of four wedges (front, right, back, left around the shaft axis) plus one
parapet/top piece. The source shaft shell (below the parapet) is dropped and replaced by
generated closed wall blocks: one annular 4-facet sector per wedge and tier, WALL_THICK_M
thick in the lab. Sections are scaled to the lab tower height on export and stay where they
were assembled, so the mesh coordinates carry the layout and the support graph uses position
[0, 0, 0]. Source loose parts (door, porch, windows, bricks, flags) go to the section holding
their centre, or are cut by the wedge planes when they straddle one. Flat stepping stones in
front of the door are dropped.

Usage:
  PEAK_TOWER_SRC=apps/game/public/models/environment/watchtower.glb \\
  PEAK_TOWER_OUT_DIR=apps/game/public/models/destruction/tower \\
  PEAK_TOWER_SUPPORT=apps/game/public/data/destruction/watchtower.support.json \\
  PEAK_TOWER_CONTACT=/tmp/tower_contact.png \\
  apps/game/scripts/blender-cli.sh -b --python-exit-code 1 -P apps/game/scripts/blender-peak-chunk-tower.py

Env:
  PEAK_TOWER_SRC     - required, the merged watchtower.glb (one mesh, 4 flat materials)
  PEAK_TOWER_OUT_DIR - required, folder for Watchtower_Sections.gltf + .bin
  PEAK_TOWER_SUPPORT - required, support graph JSON to write
  PEAK_TOWER_CONTACT - optional contact sheet PNG (intact beside exploded)
"""
from __future__ import annotations

import json
import math
import os
from collections import Counter
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Vector

SRC = Path(os.environ["PEAK_TOWER_SRC"]).resolve()
OUT = Path(os.environ["PEAK_TOWER_OUT_DIR"]).resolve()
SUPPORT = Path(os.environ["PEAK_TOWER_SUPPORT"]).resolve()
CONTACT = os.environ.get("PEAK_TOWER_CONTACT", "")

SECTIONS = "Watchtower_Sections"
ASSET = f"/models/destruction/tower/{SECTIONS}.gltf"
TIER_CUT = (0.78, 1.25, 1.67)  # native y of the three cuts
# Lab tower height in metres. Lab-only: the shared fort and strip keep watchtowerHeight = 7 m in shared config.
LAB_TOWER_HEIGHT_M = 10.5
NATIVE_HEIGHT_M = 1.9785  # native Y of the source watchtower.glb
TOWER_SCALE = LAB_TOWER_HEIGHT_M / NATIVE_HEIGHT_M
# Door panel: native z is stretched by this factor (about its bottom) so the opening reads as a human doorway.
# 0.311 native * TOWER_SCALE * factor = 1.82 m at the 10.5 m tower (lab house door opening is 2.14 m).
# Capped at 1.1: the door top must stay under the canopy (native z 0.416), which is not stretched.
DOOR_HEIGHT_FACTOR = 1.1
DOOR_CENTRE = Vector((0.0, -0.246, 0.22))  # native centre of the front door panel (BrownDark, outside the wall)
DOOR_FACES = 80  # its native face count, asserted so a changed source fails loudly
# Shaft axis: glTF (x 0, z -0.41). Blender space is (x, -z, y), so the axis is at y = 0.41.
AXIS = Vector((0.0, 0.41, 0.0))
CAP_MATERIAL = "StoneDark"
WALL_THICK_M = 0.55  # wall thickness in lab metres: the one knob for the wall blocks
WALL_THICK = WALL_THICK_M / TOWER_SCALE  # native units, so it scales back to WALL_THICK_M
BASE_Z = -0.026  # native underside of the source base
OUTER_R = (0.47, 0.42, 0.42)  # outer radius per tier (native): base lip band, then the shaft
SHAFT_MAX_R = 0.5  # shell faces inside this radius, below the parapet, are the shaft to replace
FACETS = 4  # facets per wedge: the 16-sided source, 22.5 degrees each
STEP_MAX_THICK = 0.02  # flat stepping stones: island thickness in native y
STEP_MIN_FRONT = 0.25  # and in front of the door (glTF z, Blender -y)
SMALL_FACES = 40  # islands below this are loose parts: kept whole, never cut
BOUNDS_TOL = 0.02
TRIS_MIN = 1
EXPECTED_PIECES = 13
WALL_FACES = 2 * FACETS + 2 * FACETS + 2  # outer, inner, top, underside, two cut ends
PLANE_EPS = 1e-5

# Wedge keep-regions: each entry is two half-space normals (keep where n.(p - AXIS) >= 0).
WEDGE_NORMALS = {
    0: [(-1, -1), (1, -1)],  # front (+z glTF): -v >= |u|
    1: [(1, -1), (1, 1)],  # right (+x): u >= |v|
    2: [(-1, 1), (1, 1)],  # back (-z): v >= |u|
    3: [(-1, -1), (-1, 1)],  # left (-x): -u >= |v|
}
WEDGE_NAMES = {0: "front", 1: "right", 2: "back", 3: "left"}
TIER_TAG = {0: "b", 1: "m1", 2: "m2"}


def tier_planes(tier: int) -> list[tuple[Vector, Vector]]:
    planes = []
    if tier > 0:
        planes.append((Vector((0, 0, 1)), Vector((0, 0, TIER_CUT[tier - 1]))))
    if tier < 3:
        planes.append((Vector((0, 0, -1)), Vector((0, 0, TIER_CUT[tier]))))
    return planes


def piece_planes(tier: int, wedge: int | None) -> list[tuple[Vector, Vector]]:
    planes = tier_planes(tier)
    if wedge is not None:
        planes += [(Vector((a, b, 0.0)), AXIS) for a, b in WEDGE_NORMALS[wedge]]
    return planes


PIECES: list[tuple[str, int, int | None]] = []
for tier in (0, 1, 2):
    for w in range(4):
        PIECES.append((f"tower_{TIER_TAG[tier]}_{w}", tier, w))
PIECES.append(("tower_top", 3, None))
assert len(PIECES) == EXPECTED_PIECES


def gltf_xyz(b: Vector) -> tuple[float, float, float]:
    return (b.x, b.z, -b.y)


def inside(p: Vector, planes) -> bool:
    return all(n.dot(p - c) >= -PLANE_EPS for n, c in planes)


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


def wall_block(wedge: int, tier: int, side_mat: int, cap_mat: int):
    """One closed annular wedge (FACETS facets) for a tier, checked watertight.

    Returns (coords, faces, thickness_m): faces are (vertex index list, material index) with
    outward winding. Outer and inner walls use side_mat; cut ends, top and underside use cap_mat.
    """
    z0 = BASE_Z if tier == 0 else TIER_CUT[tier - 1]
    z1 = TIER_CUT[tier]
    ro = OUTER_R[tier]
    ri = ro - WALL_THICK
    centre = math.radians(-90 + 90 * wedge)  # front -90, right 0, back 90, left 180
    angles = [centre - math.pi / 4 + k * (math.pi / 2) / FACETS for k in range(FACETS + 1)]

    def ring(r: float, z: float):
        return [(AXIS.x + r * math.cos(a), AXIS.y + r * math.sin(a), z) for a in angles]

    n = FACETS + 1
    ob, ot, ib, it = 0, n, 2 * n, 3 * n  # outer bottom, outer top, inner bottom, inner top
    coords = ring(ro, z0) + ring(ro, z1) + ring(ri, z0) + ring(ri, z1)
    quads = []
    for k in range(FACETS):
        quads.append(([ob + k, ob + k + 1, ot + k + 1, ot + k], side_mat))
        quads.append(([ib + k, it + k, it + k + 1, ib + k + 1], side_mat))
        quads.append(([ot + k, ot + k + 1, it + k + 1, it + k], cap_mat))
        quads.append(([ob + k, ib + k, ib + k + 1, ob + k + 1], cap_mat))
    for k in (0, FACETS):  # the cut ends lie on the two wedge planes
        quads.append(([ob + k, ot + k, it + k, ib + k], cap_mat))
    assert len(quads) == WALL_FACES

    bm = bmesh.new()
    vs = [bm.verts.new(p) for p in coords]
    for idx, _ in quads:
        bm.faces.new([vs[i] for i in idx])
    open_edges = sum(1 for e in bm.edges if len(e.link_faces) != 2)
    assert open_edges == 0, f"wall block w{wedge} t{tier}: {open_edges} open edges"
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    oriented = [([v.index for v in f.verts], m) for f, (_, m) in zip(bm.faces, quads)]
    bm.free()
    thickness = (
        math.dist(coords[ob + FACETS // 2][:2], AXIS[:2]) - math.dist(coords[ib + FACETS // 2][:2], AXIS[:2])
    ) * TOWER_SCALE
    assert abs(thickness - WALL_THICK_M) < 1e-9, f"thickness {thickness}"
    return coords, oriented, thickness


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    src, mats = load_source()
    cap_index = [i for i, m in enumerate(mats) if m and m.name == CAP_MATERIAL]
    assert len(cap_index) == 1, f"material {CAP_MATERIAL} missing"
    cap_index = cap_index[0]

    label = vertex_islands(src)
    co = {v.index: v.co.copy() for v in src.verts}
    faces = [
        (label[f.verts[0].index], [v.index for v in f.verts], f.material_index)
        for f in src.faces
    ]
    island_ids = sorted(set(i for i, _, _ in faces))
    count: dict[int, int] = {}
    lo: dict[int, Vector] = {}
    hi: dict[int, Vector] = {}
    for island, vids, _ in faces:
        count[island] = count.get(island, 0) + 1
        for i in vids:
            p = co[i]
            lo[island] = Vector(p) if island not in lo else Vector(min(a, b) for a, b in zip(lo[island], p))
            hi[island] = Vector(p) if island not in hi else Vector(max(a, b) for a, b in zip(hi[island], p))
    centre = {k: (lo[k] + hi[k]) / 2 for k in island_ids}

    # Door panel: stretch its height (native z, about its bottom) by DOOR_HEIGHT_FACTOR. Its x and y
    # are untouched, so it stays in the same tier-0 wedge and stays on the front wall.
    door = min(island_ids, key=lambda k: (centre[k] - DOOR_CENTRE).length)
    assert count[door] == DOOR_FACES, f"door island has {count[door]} faces, expected {DOOR_FACES}"
    door_verts = {i for f in faces if f[0] == door for i in f[1]}
    z_bottom = lo[door].z
    for i in door_verts:
        co[i].z = z_bottom + (co[i].z - z_bottom) * DOOR_HEIGHT_FACTOR
    lo[door].z = z_bottom
    hi[door].z = z_bottom + (hi[door].z - z_bottom) * DOOR_HEIGHT_FACTOR
    centre[door] = (lo[door] + hi[door]) / 2

    # The shaft shell is the biggest island. Its faces inside SHAFT_MAX_R below the parapet cut are
    # replaced by the generated wall blocks; its base plinth and merlons stay as source.
    shell = max(island_ids, key=lambda k: count[k])
    shaft = {
        idx
        for idx, (island, vids, _) in enumerate(faces)
        if island == shell
        and all(
            math.hypot(co[i].x, co[i].y - AXIS.y) <= SHAFT_MAX_R and co[i].z <= TIER_CUT[2] + PLANE_EPS
            for i in vids
        )
    }
    shaft_mat = Counter(faces[idx][2] for idx in shaft).most_common(1)[0][0]

    stones = {
        k
        for k in island_ids
        if (hi[k].z - lo[k].z) < STEP_MAX_THICK and -centre[k].y > STEP_MIN_FRONT
    }
    print(
        f"islands {len(island_ids)}, faces {len(faces)}, open edges in source "
        f"{sum(1 for e in src.edges if len(e.link_faces) == 1)}"
    )
    print(f"shaft faces replaced by walls: {len(shaft)} (material {mats[shaft_mat].name})")
    print(f"door island {door}: native z stretched x{DOOR_HEIGHT_FACTOR}, height {(hi[door].z - lo[door].z) * TOWER_SCALE:.3f} m")
    print(f"stepping stones dropped: islands {sorted(stones)} ({sum(count[k] for k in stones)} faces)")
    kept_all = [f for idx, f in enumerate(faces) if f[0] not in stones]
    kept = [f for idx, f in enumerate(faces) if f[0] not in stones and idx not in shaft]

    # Source bounds (shaft included), glTF space: the reference for the assembled check.
    pts = np.array([gltf_xyz(co[i]) for _, vids, _ in kept_all for i in vids])
    src_min, src_max = pts.min(0), pts.max(0)

    # Loose parts go whole to the section holding their centre; a small island that straddles
    # a cut is cut like the big ones (its verts are not all inside the owner's planes).
    assigned: dict[int, str] = {}
    for k in island_ids:
        if k in stones or k == shell or count[k] >= SMALL_FACES:
            continue
        owner = next(
            (name for name, tier, w in PIECES if inside(centre[k], piece_planes(tier, w))),
            None,
        )
        assert owner, f"loose island {k} has no section"
        tier, w = next((t, ww) for n, t, ww in PIECES if n == owner)
        verts = [co[i] for f in kept if f[0] == k for i in f[1]]
        if all(inside(p, piece_planes(tier, w)) for p in verts):
            assigned[k] = owner
            print(f"loose island {k} ({count[k]} faces) -> {owner}")
        else:
            print(f"small island {k} ({count[k]} faces) straddles a cut: cut like the big ones")

    pieces = []
    report = []
    for name, tier, w in PIECES:
        planes = piece_planes(tier, w)
        bm = bmesh.new()
        vmap: dict[int, bmesh.types.BMVert] = {}
        for island, vids, mat in kept:
            if island in assigned and assigned[island] != name:
                continue
            fv = []
            for i in vids:
                if i not in vmap:
                    vmap[i] = bm.verts.new(co[i])
                fv.append(vmap[i])
            bm.faces.new(fv).material_index = mat
        bm.faces.ensure_lookup_table()
        geom = list(bm.verts) + list(bm.edges) + list(bm.faces)
        for n, c in planes:
            bmesh.ops.bisect_plane(bm, geom=geom, plane_co=c, plane_no=-n, dist=1e-6, clear_outer=True)
            geom = list(bm.verts) + list(bm.edges) + list(bm.faces)
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
        bmesh.ops.delete(bm, geom=[e for e in bm.edges if not e.link_faces], context="EDGES")
        # Bisect leaves near-duplicate verts along the cut; weld them.
        bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-4)
        bmesh.ops.dissolve_degenerate(bm, dist=1e-5, edges=bm.edges[:])

        thickness = None
        if w is not None:
            coords, block_faces, thickness = wall_block(w, tier, shaft_mat, cap_index)
            bvs = [bm.verts.new(p) for p in coords]
            for idx, mat in block_faces:
                bm.faces.new([bvs[i] for i in idx]).material_index = mat
        bm.faces.ensure_lookup_table()
        bm.normal_update()
        assert len(bm.faces) > 0, f"{name}: empty"
        tris = sum(len(f.verts) - 2 for f in bm.faces)
        assert tris >= TRIS_MIN
        report.append((name, tris, thickness))
        bmesh.ops.scale(bm, vec=(TOWER_SCALE,) * 3, verts=bm.verts[:])  # after all cuts: positions in lab metres
        pieces.append((name, bm))

    # Export: one object per section, identity transform, scaled by TOWER_SCALE.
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
    check(src_min * TOWER_SCALE, src_max * TOWER_SCALE, report)
    if CONTACT:
        render_contact(objects)


def write_support() -> None:
    b = [f"tower_b_{i}" for i in range(4)]
    m1 = [f"tower_m1_{i}" for i in range(4)]
    m2 = [f"tower_m2_{i}" for i in range(4)]

    def piece(pid: str, grounded: bool, rests: list[str] | None = None, min_supports: int | None = None):
        entry = {"id": pid, "grounded": grounded, "asset": ASSET, "node": pid, "position": [0.0, 0.0, 0.0]}
        if rests is not None:
            entry["restsOn"] = rests
        if min_supports is not None:
            entry["minSupports"] = min_supports
        return entry

    entries = [piece(pid, True) for pid in b]
    for tier_ids, below in ((m1, b), (m2, m1)):
        for i, pid in enumerate(tier_ids):
            entries.append(piece(pid, False, [below[i], below[(i - 1) % 4], below[(i + 1) % 4]], 2))
    entries.append(piece("tower_top", False, m2, 3))
    doc = {"id": "watchtower_pilot", "pieces": entries}
    SUPPORT.write_text(json.dumps(doc, indent=2) + "\n")


def check(src_min, src_max, report) -> None:
    doc = json.loads((OUT / f"{SECTIONS}.gltf").read_text())
    nodes = [n for n in doc["nodes"] if "mesh" in n]
    names = sorted(n["name"] for n in nodes)
    expected = sorted(p for p, _, _ in PIECES)
    assert names == expected, f"nodes {names}"
    assert len(nodes) == EXPECTED_PIECES

    lo = np.array([np.inf] * 3)
    hi = np.array([-np.inf] * 3)
    total_tris = 0
    for n in nodes:
        for prim in doc["meshes"][n["mesh"]]["primitives"]:
            acc = doc["accessors"][prim["attributes"]["POSITION"]]
            lo = np.minimum(lo, acc["min"])
            hi = np.maximum(hi, acc["max"])
            total_tris += doc["accessors"][prim["indices"]]["count"] // 3
    size = src_max - src_min
    drift = float(max((np.abs(lo - src_min) / size).max(), (np.abs(hi - src_max) / size).max()))
    assert drift < BOUNDS_TOL, f"bounds drift {drift:.4f}"
    height = float(hi[1] - lo[1])

    walls = [r for r in report if r[2] is not None]
    assert len(walls) == 12
    for name, tris, thickness in report:
        t = f"wall {thickness:.3f} m" if thickness is not None else "parapet/top"
        print(f"  {name}: tris {tris}, {t}")
    print(
        "CHECKS ok",
        json.dumps(
            {
                "nodes": len(nodes),
                "wall_blocks": len(walls),
                "wall_open_edges": 0,
                "wall_thickness_m": round(walls[0][2], 4),
                "bounds_drift": round(drift, 5),
                "height_m": round(height, 4),
                "tris_total": total_tris,
                "src_min": [round(float(v), 4) for v in src_min],
                "src_max": [round(float(v), 4) for v in src_max],
            }
        ),
    )


def render_contact(objects) -> None:
    scene = bpy.context.scene
    # Exploded copies beside the intact tower: pushed out from the axis, and tiers lifted.
    exploded = []
    for ob in objects:
        c = ob.bound_box
        cx = sum(v[0] for v in c) / 8
        cy = sum(v[1] for v in c) / 8
        dx, dy = cx - AXIS.x, cy - AXIS.y
        dz = {"tower_top": 1.1, "tower_m2": 0.45, "tower_m1": 0.2}.get(ob.name.rsplit("_", 1)[0], 0.0)
        if ob.name == "tower_top":
            dz = 1.1
        copy = ob.copy()
        copy.location = Vector((4.5 + dx * 0.9, dy * 0.9, dz))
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
        ((2.4, -17.0, 3.2), (2.2, 0.0, 3.4), None),  # front: intact left, exploded right
        ((9.0, -13.0, 9.0), (2.2, 0.0, 3.4), 40),  # three-quarter perspective
    )
    rows = []
    for i, (eye, target, lens) in enumerate(shots):
        cam.location = eye
        cam.rotation_euler = (Vector(target) - Vector(eye)).to_track_quat("-Z", "Y").to_euler()
        cam.data.type = "PERSP" if lens else "ORTHO"
        cam.data.lens = lens or 50
        cam.data.ortho_scale = 24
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
