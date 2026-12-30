"""
Peak destruction — generic offline chunk cutter for boxy hard-surface Hexagon props.

Reuses the helpers and env contract of blender-peak-chunk-prop.py (loaded by path,
not modified). Method: one plane bisect on the up axis at mid-height, then one
bisect on the longer horizontal axis at mid-span of each half, all with capped
fills. Four chunks: the chunk set is the intact AABB split into 4 slabs.

Usage:
  PEAK_CHUNK_ID=crate_a_big PEAK_CHUNK_INPUT=.../crate_A_big.gltf \\
  PEAK_CHUNK_INTACT=/models/props/crate_A_big.gltf \\
  PEAK_CHUNK_CHUNKS_URI=/models/destruction/props/crate_a_big_chunks.glb \\
  PEAK_CHUNK_OUTPUT_GLB=... PEAK_CHUNK_OUTPUT_JSON=... \\
  apps/game/scripts/blender-cli.sh -b -P apps/game/scripts/blender-peak-chunk-box.py

Env: same names as blender-peak-chunk-prop.py (INPUT, OUTPUT_GLB, OUTPUT_JSON, ID,
INTACT, CHUNKS_URI, UP_AXIS, MAX_TRIS_RATIO). No plank fallback: a cut that fails
its checks is reported as RESULT fallback false / bounds_ok false and exits 1.
"""
from __future__ import annotations

import importlib.util
import json
import os
import sys
from pathlib import Path

import bpy
from mathutils import Vector

_HERE = Path(__file__).resolve().parent
_spec = importlib.util.spec_from_file_location(
    "peak_chunk_prop", str(_HERE / "blender-peak-chunk-prop.py")
)
P = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(P)


def cut_box(src: bpy.types.Object) -> list[bpy.types.Object]:
    P.apply_transforms(src)
    wood = P.find_wood_mat(src)
    bmin, bmax = P.world_bounds([src])
    up = P.up_axis(bmin, bmax)
    horiz = sorted((i for i in range(3) if i != up),
                   key=lambda i: -(bmax[i] - bmin[i]))
    span = horiz[0]
    centre = (bmin + bmax) * 0.5
    print("up_axis", up, "split_axis", span)

    if wood is not None:
        for i, slot in enumerate(src.material_slots):
            if slot.material == wood:
                src.active_material_index = i
                break

    def plane(axis: int, value: float) -> tuple[Vector, Vector]:
        co = Vector(centre)
        co[axis] = value
        no = Vector((0.0, 0.0, 0.0))
        no[axis] = 1.0
        return co, no

    # Stage 1: up-axis mid-height. Lower = keep inner (below normal), upper = keep outer.
    up_co, up_no = plane(up, centre[up])
    lower0 = P.duplicate(src, "lower_src")
    upper0 = P.duplicate(src, "upper_src")
    bpy.data.objects.remove(src, do_unlink=True)
    P.bisect_clear(lower0, up_co, up_no, clear_inner=False, clear_outer=True, fill=True)
    P.assign_fill_faces_wood(lower0, wood)
    P.bisect_clear(upper0, up_co, up_no, clear_inner=True, clear_outer=False, fill=True)
    P.assign_fill_faces_wood(upper0, wood)

    # Stage 2: each half split on the span axis at mid-span.
    sp_co, sp_no = plane(span, centre[span])
    chunks: list[bpy.types.Object] = []
    for half, tag in ((lower0, "lo"), (upper0, "up")):
        a = P.duplicate(half, f"{tag}_a")
        b = P.duplicate(half, f"{tag}_b")
        P.bisect_clear(a, sp_co, sp_no, clear_inner=False, clear_outer=True, fill=True)
        P.assign_fill_faces_wood(a, wood)
        P.bisect_clear(b, sp_co, sp_no, clear_inner=True, clear_outer=False, fill=True)
        P.assign_fill_faces_wood(b, wood)
        chunks += [a, b]
        bpy.data.objects.remove(half, do_unlink=True)

    kept = []
    for ob in chunks:
        if len(ob.data.polygons) == 0 or P.tri_count(ob) < 2:
            bpy.data.objects.remove(ob, do_unlink=True)
            continue
        kept.append(ob)
    return kept


def main() -> None:
    if not P.INPUT or not P.OUT_GLB or not P.OUT_JSON:
        raise SystemExit("PEAK_CHUNK_INPUT / OUTPUT_GLB / OUTPUT_JSON required")
    src = P.import_source(P.INPUT)
    intact_bounds = P.world_bounds([src])
    intact_tris = P.tri_count(src)
    print("intact_tris", intact_tris)
    print("intact_bounds", [list(intact_bounds[0]), list(intact_bounds[1])])

    chunks = P.rename_and_center(cut_box(src))
    chunk_tris = sum(P.tri_count(c) for c in chunks)
    assembled = P.world_bounds(chunks)
    bounds_ok = P.bounds_ok(intact_bounds, assembled)
    ratio = chunk_tris / max(intact_tris, 1)
    ok = bounds_ok and ratio <= P.MAX_TRIS_RATIO and 4 <= len(chunks) <= 6
    print("chunk_count", len(chunks))
    print("chunk_tris", chunk_tris)
    print("assembled_bounds", [list(assembled[0]), list(assembled[1])])
    print("tris_ratio", ratio)
    print("bounds_ok", bounds_ok)
    print("fallback", False)

    P.export_glb(P.OUT_GLB, chunks)
    defs = P.chunk_defs(chunks)
    P.write_json(P.OUT_JSON, defs, fallback=False)
    result = {
        "chunk_count": len(chunks),
        "intact_tris": intact_tris,
        "chunk_tris": chunk_tris,
        "tris_ratio": ratio,
        "bounds_ok": bounds_ok,
        "fallback": False,
        "pass": ok,
    }
    print("RESULT", json.dumps(result))
    if not ok:
        sys.exit(1)


if __name__ == "__main__":
    main()
