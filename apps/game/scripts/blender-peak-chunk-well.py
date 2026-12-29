"""
Peak destruction well: offline cut of the lab well into three breakable sections
(ring, frame, roof) plus a static base (sand disc and stone plinth, not in the support graph).

The source is one welded mesh of 22 loose islands. Every island has exactly one owner, asserted
below. Nothing is bisected or capped: each island is already closed, so the pieces are whole.

Lab scale: placeLabTown sets the lab well to WELL_HEIGHT_M = 2 m tall with no yaw. That scale is
baked into the vertices here, so the runtime needs no scaling; node transforms are identity.

Usage:
  PEAK_WELL_SRC=apps/game/public/models/environment/well.glb \\
  PEAK_WELL_OUT_DIR=apps/game/public/models/destruction/well \\
  PEAK_WELL_SUPPORT=apps/game/public/data/destruction/well.support.json \\
  apps/game/scripts/blender-cli.sh -b --python-exit-code 1 -P apps/game/scripts/blender-peak-chunk-well.py

Env:
  PEAK_WELL_SRC     - required, the merged well.glb (one mesh)
  PEAK_WELL_OUT_DIR - required, folder for Well_Sections.gltf + .bin
  PEAK_WELL_SUPPORT - required, support graph JSON to write
"""
from __future__ import annotations

import json
import os
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix

SRC = Path(os.environ["PEAK_WELL_SRC"]).resolve()
OUT = Path(os.environ["PEAK_WELL_OUT_DIR"]).resolve()
SUPPORT = Path(os.environ["PEAK_WELL_SUPPORT"]).resolve()

SECTIONS = "Well_Sections"
ASSET = f"/models/destruction/well/{SECTIONS}.gltf"
LAB_WELL_HEIGHT_M = 2.0  # placeLabTown WELL_HEIGHT_M
NATIVE_HEIGHT_M = 0.7366  # z span of well.glb (Blender z is glTF y)
EXPECTED_ISLANDS = 22
SCALE = LAB_WELL_HEIGHT_M / NATIVE_HEIGHT_M
TRANSFORM = Matrix.Scale(SCALE, 4)

# Island ids from vertex connectivity, grouped by the bounds in the probe run.
OWNERS: dict[str, list[int]] = {
    # Sand disc (5), plinth (0) and the flat stones on it (3-6). Static, never breaks.
    "well_base": [0, 3, 4, 5, 6, 21],
    # Stone ring (7-10) with the water (19, 20) inside it.
    "well_ring": [7, 8, 9, 10, 19, 20],
    # Two uprights (11, 12), crossbeam (13), axle post (14), winch drum (1, 2).
    "well_frame": [1, 2, 11, 12, 13, 14],
    # Roof (15) and its tiles (16-18).
    "well_roof": [15, 16, 17, 18],
}
STATIC = ("well_base",)
GROUNDED = ["well_ring", "well_frame"]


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

    entries = [piece(pid, True) for pid in GROUNDED]
    # The roof rests on the uprights; the ring below does not carry it.
    entries.append(piece("well_roof", False, ["well_frame"], 1))
    SUPPORT.write_text(json.dumps({"id": "well_pilot", "pieces": entries}, indent=2) + "\n")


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
    assert abs(height - LAB_WELL_HEIGHT_M) < 1e-3, f"height {height}"
    print("CHECKS ok", json.dumps({"nodes": len(nodes), "height_m": round(height, 4), "scale": round(SCALE, 4)}))


if __name__ == "__main__":
    main()
