"""
Peak destruction market: offline cut of the lab market into eight breakable sections plus a
static ground layer (sand disc, stone plinth, flat stones: node `market_base`, not in the graph).

The source is one welded mesh of 47 loose islands. Every island has exactly one owner, asserted
below. Nothing is bisected or capped: the pieces are whole islands.

Lab scale: the lab market is marketHeight (CONFIG.world.marketHeight, 3.6 m) tall with no yaw
(placeLabTown / TOWN in packages/scenarios). That scale is baked into the vertices here, so the
runtime needs no scaling; node transforms are identity.

Usage:
  PEAK_MARKET_SRC=apps/game/public/models/environment/market.glb \\
  PEAK_MARKET_OUT_DIR=apps/game/public/models/destruction/market \\
  PEAK_MARKET_SUPPORT=apps/game/public/data/destruction/market.support.json \\
  apps/game/scripts/blender-cli.sh -b --python-exit-code 1 -P apps/game/scripts/blender-peak-chunk-market.py

Env:
  PEAK_MARKET_SRC     - required, the merged market.glb (one mesh)
  PEAK_MARKET_OUT_DIR - required, folder for Market_Sections.gltf + .bin
  PEAK_MARKET_SUPPORT - required, support graph JSON to write
"""
from __future__ import annotations

import json
import os
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix

SRC = Path(os.environ["PEAK_MARKET_SRC"]).resolve()
OUT = Path(os.environ["PEAK_MARKET_OUT_DIR"]).resolve()
SUPPORT = Path(os.environ["PEAK_MARKET_SUPPORT"]).resolve()

SECTIONS = "Market_Sections"
ASSET = f"/models/destruction/market/{SECTIONS}.gltf"
LAB_MARKET_HEIGHT_M = 3.6  # CONFIG.world.marketHeight
NATIVE_HEIGHT_M = 0.864  # z span of market.glb (Blender z is glTF y), from the probe run
EXPECTED_ISLANDS = 47
SCALE = LAB_MARKET_HEIGHT_M / NATIVE_HEIGHT_M
TRANSFORM = Matrix.Scale(SCALE, 4)

# Island ids from vertex connectivity, grouped by the bounds in the probe run (z is height).
OWNERS: dict[str, list[int]] = {
    # Sand (2), plinth (3) and the flat stones on it (4-6). Static, never breaks.
    "market_base": [2, 3, 4, 5, 6],
    # Back corner posts and their top beam.
    "market_posts_back": [9, 10, 11, 12, 13],
    # Back wall panel and its boards and shelves.
    "market_wall_back": [7, 14, 15, 16, 17, 18],
    # Front corner posts.
    "market_posts_front": [19, 20],
    # Roof and its planks and ridge tiles.
    "market_roof": [41, 42, 43, 44, 45],
    # Front stand: white panel (8) and the small boxes beside it.
    "market_stand": [8, 27, 28, 29, 30, 31, 32, 33, 34],
    # Crates, sacks and boxes on the sand at the front.
    "market_crates_front": [0, 1, 21, 22, 23, 24, 25, 26],
    # Handcart: body and wheels (35, 36), barrels (37, 38), boards on the sand (39, 40).
    "market_cart": [35, 36, 37, 38, 39, 40],
    # Canopy beam at the front right, resting on the stand and the crates.
    "market_canopy": [46],
}
GROUND = "market_base"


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


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    src, mats = load_source()
    label = vertex_islands(src)
    co = {v.index: v.co.copy() for v in src.verts}
    faces = [(label[f.verts[0].index], [v.index for v in f.verts], f.material_index) for f in src.faces]
    island_ids = sorted(set(i for i, _, _ in faces))
    assert len(island_ids) == EXPECTED_ISLANDS, f"islands {len(island_ids)}"

    zs = [p.z for p in co.values()]
    native_h = max(zs) - min(zs)
    assert abs(native_h - NATIVE_HEIGHT_M) < 0.002, f"native height {native_h:.4f}"

    owned = [i for ids in OWNERS.values() for i in ids]
    assert len(owned) == len(set(owned)), "island owned twice"
    assert sorted(owned) == island_ids, f"unowned {sorted(set(island_ids) - set(owned))}"

    pieces = []
    for name, ids in OWNERS.items():
        bm = bmesh.new()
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
        bmesh.ops.transform(bm, matrix=TRANSFORM, verts=bm.verts[:])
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
        export_texcoords=False,
        export_normals=True,
    )

    write_support()
    check()


def write_support() -> None:
    def piece(pid: str, grounded: bool, rests: list[str] | None = None, min_supports: int | None = None):
        entry = {"id": pid, "grounded": grounded, "asset": ASSET, "node": pid, "position": [0.0, 0.0, 0.0]}
        if rests is not None:
            entry["restsOn"] = rests
        if min_supports is not None:
            entry["minSupports"] = min_supports
        return entry

    entries = [
        piece("market_posts_back", True),
        piece("market_wall_back", True),
        piece("market_posts_front", True),
        piece("market_crates_front", True),
        piece("market_stand", True),
        piece("market_cart", True),
        # The roof rests on any two of its three supports: back posts, back wall, front posts.
        piece("market_roof", False, ["market_posts_back", "market_wall_back", "market_posts_front"], 2),
        piece("market_canopy", False, ["market_crates_front", "market_stand"], 1),
    ]
    SUPPORT.write_text(json.dumps({"id": "market_pilot", "pieces": entries}, indent=2) + "\n")


def check() -> None:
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
    assert abs(height - LAB_MARKET_HEIGHT_M) < 1e-3, f"height {height}"
    print("CHECKS ok", json.dumps({"nodes": len(nodes), "height_m": round(height, 4), "scale": round(SCALE, 4)}))


if __name__ == "__main__":
    main()
