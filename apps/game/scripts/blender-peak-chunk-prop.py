"""
Peak destruction pilot — offline barrel stave chunks (plane bisect + capped fills).

Usage:
  PEAK_CHUNK_INPUT=.../Barrel.gltf \\
  PEAK_CHUNK_OUTPUT_GLB=.../barrel_chunks.glb \\
  PEAK_CHUNK_OUTPUT_JSON=.../barrel.chunks.json \\
  apps/game/scripts/blender-cli.sh -b -P apps/game/scripts/blender-peak-chunk-prop.py

Env:
  PEAK_CHUNK_INPUT       — required source .gltf/.glb
  PEAK_CHUNK_OUTPUT_GLB  — required output GLB (textures NOT embedded)
  PEAK_CHUNK_OUTPUT_JSON — required DestructionChunkSet JSON path
  PEAK_CHUNK_ID          — set id (default: barrel)
  PEAK_CHUNK_INTACT      — intactAsset URI (default: /models/props/Barrel.gltf)
  PEAK_CHUNK_CHUNKS_URI  — chunksAsset URI (default: /models/destruction/barrel_chunks.glb)
  PEAK_CHUNK_FALLBACK    — if "1", skip bisect and emit plank fallback meshes
  PEAK_CHUNK_UP_AXIS     — x|y|z forces the up axis (default: longest bounds axis)
  PEAK_CHUNK_MAX_TRIS_RATIO — float, chunk tris / intact tris budget (default 1.5)

Shipped prop chunk sets (one env line each; run from repo root, then the Blender CLI above):
  stool:         PEAK_CHUNK_UP_AXIS=z PEAK_CHUNK_MAX_TRIS_RATIO=3.0 PEAK_CHUNK_ID=stool PEAK_CHUNK_INPUT=apps/game/public/models/props/Stool.gltf PEAK_CHUNK_INTACT=/models/props/Stool.gltf PEAK_CHUNK_CHUNKS_URI=/models/destruction/props/stool_chunks.glb PEAK_CHUNK_OUTPUT_GLB=apps/game/public/models/destruction/props/stool_chunks.glb PEAK_CHUNK_OUTPUT_JSON=apps/game/public/data/destruction/stool.chunks.json
  chair:         PEAK_CHUNK_UP_AXIS=z PEAK_CHUNK_ID=chair PEAK_CHUNK_INPUT=apps/game/public/models/props/Chair_1.gltf PEAK_CHUNK_INTACT=/models/props/Chair_1.gltf PEAK_CHUNK_CHUNKS_URI=/models/destruction/props/chair_chunks.glb PEAK_CHUNK_OUTPUT_GLB=apps/game/public/models/destruction/props/chair_chunks.glb PEAK_CHUNK_OUTPUT_JSON=apps/game/public/data/destruction/chair.chunks.json
  table:         PEAK_CHUNK_UP_AXIS=z PEAK_CHUNK_ID=table PEAK_CHUNK_INPUT=apps/game/public/models/props/Table_Large.gltf PEAK_CHUNK_INTACT=/models/props/Table_Large.gltf PEAK_CHUNK_CHUNKS_URI=/models/destruction/props/table_chunks.glb PEAK_CHUNK_OUTPUT_GLB=apps/game/public/models/destruction/props/table_chunks.glb PEAK_CHUNK_OUTPUT_JSON=apps/game/public/data/destruction/table.chunks.json
  crate:         PEAK_CHUNK_ID=crate PEAK_CHUNK_INPUT=apps/game/public/models/props/Crate_Wooden.gltf PEAK_CHUNK_INTACT=/models/props/Crate_Wooden.gltf PEAK_CHUNK_CHUNKS_URI=/models/destruction/props/crate_chunks.glb PEAK_CHUNK_OUTPUT_GLB=apps/game/public/models/destruction/props/crate_chunks.glb PEAK_CHUNK_OUTPUT_JSON=apps/game/public/data/destruction/crate.chunks.json
  barrel_apples: PEAK_CHUNK_ID=barrel_apples PEAK_CHUNK_INPUT=apps/game/public/models/props/Barrel_Apples.gltf PEAK_CHUNK_INTACT=/models/props/Barrel_Apples.gltf PEAK_CHUNK_CHUNKS_URI=/models/destruction/props/barrel_apples_chunks.glb PEAK_CHUNK_OUTPUT_GLB=apps/game/public/models/destruction/props/barrel_apples_chunks.glb PEAK_CHUNK_OUTPUT_JSON=apps/game/public/data/destruction/barrel_apples.chunks.json
  (Bench, farm crate and bucket are held: their shortest axis is native up, see the pilot doc.)
"""
from __future__ import annotations

import json
import math
import os
import sys
from pathlib import Path

import bpy
from mathutils import Vector

INPUT = os.environ.get("PEAK_CHUNK_INPUT", "")
OUT_GLB = os.environ.get("PEAK_CHUNK_OUTPUT_GLB", "")
OUT_JSON = os.environ.get("PEAK_CHUNK_OUTPUT_JSON", "")
SET_ID = os.environ.get("PEAK_CHUNK_ID", "barrel")
INTACT_URI = os.environ.get("PEAK_CHUNK_INTACT", "/models/props/Barrel.gltf")
CHUNKS_URI = os.environ.get(
    "PEAK_CHUNK_CHUNKS_URI", "/models/destruction/barrel_chunks.glb"
)
FORCE_FALLBACK = os.environ.get("PEAK_CHUNK_FALLBACK", "").strip() in ("1", "true", "yes")

# Deterministic cuts. Lid takes the top band; 4 vertical stave quarters below.
# glTF import into Blender maps glTF-Y → Blender-Z; detect tallest axis as up.
LID_FRAC = 0.82
STAVE_COUNT = 4
UP_AXIS_OVERRIDE = os.environ.get("PEAK_CHUNK_UP_AXIS", "").strip().lower()
if UP_AXIS_OVERRIDE not in ("", "x", "y", "z"):
    raise SystemExit(f"PEAK_CHUNK_UP_AXIS must be x, y or z, got {UP_AXIS_OVERRIDE!r}")
MAX_TRIS_RATIO = float(os.environ.get("PEAK_CHUNK_MAX_TRIS_RATIO", "1.5"))
BOUNDS_TOL = 0.02


def up_axis(bmin: Vector, bmax: Vector) -> int:
    if UP_AXIS_OVERRIDE:
        return "xyz".index(UP_AXIS_OVERRIDE)
    size = bmax - bmin
    return max(range(3), key=lambda i: size[i])


def blender_to_gltf_yup(v: Vector) -> tuple[float, float, float]:
    """Match Blender glTF exporter with export_yup=True: (x,y,z)_b → (x,z,-y)_g."""
    return (v.x, v.z, -v.y)


def ensure_object_mode() -> None:
    if bpy.context.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")


def clear_scene() -> None:
    ensure_object_mode()
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for block in (bpy.data.meshes, bpy.data.materials, bpy.data.images, bpy.data.armatures):
        for item in list(block):
            block.remove(item)


def tri_count(ob: bpy.types.Object) -> int:
    me = ob.data
    return sum(len(p.vertices) - 2 for p in me.polygons)


def world_bounds(obs: list[bpy.types.Object]) -> tuple[Vector, Vector]:
    mins = Vector((1e9, 1e9, 1e9))
    maxs = Vector((-1e9, -1e9, -1e9))
    for ob in obs:
        for corner in ob.bound_box:
            w = ob.matrix_world @ Vector(corner)
            mins = Vector((min(mins.x, w.x), min(mins.y, w.y), min(mins.z, w.z)))
            maxs = Vector((max(maxs.x, w.x), max(maxs.y, w.y), max(maxs.z, w.z)))
    return mins, maxs


def mesh_objects() -> list[bpy.types.Object]:
    return [o for o in bpy.context.scene.objects if o.type == "MESH"]


def find_wood_mat(ob: bpy.types.Object) -> bpy.types.Material | None:
    for slot in ob.material_slots:
        mat = slot.material
        if not mat:
            continue
        name = mat.name.lower()
        if "furniture" in name or "wood" in name or "trim_furniture" in name:
            return mat
    return ob.material_slots[0].material if ob.material_slots else None


def assign_fill_faces_wood(ob: bpy.types.Object, wood: bpy.types.Material | None) -> None:
    """New bisect fill faces often land on the last material slot; force wood."""
    if wood is None:
        return
    ensure_object_mode()
    mats = list(ob.data.materials)
    wood_idx = None
    for i, m in enumerate(mats):
        if m == wood:
            wood_idx = i
            break
    if wood_idx is None:
        ob.data.materials.append(wood)
        wood_idx = len(ob.data.materials) - 1

    # Heuristic: faces with almost-zero area UV span or whose normal faces inward
    # toward origin are fill caps — tag by selecting non-manifold after bisect is
    # unreliable; instead re-tag faces whose material is metal when they sit on a
    # vertical cut plane (approx |n·Y| small and centroid near axis for lid, etc.).
    # Simpler deterministic rule: any face whose polygon material is missing gets wood;
    # also remap faces that were just created with the active material if active != wood.
    me = ob.data
    for poly in me.polygons:
        # Caps from fill=True inherit the active material at bisect time (we set wood).
        # Keep as-is; ensure index is valid.
        if poly.material_index < 0 or poly.material_index >= len(me.materials):
            poly.material_index = wood_idx


def join_meshes(obs: list[bpy.types.Object]) -> bpy.types.Object:
    ensure_object_mode()
    bpy.ops.object.select_all(action="DESELECT")
    for o in obs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]
    if len(obs) > 1:
        bpy.ops.object.join()
    return bpy.context.view_layer.objects.active


def apply_transforms(ob: bpy.types.Object) -> None:
    ensure_object_mode()
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)


def origin_to_geometry(ob: bpy.types.Object) -> None:
    ensure_object_mode()
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.origin_set(type="ORIGIN_GEOMETRY", center="BOUNDS")


def bisect_clear(
    ob: bpy.types.Object,
    plane_co: Vector,
    plane_no: Vector,
    *,
    clear_inner: bool,
    clear_outer: bool,
    fill: bool,
) -> None:
    ensure_object_mode()
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.bisect(
        plane_co=plane_co,
        plane_no=plane_no,
        clear_inner=clear_inner,
        clear_outer=clear_outer,
        use_fill=fill,
        threshold=1e-5,
    )
    bpy.ops.object.mode_set(mode="OBJECT")


def duplicate(ob: bpy.types.Object, name: str) -> bpy.types.Object:
    ensure_object_mode()
    copy = ob.copy()
    copy.data = ob.data.copy()
    copy.name = name
    bpy.context.collection.objects.link(copy)
    return copy


def import_source(path: str) -> bpy.types.Object:
    clear_scene()
    ext = Path(path).suffix.lower()
    if ext in (".gltf", ".glb"):
        bpy.ops.import_scene.gltf(filepath=path)
    else:
        raise RuntimeError(f"unsupported input: {path}")
    meshes = mesh_objects()
    if not meshes:
        raise RuntimeError("no mesh after import")
    return join_meshes(meshes)


def make_plank_fallback(bounds_min: Vector, bounds_max: Vector) -> list[bpy.types.Object]:
    """5–6 simple plank boxes that fill the intact AABB (fallback path)."""
    size = bounds_max - bounds_min
    up = up_axis(bounds_min, bounds_max)
    mid = (bounds_min + bounds_max) * 0.5
    wood = bpy.data.materials.new(name="MI_Trim_Furniture")
    wood.use_nodes = True
    bsdf = wood.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (0.45, 0.28, 0.14, 1.0)
        bsdf.inputs["Roughness"].default_value = 0.85

    chunks: list[bpy.types.Object] = []
    lid_h = max(0.04, size[up] * 0.12)
    lid_loc = Vector(mid)
    lid_loc[up] = bounds_max[up] - lid_h * 0.5
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=tuple(lid_loc))
    lid = bpy.context.view_layer.objects.active
    lid_scale = [size[i] * 0.48 for i in range(3)]
    lid_scale[up] = lid_h * 0.5
    lid.scale = tuple(lid_scale)
    lid.name = "chunk_00"
    lid.data.materials.append(wood)
    apply_transforms(lid)
    chunks.append(lid)

    body0 = bounds_min[up]
    body1 = bounds_max[up] - lid_h
    body_h = body1 - body0
    rad_axes = [i for i in range(3) if i != up]
    r0, r1 = rad_axes
    n_staves = 5
    for i in range(n_staves):
        ang = (i + 0.5) * (2.0 * math.pi / n_staves)
        radius = min(size[r0], size[r1]) * 0.28
        loc = Vector(mid)
        loc[r0] = mid[r0] + math.cos(ang) * radius * 0.35
        loc[r1] = mid[r1] + math.sin(ang) * radius * 0.35
        loc[up] = body0 + body_h * 0.5
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=tuple(loc))
        plank = bpy.context.view_layer.objects.active
        sc = [0.08, 0.08, 0.08]
        sc[r0] = size[r0] * 0.18
        sc[r1] = size[r1] * 0.08
        sc[up] = body_h * 0.48
        plank.scale = tuple(sc)
        rot = [0.0, 0.0, 0.0]
        rot[up] = ang
        plank.rotation_euler = tuple(rot)
        plank.name = f"chunk_{i + 1:02d}"
        plank.data.materials.append(wood)
        apply_transforms(plank)
        chunks.append(plank)
    return chunks


def radial_tangent(angle: float, up: int) -> Vector:
    """Unit tangent in the radial plane (perp to up) for stave bisect normals."""
    c, s = math.cos(angle), math.sin(angle)
    if up == 2:  # Blender Z-up after glTF import
        return Vector((-s, c, 0.0))
    if up == 1:  # Y-up
        return Vector((-s, 0.0, c))
    return Vector((0.0, -s, c))


def cut_lid_and_staves(src: bpy.types.Object) -> list[bpy.types.Object]:
    apply_transforms(src)
    wood = find_wood_mat(src)
    bmin, bmax = world_bounds([src])
    up = up_axis(bmin, bmax)
    axis = Vector(
        (
            (bmin.x + bmax.x) * 0.5,
            (bmin.y + bmax.y) * 0.5,
            (bmin.z + bmax.z) * 0.5,
        )
    )
    lid_h = bmin[up] + (bmax[up] - bmin[up]) * LID_FRAC
    lid_co = Vector(axis)
    lid_co[up] = lid_h
    lid_no = Vector((0.0, 0.0, 0.0))
    lid_no[up] = 1.0
    print("up_axis", up, "lid_h", lid_h)

    # Active material = wood so bisect fills inherit wood.
    if wood is not None:
        for i, slot in enumerate(src.material_slots):
            if slot.material == wood:
                src.active_material_index = i
                break

    body = duplicate(src, "body_src")
    lid = duplicate(src, "lid_src")
    bpy.data.objects.remove(src, do_unlink=True)

    # Lid = keep above plane; body = keep below.
    bisect_clear(
        lid, lid_co, lid_no, clear_inner=True, clear_outer=False, fill=True
    )
    assign_fill_faces_wood(lid, wood)
    bisect_clear(
        body, lid_co, lid_no, clear_inner=False, clear_outer=True, fill=True
    )
    assign_fill_faces_wood(body, wood)

    staves: list[bpy.types.Object] = []
    for i in range(STAVE_COUNT):
        stave = duplicate(body, f"stave_{i}")
        # Keep wedge φ ∈ [a0, a1]. t(θ)·(p-c) = r sin(φ-θ) in the radial plane.
        a0 = i * (2.0 * math.pi / STAVE_COUNT)
        a1 = (i + 1) * (2.0 * math.pi / STAVE_COUNT)
        bisect_clear(
            stave,
            Vector(axis),
            radial_tangent(a0, up),
            clear_inner=True,
            clear_outer=False,
            fill=True,
        )
        assign_fill_faces_wood(stave, wood)
        bisect_clear(
            stave,
            Vector(axis),
            radial_tangent(a1, up),
            clear_inner=False,
            clear_outer=True,
            fill=True,
        )
        assign_fill_faces_wood(stave, wood)
        staves.append(stave)

    bpy.data.objects.remove(body, do_unlink=True)

    chunks = [lid] + staves
    kept: list[bpy.types.Object] = []
    for ob in chunks:
        if len(ob.data.polygons) == 0 or tri_count(ob) < 2:
            bpy.data.objects.remove(ob, do_unlink=True)
            continue
        kept.append(ob)
    return kept


def rename_and_center(chunks: list[bpy.types.Object]) -> list[bpy.types.Object]:
    """Name chunk_XX and put each object's origin at its geometry centre.

    Keep object.location as the assembled localPosition — do not apply transforms
    after centering or every chunk would export at the world origin.
    """
    out: list[bpy.types.Object] = []
    for i, ob in enumerate(chunks):
        ob.name = f"chunk_{i:02d}"
        ob.data.name = f"chunk_{i:02d}"
        origin_to_geometry(ob)
        out.append(ob)
    return out


def export_glb(path: str, chunks: list[bpy.types.Object]) -> None:
    ensure_object_mode()
    bpy.ops.object.select_all(action="DESELECT")
    for ob in chunks:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = chunks[0]
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    # Do NOT embed texture bitmaps — reuse intact prop textures at runtime by material name.
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_image_format="NONE",
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_yup=True,
    )


def chunk_defs(chunks: list[bpy.types.Object]) -> list[dict]:
    """halfExtents / localPosition in glTF Y-up (same as exported GLB nodes)."""
    defs: list[dict] = []
    for ob in chunks:
        bmin, bmax = world_bounds([ob])
        # Blender AABB → glTF Y-up AABB via corner transform.
        corners = [
            Vector((x, y, z))
            for x in (bmin.x, bmax.x)
            for y in (bmin.y, bmax.y)
            for z in (bmin.z, bmax.z)
        ]
        gcorners = [blender_to_gltf_yup(c) for c in corners]
        gmin = [min(c[i] for c in gcorners) for i in range(3)]
        gmax = [max(c[i] for c in gcorners) for i in range(3)]
        half = [(gmax[i] - gmin[i]) * 0.5 for i in range(3)]
        loc = blender_to_gltf_yup(ob.matrix_world.translation)
        defs.append(
            {
                "id": ob.name,
                "node": ob.name,
                "halfExtents": [round(half[0], 5), round(half[1], 5), round(half[2], 5)],
                "localPosition": [round(loc[0], 5), round(loc[1], 5), round(loc[2], 5)],
            }
        )
    return defs


def bounds_ok(intact: tuple[Vector, Vector], assembled: tuple[Vector, Vector]) -> bool:
    isize = intact[1] - intact[0]
    asize = assembled[1] - assembled[0]
    for i in range(3):
        if isize[i] <= 1e-8:
            continue
        if abs(asize[i] - isize[i]) / isize[i] > BOUNDS_TOL:
            return False
        # Also centre drift
        ic = (intact[0][i] + intact[1][i]) * 0.5
        ac = (assembled[0][i] + assembled[1][i]) * 0.5
        if abs(ac - ic) / max(isize[i], 1e-8) > BOUNDS_TOL:
            return False
    return True


def write_json(path: str, defs: list[dict], *, fallback: bool) -> None:
    payload = {
        "id": SET_ID,
        "intactAsset": INTACT_URI,
        "chunksAsset": CHUNKS_URI,
        "chunks": defs,
    }
    if fallback:
        payload["_fallback"] = "plank_meshes"
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(payload, f, indent=2)
        f.write("\n")


def run_attempt(*, fallback: bool) -> dict:
    if not INPUT or not OUT_GLB or not OUT_JSON:
        raise RuntimeError("PEAK_CHUNK_INPUT / OUTPUT_GLB / OUTPUT_JSON required")

    src = import_source(INPUT)
    intact_bounds = world_bounds([src])
    intact_tris = tri_count(src)
    print("intact_tris", intact_tris)
    print("intact_bounds", [list(intact_bounds[0]), list(intact_bounds[1])])

    used_fallback = fallback
    if fallback:
        bmin, bmax = intact_bounds
        bpy.data.objects.remove(src, do_unlink=True)
        chunks = make_plank_fallback(bmin, bmax)
    else:
        chunks = cut_lid_and_staves(src)
        if len(chunks) < 4 or len(chunks) > 6:
            print("chunk_count_out_of_range", len(chunks), file=sys.stderr)
            used_fallback = True
            clear_scene()
            src2 = import_source(INPUT)
            bmin, bmax = world_bounds([src2])
            bpy.data.objects.remove(src2, do_unlink=True)
            chunks = make_plank_fallback(bmin, bmax)

    chunks = rename_and_center(chunks)
    chunk_tris = sum(tri_count(c) for c in chunks)
    assembled = world_bounds(chunks)
    print("chunk_count", len(chunks))
    print("chunk_tris", chunk_tris)
    print("assembled_bounds", [list(assembled[0]), list(assembled[1])])
    print("tris_ratio", chunk_tris / max(intact_tris, 1))
    print("bounds_ok", bounds_ok(intact_bounds, assembled))
    print("fallback", used_fallback)

    if not used_fallback and chunk_tris > intact_tris * MAX_TRIS_RATIO:
        print("tris_over_budget", file=sys.stderr)
        used_fallback = True
        clear_scene()
        src2 = import_source(INPUT)
        intact_bounds = world_bounds([src2])
        intact_tris = tri_count(src2)
        bmin, bmax = intact_bounds
        bpy.data.objects.remove(src2, do_unlink=True)
        chunks = rename_and_center(make_plank_fallback(bmin, bmax))
        chunk_tris = sum(tri_count(c) for c in chunks)
        assembled = world_bounds(chunks)

    export_glb(OUT_GLB, chunks)
    defs = chunk_defs(chunks)
    # Strip non-contract key from shipped JSON — report fallback in stdout only.
    write_json(OUT_JSON, defs, fallback=False)
    return {
        "chunk_count": len(chunks),
        "intact_tris": intact_tris,
        "chunk_tris": chunk_tris,
        "tris_ratio": chunk_tris / max(intact_tris, 1),
        "bounds_ok": bounds_ok(intact_bounds, assembled),
        "fallback": used_fallback,
        "defs": defs,
    }


def main() -> None:
    # Attempt 1: bisect (or forced fallback). Attempt 2: opposite if first fails hard.
    attempts = 0
    last_err: Exception | None = None
    result = None
    prefer_fallback = FORCE_FALLBACK
    while attempts < 2:
        attempts += 1
        try:
            print(f"attempt {attempts} fallback={prefer_fallback}")
            result = run_attempt(fallback=prefer_fallback)
            if result["chunk_count"] >= 4 and result["chunk_count"] <= 6:
                if prefer_fallback or (
                    result["bounds_ok"] and result["tris_ratio"] <= MAX_TRIS_RATIO
                ):
                    break
            # Retry with fallback on second attempt.
            prefer_fallback = True
        except Exception as exc:  # noqa: BLE001 — report then retry/fallback
            last_err = exc
            print("attempt_failed", exc, file=sys.stderr)
            prefer_fallback = True
    if result is None:
        raise SystemExit(f"chunk script failed: {last_err}")
    print("RESULT", json.dumps({k: v for k, v in result.items() if k != "defs"}))


if __name__ == "__main__":
    main()
