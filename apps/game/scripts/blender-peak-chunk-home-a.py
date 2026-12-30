"""
Peak destruction home_A (blue Hexagon house): offline cut of the lab home into seven breakable
sections (four walls, back tower, door, roof).

The source (KayKit Medieval Hexagon, building_home_A_blue.gltf) is a welded shell whose walls have
authored door and window openings left as loops, so it cannot be closed by a cap pass (see
docs/destruction/pilot.md, batch C). The source wall shell (island 0) is therefore dropped and
replaced by hand-modelled wall panels: each wall is a grid of closed boxes, and the door and window
openings are simply gaps between boxes. Each box is its own closed island and asserted watertight.
The other source islands (door, window shutters, roof, back tower) keep their authored geometry.

Lab scale: the house is baked to LAB_HOME_HEIGHT_M = 4.5 m (CONFIG.world.houseHeight), no yaw. Node
transforms are identity; the lab placement decides rotation.

Usage:
  PEAK_HOME_SRC=refs/assets/.../gltf/buildings/blue/building_home_A_blue.gltf \\
  PEAK_HOME_OUT_DIR=apps/game/public/models/destruction/home_a \\
  PEAK_HOME_SUPPORT=apps/game/public/data/destruction/home_A.support.json \\
  apps/game/scripts/blender-cli.sh -b --python-exit-code 1 -P apps/game/scripts/blender-peak-chunk-home-a.py

Env:
  PEAK_HOME_SRC     - required, the blue home_A glTF (one mesh, one textured material)
  PEAK_HOME_OUT_DIR - required, folder for Home_A_Sections.gltf + .bin (+ the texture)
  PEAK_HOME_SUPPORT - required, support graph JSON to write
"""
from __future__ import annotations

import json
import os
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector

SRC = Path(os.environ["PEAK_HOME_SRC"]).resolve()
OUT = Path(os.environ["PEAK_HOME_OUT_DIR"]).resolve()
SUPPORT = Path(os.environ["PEAK_HOME_SUPPORT"]).resolve()

SECTIONS = "Home_A_Sections"
ASSET = f"/models/destruction/home_a/{SECTIONS}.gltf"
LAB_HOME_HEIGHT_M = 4.5  # CONFIG.world.houseHeight in packages/game-config/src/config.ts
NATIVE_HEIGHT_M = 0.93  # z span of the source shell (Blender z is up)
SCALE = LAB_HOME_HEIGHT_M / NATIVE_HEIGHT_M
TRANSFORM = Matrix.Scale(SCALE, 4)
EXPECTED_ISLANDS = 20
EXPECTED_PIECES = 7
WALL_T = 0.03  # native metres: thickness of each generated wall panel
BODY = 0  # the source wall shell: replaced by the generated panels, never exported

# Source islands by owner (vertex connectivity of the welded source, grouped by bounds).
OWNERS: dict[str, list[int]] = {
    # Door leaf, its trim and handle in the front opening.
    "home_door": [5, 6, 7, 8, 9],
    # Eaves (1, 2), gable boards (3, 4), gable window (14) and the pitched roof (15).
    "home_roof": [1, 2, 3, 4, 14, 15],
    # Back tower and its finials (16-19).
    "home_back_tower": [16, 17, 18, 19],
    # Window shutters sit in the left and right wall openings.
    "home_wall_left": [12, 13],
    "home_wall_right": [10, 11],
    # Front and back walls carry no source islands: generated only.
    "home_wall_front": [],
    "home_wall_back": [],
}
WALLS = ("home_wall_front", "home_wall_back", "home_wall_left", "home_wall_right")
GROUNDED = ["home_wall_front", "home_wall_back", "home_wall_left", "home_wall_right", "home_back_tower"]


def load_source():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(SRC))
    obj = next(o for o in bpy.context.scene.objects if o.type == "MESH")
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.transform(obj.matrix_world)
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


def island_bounds(faces, co, ids: list[int]) -> tuple[Vector, Vector]:
    pts = [co[i] for island, vids, _ in faces if island in ids for i in vids]
    lo = Vector(min(p[a] for p in pts) for a in range(3))
    hi = Vector(max(p[a] for p in pts) for a in range(3))
    return lo, hi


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


# --- generated walls ----------------------------------------------------------

# Wall plane -> (fixed axis index, fixed range side, in-plane axes (u, v)).
PLANES = {
    "home_wall_front": ("y", "lo", (0, 2)),
    "home_wall_back": ("y", "hi", (0, 2)),
    "home_wall_left": ("x", "lo", (1, 2)),
    "home_wall_right": ("x", "hi", (1, 2)),
}
AXIS = {"x": 0, "y": 1, "z": 2}


def panel_box(lo: Vector, hi: Vector, plane: str, side: str, body_lo: Vector, body_hi: Vector, u0: float, u1: float, v0: float, v1: float):
    """Return (corner_lo, corner_hi) for one cell in 3D: thin along the plane's fixed axis."""
    fixed = AXIS[PLANES[plane][0]]
    a, b = PLANES[plane][2]
    c_lo = Vector(body_lo)
    c_hi = Vector(body_hi)
    c_lo[a], c_hi[a] = u0, u1
    c_lo[b], c_hi[b] = v0, v1
    if side == "lo":
        c_hi[fixed] = body_lo[fixed] + WALL_T
    else:
        c_lo[fixed] = body_hi[fixed] - WALL_T
    return c_lo, c_hi


def wall_cells(plane: str, body_lo: Vector, body_hi: Vector, openings: list[tuple[float, float, float, float]]):
    """Grid of closed boxes covering a wall rectangle, minus the opening rectangles (u0, u1, v0, v1)."""
    a, b = PLANES[plane][2]
    us = sorted({body_lo[a], body_hi[a], *[o[0] for o in openings], *[o[1] for o in openings]})
    vs = sorted({body_lo[b], body_hi[b], *[o[2] for o in openings], *[o[3] for o in openings]})
    cells = []
    for u0, u1 in zip(us, us[1:]):
        for v0, v1 in zip(vs, vs[1:]):
            cu, cv = (u0 + u1) / 2, (v0 + v1) / 2
            if any(o[0] <= cu <= o[1] and o[2] <= cv <= o[3] for o in openings):
                continue
            cells.append((u0, u1, v0, v1))
    return cells


def uv_for(p: Vector, normal_axis: int, uv_box, body_lo: Vector, body_hi: Vector):
    """Planar UV from the source wall's atlas region: the body box maps onto its own UV bounds."""
    (u0, u1, v0, v1) = uv_box
    axes = {0: (1, 2), 1: (0, 2), 2: (0, 1)}[normal_axis]
    a, b = axes
    su = (p[a] - body_lo[a]) / (body_hi[a] - body_lo[a]) if body_hi[a] != body_lo[a] else 0.0
    sv = (p[b] - body_lo[b]) / (body_hi[b] - body_lo[b]) if body_hi[b] != body_lo[b] else 0.0
    return (u0 + su * (u1 - u0), v0 + sv * (v1 - v0))


def add_box(bm, lo: Vector, hi: Vector, body_lo, body_hi, uv_box, mat: int) -> None:
    """One closed box (six quads), asserted watertight. Own verts, so each box is its own island."""
    corners = [Vector((x, y, z)) for x in (lo.x, hi.x) for y in (lo.y, hi.y) for z in (lo.z, hi.z)]
    vs = [bm.verts.new(c) for c in corners]

    def v(ix, iy, iz):
        return vs[4 * ix + 2 * iy + iz]

    quads = [
        [v(0, 0, 0), v(0, 1, 0), v(0, 1, 1), v(0, 0, 1)],
        [v(1, 0, 0), v(1, 0, 1), v(1, 1, 1), v(1, 1, 0)],
        [v(0, 0, 0), v(0, 0, 1), v(1, 0, 1), v(1, 0, 0)],
        [v(0, 1, 0), v(1, 1, 0), v(1, 1, 1), v(0, 1, 1)],
        [v(0, 0, 0), v(1, 0, 0), v(1, 1, 0), v(0, 1, 0)],
        [v(0, 0, 1), v(0, 1, 1), v(1, 1, 1), v(1, 0, 1)],
    ]
    faces = [bm.faces.new(q) for q in quads]
    bmesh.ops.recalc_face_normals(bm, faces=faces)
    uv_layer = bm.loops.layers.uv.verify()
    for f in faces:
        f.material_index = mat
        normal_axis = max(range(3), key=lambda k: abs(f.normal[k]))
        for loop in f.loops:
            loop[uv_layer].uv = uv_for(loop.vert.co, normal_axis, uv_box, body_lo, body_hi)
    box_edges = [e for e in bm.edges if e.verts[0] in vs or e.verts[1] in vs]
    assert len(box_edges) == 12 and all(len(e.link_faces) == 2 for e in box_edges), "generated box is open"


# --- pieces --------------------------------------------------------------------


def build_piece(name: str, faces, co, body_lo, body_hi, uv_box, openings_by_wall, mat: int) -> bmesh.types.BMesh:
    bm = bmesh.new()
    add_islands(bm, OWNERS[name], faces, co)
    if name in PLANES:
        for u0, u1, v0, v1 in wall_cells(name, body_lo, body_hi, openings_by_wall[name]):
            side = PLANES[name][1]
            lo, hi = panel_box(None, None, name, side, body_lo, body_hi, u0, u1, v0, v1)
            add_box(bm, lo, hi, body_lo, body_hi, uv_box, mat)
    bm.faces.ensure_lookup_table()
    bmesh.ops.transform(bm, matrix=TRANSFORM, verts=bm.verts[:])
    return bm


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    src, mats = load_source()
    label = vertex_islands(src)
    co = {v.index: v.co.copy() for v in src.verts}
    uv_layer = src.loops.layers.uv.active
    assert uv_layer is not None, "source has no UV layer"
    faces = []
    for f in src.faces:
        faces.append((label[f.verts[0].index], [v.index for v in f.verts], f.material_index))
    island_ids = sorted(set(i for i, _, _ in faces))
    assert len(island_ids) == EXPECTED_ISLANDS, f"islands {len(island_ids)}"

    body_lo, body_hi = island_bounds(faces, co, [BODY])

    owned = [i for ids in OWNERS.values() for i in ids]
    assert len(owned) == len(set(owned)), "island owned twice"
    assert sorted(owned + [BODY]) == island_ids, f"unowned {sorted(set(island_ids) - set(owned) - {BODY})}"

    # Openings: the door and the two window shutter pairs. Each is a rectangle in its wall's (u, v).
    door_lo, door_hi = island_bounds(faces, co, OWNERS["home_door"])
    door = (door_lo.x, door_hi.x, door_lo.z, door_hi.z)
    win_l = [island_bounds(faces, co, [i]) for i in (12, 13)]
    win_r = [island_bounds(faces, co, [i]) for i in (10, 11)]
    openings = {
        "home_wall_front": [door],
        "home_wall_back": [],
        "home_wall_left": [(lo.y, hi.y, lo.z, hi.z) for lo, hi in win_l],
        "home_wall_right": [(lo.y, hi.y, lo.z, hi.z) for lo, hi in win_r],
    }
    # Atlas region of the source wall shell: generated walls sample it, so they keep the house colours.
    uv_vals = []
    for f in src.faces:
        if label[f.verts[0].index] == BODY:
            uv_vals += [loop[uv_layer].uv for loop in f.loops]
    uv_box = (min(u.x for u in uv_vals), max(u.x for u in uv_vals), min(u.y for u in uv_vals), max(u.y for u in uv_vals))

    pieces = []
    for name in OWNERS:
        bm = build_piece(name, faces, co, body_lo, body_hi, uv_box, openings, 0)
        assert len(bm.faces) > 0, f"{name}: empty"
        pieces.append((name, bm))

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
        export_texcoords=True,
        export_normals=True,
    )

    write_support()
    check(body_lo, body_hi)


def write_support() -> None:
    def piece(pid: str, grounded: bool, rests: list[str] | None = None, min_supports: int | None = None):
        entry = {"id": pid, "grounded": grounded, "asset": ASSET, "node": pid, "position": [0.0, 0.0, 0.0]}
        if rests is not None:
            entry["restsOn"] = rests
        if min_supports is not None:
            entry["minSupports"] = min_supports
        return entry

    entries = [piece(pid, True) for pid in GROUNDED]
    # The door hangs in the front opening; it drops with the front wall.
    entries.append(piece("home_door", False, ["home_wall_front"], 1))
    # The roof rests on the four walls; three of them hold it up.
    entries.append(piece("home_roof", False, list(WALLS), 3))
    assert len(entries) == EXPECTED_PIECES
    SUPPORT.write_text(json.dumps({"id": "home_A_pilot", "pieces": entries}, indent=2) + "\n")


def check(body_lo: Vector, body_hi: Vector) -> None:
    doc = json.loads((OUT / f"{SECTIONS}.gltf").read_text())
    nodes = [n for n in doc["nodes"] if "mesh" in n]
    names = sorted(n["name"] for n in nodes)
    assert names == sorted(OWNERS.keys()), f"nodes {names}"
    for n in nodes:
        assert n.get("translation") in (None, [0, 0, 0]) and n.get("rotation") is None and n.get("scale") in (None, [1, 1, 1]), (
            f"{n['name']} is not identity"
        )
    lo = [float("inf")] * 3
    hi = [-float("inf")] * 3
    for n in nodes:
        for prim in doc["meshes"][n["mesh"]]["primitives"]:
            acc = doc["accessors"][prim["attributes"]["POSITION"]]
            for k in range(3):
                lo[k] = min(lo[k], acc["min"][k])
                hi[k] = max(hi[k], acc["max"][k])
    height = hi[1] - lo[1]
    assert abs(height - LAB_HOME_HEIGHT_M) < 1e-3, f"height {height}"
    print(
        "CHECKS ok",
        json.dumps(
            {
                "nodes": len(nodes),
                "height_m": round(height, 4),
                "scale": round(SCALE, 4),
                "half_extents_m": [round((hi[k] - lo[k]) / 2, 3) for k in range(3)],
            }
        ),
    )


if __name__ == "__main__":
    main()
