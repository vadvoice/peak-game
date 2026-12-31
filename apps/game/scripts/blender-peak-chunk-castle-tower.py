"""
Peak destruction citadel (castle keep), built from boxes. Every solid is one piece: a closed box mesh named
after its piece id, at identity transform, with world-space vertices (tower centre at x/y 0, ground z 0).

Layout (metres, Blender z up):
  outer half-size S 4.0 (8 m square), wall T 0.6, inner half-size I 3.4 (6.8 m clear)
  three storeys of 3.6 m: floors F0 0, F1 3.6, F2 7.2, deck F3 10.8; floor slabs 0.2 m thick below each F
  one straight 15-riser flight per storey (rise 0.24, tread 0.28, run 4.2), alternating west and east
  strips; the slab above each flight has a hole over its footprint; the stair arrives on the next floor
  crown: deck parapet ring to 11.4, merlons to 12.2, solid turret NE to 13.0, stepped pointed roof to 14.2

Each piece carries a support rule (restsOn/minSupports) computed from box contact, so undermining a
block drops what sits on it. Textures come from the shipped destruction kits (wall, house folders).

Usage:
  PEAK_CASTLE_OUT_DIR=apps/game/public/models/destruction/castle \\
  PEAK_CASTLE_SUPPORT=apps/game/public/data/destruction/citadel.support.json \\
  apps/game/scripts/blender-cli.sh -b --python-exit-code 1 -P apps/game/scripts/blender-peak-chunk-castle-tower.py

Env:
  PEAK_CASTLE_OUT_DIR - required, folder for Castle_Tower_Sections.gltf + .bin
  PEAK_CASTLE_SUPPORT - required, support graph JSON to write
"""
from __future__ import annotations

import json
import math
import os
import zlib
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix

OUT = Path(os.environ["PEAK_CASTLE_OUT_DIR"]).resolve()
SUPPORT = Path(os.environ["PEAK_CASTLE_SUPPORT"]).resolve()
SECTIONS = "Castle_Tower_Sections"
ASSET = f"/models/destruction/castle/{SECTIONS}.gltf"
DEST = OUT.parent  # public/models/destruction

# Geometry, metres. Keep in step with check_design.
S = 4.0
T = 0.6
I = S - T
SLAB = 0.2
STOREY = 3.6
F = [k * STOREY for k in range(4)]  # floor tops: ground, F1, F2, deck
RISERS = 15
RISER_H = STOREY / RISERS  # 0.24
TREAD = 0.28
RUN = RISERS * TREAD  # 4.2
FLIGHT_W = 1.8
W_X = (-I, -I + FLIGHT_W)  # west flight hugs the west wall
E_X = (I - FLIGHT_W, I)  # east flight hugs the east wall
W_Y0 = -2.6  # west flight foot (climbs +y), 0.8 m from the south wall
E_Y0 = 2.6  # east flight foot (climbs -y), 0.8 m from the north wall
DOOR_W = 1.2
DOOR_H = 2.6
WIN_W = 0.6
WIN_H = 1.0
WIN_SILL = 1.2  # above the floor
PARAPET_TOP = F[3] + 0.6
MERLON_TOP = PARAPET_TOP + 0.8
TURRET_C = (2.7, 2.7)
TURRET_HALF = 0.7
TURRET_TOP = 13.0
ROOF_SLICES = [(0.9, 0.3), (0.7, 0.3), (0.5, 0.3), (0.3, 0.3)]  # (half size, height)
HERO_HEIGHT = 1.6
AUTOSTEP_MAX = 0.85

# material name: (colour texture, normal texture, repeat metres)
MATERIALS = {
    "CastleBrick": ("wall/T_UnevenBrick_BaseColor.png", "wall/T_UnevenBrick_Normal.png", 2.0),
    "CastleWood": ("wall/T_WoodTrim_BaseColor.png", "wall/T_WoodTrim_Normal.png", 1.5),
    "CastleTrim": ("wall/T_RockTrim_BaseColor.png", "wall/T_RockTrim_Normal.png", 1.2),
    "CastleRoof": ("house/T_RoundTiles_BaseColor.png", "house/T_RoundTiles_Normal.png", 0.8),
}

pieces: list[dict] = []  # {id, mn, mx, kind, mat}
ids: set[str] = set()
BONDED = ("wall", "floor", "step")  # kinds that hold each other along a face; a tread is fixed to its wall


def make_materials() -> dict:
    mats = {}
    for name, (colour, normal, _rep) in MATERIALS.items():
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        tree = m.node_tree
        bsdf = tree.nodes.get("Principled BSDF")
        bsdf.inputs["Roughness"].default_value = 0.9
        bsdf.inputs["Metallic"].default_value = 0.0
        col = tree.nodes.new("ShaderNodeTexImage")
        col.image = bpy.data.images.load(str(DEST / colour), check_existing=True)
        tree.links.new(col.outputs["Color"], bsdf.inputs["Base Color"])
        nrm_img = tree.nodes.new("ShaderNodeTexImage")
        nrm_img.image = bpy.data.images.load(str(DEST / normal), check_existing=True)
        nrm_img.image.colorspace_settings.name = "Non-Color"
        nmap = tree.nodes.new("ShaderNodeNormalMap")
        tree.links.new(nrm_img.outputs["Color"], nmap.inputs["Color"])
        tree.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])
        mats[name] = m
    return mats


def add_piece(pid: str, mn, mx, kind: str, mat: str, mats: dict, hull=None) -> None:
    """One closed box at world coordinates, UV-projected per face in metres (offset per piece)."""
    assert pid not in ids, f"duplicate piece {pid}"
    ids.add(pid)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    centre = [(a + b) / 2 for a, b in zip(mn, mx)]
    size = [b - a for a, b in zip(mn, mx)]
    bmesh.ops.transform(bm, matrix=Matrix.Translation(centre) @ Matrix.Diagonal((*size, 1.0)), verts=bm.verts[:])
    bm.normal_update()
    rep = MATERIALS[mat][2]
    seed = zlib.crc32(pid.encode()) % 997 / 997 * rep
    uv = bm.loops.layers.uv.verify()
    for face in bm.faces:
        n = face.normal
        ax = max(range(3), key=lambda i: abs(n[i]))
        a, b = [i for i in range(3) if i != ax]
        for loop in face.loops:
            p = loop.vert.co
            loop[uv].uv = ((p[a] + seed) / rep, (p[b] + seed) / rep)
    me = bpy.data.meshes.new(pid)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mats[mat])
    ob = bpy.data.objects.new(pid, me)
    bpy.context.scene.collection.objects.link(ob)
    pieces.append({"id": pid, "mn": tuple(mn), "mx": tuple(mx), "kind": kind, "mat": mat, "hull": hull})


def split(mn, mx, axis: int, max_len: float):
    """Split a box along one horizontal axis into equal parts no longer than max_len."""
    n = max(1, math.ceil((mx[axis] - mn[axis]) / max_len - 1e-9))
    step = (mx[axis] - mn[axis]) / n
    out = []
    for i in range(n):
        a = list(mn)
        b = list(mx)
        a[axis] = mn[axis] + step * i
        b[axis] = mn[axis] + step * (i + 1)
        out.append((tuple(a), tuple(b)))
    return out


def wall_run(side: str, u0: float, u1: float, z0: float, z1: float):
    """Corners for one wall span. u runs along the wall: x for S/N (full width), y for W/E (inside the N/S walls)."""
    if side == "S":
        return (u0, -S, z0), (u1, -I, z1)
    if side == "N":
        return (u0, I, z0), (u1, S, z1)
    if side == "W":
        return (-S, u0, z0), (-I, u1, z1)
    return (I, u0, z0), (S, u1, z1)


def wall_segments(side: str, z0: float, z1: float, openings):
    """Wall boxes with openings (u_centre, width, sill, top) cut out."""
    lo_u, hi_u = (-S, S) if side in "SN" else (-I, I)
    out = []
    u = lo_u
    for uc, w, sill, top in sorted(openings, key=lambda o: o[0] - o[1] / 2):
        a, b = uc - w / 2, uc + w / 2
        if a > u + 1e-9:
            out.append(wall_run(side, u, a, z0, z1))
        if sill > z0 + 1e-9:
            out.append(wall_run(side, a, b, z0, sill))
        if top < z1 - 1e-9:
            out.append(wall_run(side, a, b, top, z1))
        u = b
    if u < hi_u - 1e-9:
        out.append(wall_run(side, u, hi_u, z0, z1))
    return out


def add_walls(prefix: str, z0: float, z1: float, openings_by_side: dict, mats: dict, kind="wall", mat="CastleBrick"):
    for side in ("S", "N", "W", "E"):
        for i, (mn, mx) in enumerate(wall_segments(side, z0, z1, openings_by_side.get(side, []))):
            axis = 0 if side in "SN" else 1
            for j, (a, b) in enumerate(split(mn, mx, axis, 2.0)):
                add_piece(f"{prefix}_{side}{i}_{j}", a, b, kind, mat, mats)


def subtract(intervals, a, b):
    out = []
    for lo, hi in intervals:
        if b <= lo or a >= hi:
            out.append((lo, hi))
            continue
        if a > lo:
            out.append((lo, a))
        if b < hi:
            out.append((b, hi))
    return out


def add_floor(prefix: str, z0: float, z1: float, holes, mats: dict):
    """Floor slab over the full footprint, cut by stair holes (x0, x1, y0, y1). Cells split on hole edges."""
    cuts = sorted({round(v, 4) for v in (-S, -I, W_X[0], W_X[1], E_X[0], E_X[1], I, S)})
    n = 0
    for xa, xb in zip(cuts, cuts[1:]):
        gaps = [(-S, S)]
        for hx0, hx1, hy0, hy1 in holes:
            if hx0 <= xa + 1e-9 and hx1 >= xb - 1e-9:
                gaps = [g for lo, hi in gaps for g in subtract([(lo, hi)], hy0, hy1)]
        for ya, yb in gaps:
            for a, b in split((xa, ya, z0), (xb, yb, z1), 1, 2.5):
                add_piece(f"{prefix}_{n}", a, b, "floor", "CastleWood", mats)
                n += 1


def flight(k: int, west: bool, mats: dict):
    """Straight flight for storey k: 15 treads, each its own column from the floor up to its riser top."""
    base = F[k]
    x0, x1 = W_X if west else E_X
    for j in range(RISERS):
        if west:
            y0 = W_Y0 + j * TREAD
            y1 = y0 + TREAD
        else:
            y1 = E_Y0 - j * TREAD
            y0 = y1 - TREAD
        bottom = base + j * RISER_H
        top = base + (j + 1) * RISER_H
        # Physics ramp (not the visible step): top runs from last tread's height at the near edge to this
        # tread's height at the far edge, one riser thick. Neighbouring ramps join into one walkable slope.
        near, far = (y0, y1) if west else (y1, y0)
        hull = []
        for x in (x0, x1):
            for yy, top_h in ((near, base + j * RISER_H), (far, base + (j + 1) * RISER_H)):
                hull.append((x, yy, top_h))
                hull.append((x, yy, top_h - RISER_H))
        add_piece(f"stair{k}_{j:02d}", (x0, y0, bottom), (x1, y1, top), "step", "CastleWood", mats, hull=hull)


def hole_for(k: int):
    """Opening in the slab above storey k's flight: flight footprint only, so the slab stays solid beyond the top tread."""
    if k % 2 == 0:
        return (W_X[0], W_X[1], W_Y0, W_Y0 + RUN)
    return (E_X[0], E_X[1], E_Y0 - RUN, E_Y0)


def build(mats: dict) -> None:
    # Storey walls: ground storey has the south door; windows on every side.
    for k in range(3):
        z0 = F[k]
        z1 = F[k + 1] - SLAB if k < 2 else F[3] - SLAB
        win = (0.0, WIN_W, z0 + WIN_SILL, z0 + WIN_SILL + WIN_H)
        # No window on the wall a flight is fixed to: its treads would cover it.
        flight_side = "W" if k % 2 == 0 else "E"
        opens = {side: [win] for side in ("S", "N", "W", "E") if side != flight_side}
        if k == 0:
            opens["S"] = [(0.0, DOOR_W, 0.0, DOOR_H)]
        add_walls(f"s{k}wall", z0, z1, opens, mats)
        flight(k, west=(k % 2 == 0), mats=mats)

    # Floors: slabs at each F above ground, with the stair hole of the flight below.
    for k in (1, 2):
        add_floor(f"f{k}", F[k] - SLAB, F[k], [hole_for(k - 1)], mats)
    # Deck: full footprint under the parapet, with the top flight's hole.
    add_floor("deck", F[3] - SLAB, F[3], [hole_for(2)], mats)

    # Crown: parapet ring, merlons, turret, pointed roof.
    add_walls("parapet", F[3], PARAPET_TOP, {}, mats, kind="wall", mat="CastleTrim")
    for uc in (-3.0, -1.0, 1.0, 3.0):
        add_piece(f"merlon_S{uc:+.0f}", (uc - 0.5, -S, PARAPET_TOP), (uc + 0.5, -I, MERLON_TOP), "wall", "CastleTrim", mats)
        add_piece(f"merlon_N{uc:+.0f}", (uc - 0.5, I, PARAPET_TOP), (uc + 0.5, S, MERLON_TOP), "wall", "CastleTrim", mats)
        add_piece(f"merlon_W{uc:+.0f}", (-S, uc - 0.5, PARAPET_TOP), (-I, uc + 0.5, MERLON_TOP), "wall", "CastleTrim", mats)
        add_piece(f"merlon_E{uc:+.0f}", (I, uc - 0.5, PARAPET_TOP), (S, uc + 0.5, MERLON_TOP), "wall", "CastleTrim", mats)
    tx, ty = TURRET_C
    h = TURRET_HALF
    mid = F[3] + (TURRET_TOP - F[3]) / 2
    add_piece("turret_0", (tx - h, ty - h, F[3]), (tx + h, ty + h, mid), "wall", "CastleTrim", mats)
    add_piece("turret_1", (tx - h, ty - h, mid), (tx + h, ty + h, TURRET_TOP), "wall", "CastleTrim", mats)
    z = TURRET_TOP
    for i, (half, height) in enumerate(ROOF_SLICES):
        add_piece(f"roof_{i}", (tx - half, ty - half, z), (tx + half, ty + half, z + height), "roof", "CastleRoof", mats)
        z += height


def check_design() -> dict:
    """Walkability, headroom and support rules, from the same constants the geometry is built from."""
    riser = RISER_H
    assert riser <= AUTOSTEP_MAX * 0.5, f"riser {riser:.3f} is too steep for autostep"
    assert TREAD >= 0.28 - 1e-9, f"tread {TREAD} shorter than a foot"
    assert FLIGHT_W >= 1.6, f"flight {FLIGHT_W} too narrow to walk"
    clear = STOREY - SLAB
    assert clear >= HERO_HEIGHT + 1.6, f"storey clear height {clear:.2f}"
    assert DOOR_W >= 0.9 and DOOR_H >= HERO_HEIGHT + 0.3, "door too small"
    assert WIN_SILL >= 0.8 and WIN_SILL + WIN_H <= clear - 0.2, "window does not fit the storey"
    assert abs(W_X[1] - W_X[0] - FLIGHT_W) < 1e-6 and abs(E_X[1] - E_X[0] - FLIGHT_W) < 1e-6
    assert abs(W_X[0] + I) < 1e-9 and abs(E_X[1] - I) < 1e-9, "flights must sit flush against the walls"
    assert E_X[0] - W_X[1] >= 2.0 - 1e-9, "open walk between the flights is too narrow"
    assert W_Y0 - (-I) >= 0.8 - 1e-9, "west flight foot too close to the south wall"
    assert I - E_Y0 >= 0.8 - 1e-9, "east flight foot too close to the north wall"
    assert W_Y0 + RUN <= I and E_Y0 - RUN >= -I, "flight run leaves the room"
    # Hole covers the flight footprint; the slab past the top tread (north for west flights, south for east) is solid.
    hw = hole_for(0)
    assert I - hw[3] >= 0.8 - 1e-9, "west exit has no slab room beyond the top tread"
    he = hole_for(1)
    assert he[2] - (-I) >= 0.8 - 1e-9, "east exit has no slab room beyond the top tread"
    assert MERLON_TOP - PARAPET_TOP >= 0.6, "merlons too short"
    assert TURRET_C[0] + TURRET_HALF <= I + 1e-9 and TURRET_C[1] + TURRET_HALF <= I + 1e-9, "turret overlaps the parapet"
    return {
        "riser_m": round(riser, 4),
        "tread_m": TREAD,
        "storey_clear_m": round(clear, 3),
        "deck_m": F[3],
        "turret_top_m": TURRET_TOP + sum(h for _, h in ROOF_SLICES),
    }


def contact(p: dict, q: dict) -> bool:
    """True when piece p holds up piece q: p top meets q bottom with overlap, or floors touch edge to edge."""
    (pmn, pmx), (qmn, qmx) = (p["mn"], p["mx"]), (q["mn"], q["mx"])
    ox = min(pmx[0], qmx[0]) - max(pmn[0], qmn[0])
    oy = min(pmx[1], qmx[1]) - max(pmn[1], qmn[1])
    if abs(pmx[2] - qmn[2]) < 1e-3 and ox > 0.05 and oy > 0.05:
        return True
    # Masonry bond: wall and floor blocks hold each other along a shared face (lintels over openings, floor panels).
    if p["kind"] in BONDED and q["kind"] in BONDED:
        oz = min(pmx[2], qmx[2]) - max(pmn[2], qmn[2])
        touch_x = abs(pmx[0] - qmn[0]) < 1e-3 or abs(qmx[0] - pmn[0]) < 1e-3
        touch_y = abs(pmx[1] - qmn[1]) < 1e-3 or abs(qmx[1] - pmn[1]) < 1e-3
        return oz > 0.01 and ((touch_x and oy > 0.05) or (touch_y and ox > 0.05))
    return False


def gltf_point(x: float, y: float, z: float) -> tuple[float, float, float]:
    """Blender (z up) to the exported glTF frame (y up): the exporter maps (x, y, z) to (x, z, -y)."""
    return (x, z, -y)


def build_support() -> dict:
    """Support graph (glTF space, y up): a piece stands when grounded or a supporter stands (least fixed point from the ground)."""
    # The runtime rejects cycles, so a piece rests only on supporters that come earlier in the order
    # (lower bottom, then list order). Vertical contact always satisfies this; bond ties break one way.
    order = {q["id"]: (q["mn"][2], i) for i, q in enumerate(pieces)}
    rests = {
        q["id"]: [p["id"] for p in pieces if p is not q and order[p["id"]] < order[q["id"]] and contact(p, q)]
        for q in pieces
    }
    grounded = {q["id"] for q in pieces if abs(q["mn"][2]) < 1e-3}
    standing = set(grounded)
    changed = True
    while changed:
        changed = False
        for pid, sup in rests.items():
            if pid not in standing and any(s in standing for s in sup):
                standing.add(pid)
                changed = True
    unsupported = [pid for pid in rests if pid not in standing]
    assert not unsupported, f"pieces with no support path to the ground: {unsupported[:8]}"
    entries = []
    for q in pieces:
        e = {
            "id": q["id"],
            "grounded": q["id"] in grounded,
            "asset": ASSET,
            "node": q["id"],
            "position": [0.0, 0.0, 0.0],
            **({"hull": [round(v, 4) for pt in q["hull"] for v in gltf_point(*pt)]} if q["hull"] else {}),
            "collider": {"min": [round(v, 4) for v in gltf_point(q["mn"][0], q["mx"][1], q["mn"][2])], "max": [round(v, 4) for v in gltf_point(q["mx"][0], q["mn"][1], q["mx"][2])]},
        }
        if not e["grounded"]:
            e["restsOn"] = sorted(rests[q["id"]])
            e["minSupports"] = 1
        entries.append(e)
    SUPPORT.parent.mkdir(parents=True, exist_ok=True)
    SUPPORT.write_text(json.dumps({"id": "citadel", "pieces": entries}, indent=2) + "\n")
    return {"pieces": len(pieces), "grounded": len(grounded)}


def export_and_check(design: dict, counts: dict) -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    bpy.ops.object.select_all(action="SELECT")
    out_gltf = OUT / f"{SECTIONS}.gltf"
    bpy.ops.export_scene.gltf(
        filepath=str(out_gltf), export_format="GLTF_SEPARATE", use_selection=True, export_yup=True,
        export_apply=False, export_materials="EXPORT", export_cameras=False, export_lights=False,
        export_texcoords=True, export_normals=True,
    )
    # Point textures at the shipped copies; drop the exporter's duplicates.
    doc = json.loads(out_gltf.read_text())
    rel = {}
    for mat in MATERIALS.values():
        for p in mat[:2]:
            rel[os.path.basename(p)] = "../" + p
    for img in doc.get("images", []):
        base = os.path.basename(img["uri"])
        assert base in rel, f"unexpected texture {base}"
        img["uri"] = rel[base]
        dup = OUT / base
        if dup.exists() and dup.parent == OUT:
            dup.unlink()
    out_gltf.write_text(json.dumps(doc, indent=2) + "\n")

    by_name = {n["name"]: n for n in doc["nodes"] if "name" in n}
    for q in pieces:
        node = by_name.get(q["id"])
        assert node is not None, f"no node {q['id']}"
        assert node.get("translation") in (None, [0, 0, 0]) and node.get("rotation") is None and node.get("scale") in (None, [1, 1, 1]), (
            f"{q['id']} is not identity"
        )
    lo = [float("inf")] * 3
    hi = [-float("inf")] * 3
    for n in doc["nodes"]:
        if "mesh" not in n:
            continue
        for prim in doc["meshes"][n["mesh"]]["primitives"]:
            acc = doc["accessors"][prim["attributes"]["POSITION"]]
            for k in range(3):
                lo[k] = min(lo[k], acc["min"][k])
                hi[k] = max(hi[k], acc["max"][k])
    # glTF y is up; Blender z is the tower height.
    height = hi[1] - lo[1]
    expect = design["turret_top_m"]
    assert abs(height - expect) < 1e-3, f"height {height} != {expect}"
    print("CHECKS ok", json.dumps({"height_m": round(height, 4), "pieces": counts["pieces"], **design}))


def main() -> None:
    design = check_design()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    mats = make_materials()
    build(mats)
    counts = build_support()
    export_and_check(design, counts)


if __name__ == "__main__":
    main()
