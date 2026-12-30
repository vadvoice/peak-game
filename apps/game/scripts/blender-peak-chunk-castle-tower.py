"""
Peak destruction castle tower: the Kenney Castle Kit square tower (tower-square-base, -mid,
-top-roof) stacked into one landmark and cut into three breakable sections:
tower_base (grounded), tower_mid (rests on base), tower_roof (rests on mid).

Each source module is one closed island (asserted after merging doubles), so every section is
whole: nothing is bisected or capped. The stack is scaled to the lab tower height (the same
LAB_TOWER_HEIGHT_M as the lab watchtower) and baked into the vertices, so the runtime needs no
scaling and the node transforms are identity. Pieces stay where they were assembled.

Usage:
  PEAK_CASTLE_KIT=apps/game/public/models/props/castle_tower \\
  PEAK_CASTLE_OUT_DIR=apps/game/public/models/destruction/castle \\
  PEAK_CASTLE_STACK=apps/game/public/models/props/castle_tower/castle_tower_stack.glb \\
  PEAK_CASTLE_SUPPORT=apps/game/public/data/destruction/castle.support.json \\
  apps/game/scripts/blender-cli.sh -b --python-exit-code 1 -P apps/game/scripts/blender-peak-chunk-castle-tower.py

Env:
  PEAK_CASTLE_KIT     - required, folder with the three kit GLBs (tower-square-*.glb)
  PEAK_CASTLE_OUT_DIR - required, folder for Castle_Tower_Sections.gltf + .bin (+ colormap.png)
  PEAK_CASTLE_STACK   - required, assembled stack GLB to write (intact reference)
  PEAK_CASTLE_SUPPORT - required, support graph JSON to write
"""
from __future__ import annotations

import json
import os
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix

KIT = Path(os.environ["PEAK_CASTLE_KIT"]).resolve()
OUT = Path(os.environ["PEAK_CASTLE_OUT_DIR"]).resolve()
STACK = Path(os.environ["PEAK_CASTLE_STACK"]).resolve()
SUPPORT = Path(os.environ["PEAK_CASTLE_SUPPORT"]).resolve()

SECTIONS = "Castle_Tower_Sections"
ASSET = f"/models/destruction/castle/{SECTIONS}.gltf"
# Same lab height as the lab watchtower (packages/scenarios lab tower; blender-peak-chunk-tower.py).
LAB_TOWER_HEIGHT_M = 10.5
# Kit module (file, piece id). Stacked bottom to top in this order.
MODULES = [
    ("tower-square-base.glb", "tower_base"),
    ("tower-square-mid.glb", "tower_mid"),
    ("tower-square-top-roof.glb", "tower_roof"),
]
# Kit native module heights (z), read from the kit and asserted below.
NATIVE_HEIGHTS = {"tower_base": 1.01, "tower_mid": 1.01, "tower_roof": 1.0}


def load_module(path: Path):
    # No scene reset here: that would free the materials of modules already loaded.
    bpy.ops.import_scene.gltf(filepath=str(path))
    obj = next(o for o in bpy.context.scene.objects if o.type == "MESH")
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.transform(obj.matrix_world)
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-5)
    bm.verts.ensure_lookup_table()
    bm.edges.ensure_lookup_table()
    mats = [s.material for s in obj.material_slots]
    bpy.data.objects.remove(obj, do_unlink=True)
    return bm, mats


def assert_closed_single_island(bm, name: str) -> None:
    open_edges = sum(1 for e in bm.edges if len(e.link_faces) != 2)
    assert open_edges == 0, f"{name}: {open_edges} open or non-manifold edges"
    seen: set[int] = set()
    islands = 0
    for start in bm.verts:
        if start.index in seen:
            continue
        islands += 1
        stack = [start]
        seen.add(start.index)
        while stack:
            v = stack.pop()
            for e in v.link_edges:
                w = e.other_vert(v)
                if w.index not in seen:
                    seen.add(w.index)
                    stack.append(w)
    assert islands == 1, f"{name}: {islands} islands"


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    STACK.parent.mkdir(parents=True, exist_ok=True)

    bpy.ops.wm.read_factory_settings(use_empty=True)
    modules = []
    for file, pid in MODULES:
        bm, mats = load_module(KIT / file)
        assert_closed_single_island(bm, pid)
        zs = [v.co.z for v in bm.verts]
        assert abs(min(zs)) < 1e-4, f"{pid}: base not at z 0 ({min(zs)})"
        height = max(zs) - min(zs)
        assert abs(height - NATIVE_HEIGHTS[pid]) < 1e-3, f"{pid}: native height {height:.4f}"
        modules.append((pid, bm, mats, height))

    # Stack bottom to top in native metres; the roof sits on the mid's top face.
    offsets = []
    z = 0.0
    for _, _, _, h in modules:
        offsets.append(z)
        z += h
    native_height = z
    scale = LAB_TOWER_HEIGHT_M / native_height

    bpy.ops.object.select_all(action="DESELECT")
    objects = []
    report = []
    for (pid, bm, mats, h), z0 in zip(modules, offsets):
        bmesh.ops.transform(bm, matrix=Matrix.Scale(scale, 4) @ Matrix.Translation((0.0, 0.0, z0)), verts=bm.verts[:])
        me = bpy.data.meshes.new(pid)
        for m in mats:
            me.materials.append(m)
        bm.to_mesh(me)
        me.update()
        ob = bpy.data.objects.new(pid, me)
        bpy.context.scene.collection.objects.link(ob)
        ob.select_set(True)
        objects.append(ob)
        xs = [v.co.x for v in bm.verts]
        ys = [v.co.y for v in bm.verts]
        zs = [v.co.z for v in bm.verts]
        report.append({
            "id": pid,
            "bottom_m": round(min(zs), 4),
            "top_m": round(max(zs), 4),
            "width_m": round(max(xs) - min(xs), 4),
            "depth_m": round(max(ys) - min(ys), 4),
        })
        bm.free()
    bpy.context.view_layer.objects.active = objects[0]

    # The stack is written first (intact reference), then the same objects as the section set.
    bpy.ops.export_scene.gltf(
        filepath=str(STACK), export_format="GLB", use_selection=True, export_yup=True,
        export_apply=False, export_materials="EXPORT", export_cameras=False, export_lights=False,
        export_texcoords=True, export_normals=True,
    )
    bpy.ops.export_scene.gltf(
        filepath=str(OUT / f"{SECTIONS}.gltf"), export_format="GLTF_SEPARATE", use_selection=True,
        export_yup=True, export_apply=False, export_materials="EXPORT", export_cameras=False,
        export_lights=False, export_texcoords=True, export_normals=True,
    )

    write_support()
    check(report, scale, native_height)


def write_support() -> None:
    def piece(pid: str, grounded: bool, rests: list[str] | None = None) -> dict:
        entry = {"id": pid, "grounded": grounded, "asset": ASSET, "node": pid, "position": [0.0, 0.0, 0.0]}
        if rests is not None:
            entry["restsOn"] = rests
            entry["minSupports"] = 1
        return entry

    entries = [
        piece("tower_base", True),
        piece("tower_mid", False, ["tower_base"]),
        piece("tower_roof", False, ["tower_mid"]),
    ]
    SUPPORT.write_text(json.dumps({"id": "castle_pilot", "pieces": entries}, indent=2) + "\n")


def check(report: list[dict], scale: float, native_height: float) -> None:
    doc = json.loads((OUT / f"{SECTIONS}.gltf").read_text())
    nodes = [n for n in doc["nodes"] if "mesh" in n]
    names = sorted(n["name"] for n in nodes)
    assert names == sorted(pid for _, pid in MODULES), f"nodes {names}"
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
    # glTF y is up; Blender z is the tower height.
    height = hi[1] - lo[1]
    assert abs(height - LAB_TOWER_HEIGHT_M) < 1e-3, f"height {height}"
    assert (OUT / "colormap.png").exists(), "colormap.png was not written beside the sections"
    print("CHECKS ok", json.dumps({
        "nodes": len(nodes), "height_m": round(height, 4), "native_m": round(native_height, 4),
        "scale": round(scale, 4), "pieces": report,
    }))


if __name__ == "__main__":
    main()
