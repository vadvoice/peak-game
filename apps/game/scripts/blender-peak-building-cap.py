"""
Peak destruction batch C — close the open shells of Hexagon buildings (blacksmith, tavern, home_A, home_B).

Run on a COPY of the source (never the originals in refs/ or public/):
  PEAK_CAP_INPUT=/tmp/peak-cap/building_home_A_blue.obj \\
  PEAK_CAP_OUTPUT=/tmp/peak-cap/home_A_capped.glb \\
  apps/game/scripts/blender-cli.sh -b -P apps/game/scripts/blender-peak-building-cap.py

Env:
  PEAK_CAP_INPUT   — required source .obj / .gltf / .glb
  PEAK_CAP_OUTPUT  — required output .glb (textures NOT embedded; UVs and material kept)
  PEAK_CAP_WELD    — merge-by-distance tolerance in metres (default 1e-5)

Method (documented; no geometry is removed):
  1. Import, join all meshes into one object, keep material slots and UVs.
  2. Weld coincident vertices (remove doubles at PEAK_CAP_WELD). Seams that were split
     only by the OBJ export become shared, so the shell closes where it was already closed.
  3. Report: boundary edges (one face), non-manifold edges (three or more faces), open
     islands (face components that own a boundary edge), per-loop sizes.
  4. Fill every boundary loop with bmesh.ops.holes_fill (sides=0). Planar loops become one
     n-gon; non-planar loops are triangulated by the beauty fill. New faces take the material
     of their neighbour, so the wall panel keeps its look.
  5. Recalculate normals outward, report again, export GLB.

RESULT line: JSON with boundary/nonmanifold/open-island counts before and after, plus
pass = (boundary_after == 0 and nonmanifold_after == 0).
"""
from __future__ import annotations

import json
import os
import sys
from collections import defaultdict
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector

INPUT = os.environ.get("PEAK_CAP_INPUT", "")
OUTPUT = os.environ.get("PEAK_CAP_OUTPUT", "")
WELD = float(os.environ.get("PEAK_CAP_WELD", "1e-5"))
CAP_PASSES = 4


def ensure_object_mode() -> None:
    if bpy.context.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")


def clear_scene() -> None:
    ensure_object_mode()
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for block in (bpy.data.meshes, bpy.data.materials, bpy.data.images):
        for item in list(block):
            block.remove(item)


def import_source(path: str) -> bpy.types.Object:
    clear_scene()
    ext = Path(path).suffix.lower()
    if ext == ".obj":
        bpy.ops.wm.obj_import(filepath=path)
    elif ext in (".gltf", ".glb"):
        bpy.ops.import_scene.gltf(filepath=path)
    else:
        raise RuntimeError(f"unsupported input: {path}")
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    if not meshes:
        raise RuntimeError("no mesh after import")
    ensure_object_mode()
    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return ob


def weld(ob: bpy.types.Object) -> int:
    ensure_object_mode()
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    before = len(ob.data.vertices)
    bpy.ops.mesh.remove_doubles(threshold=WELD)
    bpy.ops.object.mode_set(mode="OBJECT")
    return before - len(ob.data.vertices)


def report(ob: bpy.types.Object, label: str) -> dict:
    me = ob.data
    edge_faces: dict[tuple[int, int], int] = defaultdict(int)
    for poly in me.polygons:
        vs = poly.vertices
        for i in range(len(vs)):
            a, b = vs[i], vs[(i + 1) % len(vs)]
            edge_faces[(min(a, b), max(a, b))] += 1
    boundary = [e for e, n in edge_faces.items() if n == 1]
    nonmanifold = [e for e, n in edge_faces.items() if n > 2]

    # Face islands: faces connected through shared edges.
    parent = list(range(len(me.polygons)))

    def find(x: int) -> int:
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    edge_to_face: dict[tuple[int, int], int] = {}
    for fi, poly in enumerate(me.polygons):
        vs = poly.vertices
        for i in range(len(vs)):
            a, b = vs[i], vs[(i + 1) % len(vs)]
            key = (min(a, b), max(a, b))
            if key in edge_to_face:
                ra, rb = find(edge_to_face[key]), find(fi)
                if ra != rb:
                    parent[ra] = rb
            else:
                edge_to_face[key] = fi
    open_roots = {find(edge_to_face[e]) for e in boundary}
    islands = len({find(i) for i in range(len(me.polygons))})

    # Boundary loops: chains of boundary edges.
    adj: dict[int, list[int]] = defaultdict(list)
    for a, b in boundary:
        adj[a].append(b)
        adj[b].append(a)
    seen: set[int] = set()
    loop_sizes = []
    for v in list(adj):
        if v in seen:
            continue
        stack = [v]
        comp = 0
        while stack:
            x = stack.pop()
            if x in seen:
                continue
            seen.add(x)
            comp += 1
            stack.extend(adj[x])
        loop_sizes.append(comp)
    loop_sizes.sort(reverse=True)

    out = {
        "label": label,
        "verts": len(me.vertices),
        "faces": len(me.polygons),
        "islands": islands,
        "boundary_edges": len(boundary),
        "nonmanifold_edges": len(nonmanifold),
        "open_islands": len(open_roots),
        "boundary_loops": len(loop_sizes),
        "largest_loops": loop_sizes[:8],
    }
    print("REPORT", json.dumps(out))
    return out


def cap(ob: bpy.types.Object) -> int:
    ensure_object_mode()
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode="EDIT")
    first = 0
    # Repeat: a pass can leave loops that share a vertex with another loop; a second pass closes them.
    for n in range(CAP_PASSES):
        bm = bmesh.from_edit_mesh(ob.data)
        bm.edges.ensure_lookup_table()
        edges = [e for e in bm.edges if len(e.link_faces) == 1]
        if not edges:
            break
        if n == 0:
            first = len(edges)
        bmesh.ops.holes_fill(bm, edges=edges, sides=0)
        bmesh.update_edit_mesh(ob.data)
    bm = bmesh.from_edit_mesh(ob.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.update_edit_mesh(ob.data)
    bpy.ops.object.mode_set(mode="OBJECT")
    return first


def main() -> None:
    if not INPUT or not OUTPUT:
        raise SystemExit("PEAK_CAP_INPUT and PEAK_CAP_OUTPUT are required")
    ob = import_source(INPUT)
    merged = weld(ob)
    print("welded_verts", merged)
    before = report(ob, "before")
    filled_edges = cap(ob)
    print("filled_boundary_edges", filled_edges)
    after = report(ob, "after")
    ok = after["boundary_edges"] == 0 and after["nonmanifold_edges"] == 0
    print("RESULT", json.dumps({
        "before": before,
        "after": after,
        "welded_verts": merged,
        "pass": ok,
    }))
    if OUTPUT and ok:  # never export a shell that still has open boundaries
        ensure_object_mode()
        bpy.ops.object.select_all(action="DESELECT")
        ob.select_set(True)
        bpy.context.view_layer.objects.active = ob
        bpy.ops.export_scene.gltf(
            filepath=OUTPUT,
            export_format="GLB",
            use_selection=True,
            export_yup=True,
            export_apply=False,
        )
    if not ok:
        sys.exit(1)


if __name__ == "__main__":
    main()
