"""
Peak destruction pilot — oak fell chunks (stump / log / canopy).

Cuts tree_oak_fall at ~12% height, caps both cut faces, exports one GLB with
nodes named stump, log, canopy. Preserves woodBirch + leafsFall material names.
Log and canopy origins sit at the cut centre (hinge).

  apps/game/scripts/blender-cli.sh -b -P apps/game/scripts/blender-peak-fell-tree.py -- \\
    [--in PATH] [--out PATH] [--cut-frac 0.12]

Defaults:
  --in  apps/game/public/models/nature/tree_oak_fall.glb
  --out apps/game/public/models/destruction/oak_fell.glb
"""
from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector

REPO = Path(__file__).resolve().parents[3]
DEFAULT_IN = REPO / "apps/game/public/models/nature/tree_oak_fall.glb"
DEFAULT_OUT = REPO / "apps/game/public/models/destruction/oak_fell.glb"
WOOD_MAT = "woodBirch"
LEAF_MAT = "leafsFall"
CUT_FRAC = 0.12
NODE_ORDER = ("stump", "log", "canopy")


def parse_args() -> argparse.Namespace:
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1 :]
    else:
        argv = []
    p = argparse.ArgumentParser(description="Peak oak fell chunk export")
    p.add_argument("--in", dest="inp", type=Path, default=DEFAULT_IN)
    p.add_argument("--out", dest="out", type=Path, default=DEFAULT_OUT)
    p.add_argument("--cut-frac", type=float, default=CUT_FRAC)
    return p.parse_args(argv)


def ensure_object_mode() -> None:
    if bpy.context.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")


def clear_scene() -> None:
    ensure_object_mode()
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for block in (bpy.data.meshes, bpy.data.materials, bpy.data.images, bpy.data.armatures):
        for b in list(block):
            block.remove(b)


def activate(*obs: bpy.types.Object) -> None:
    bpy.ops.object.select_all(action="DESELECT")
    for ob in obs:
        if ob is not None:
            ob.select_set(True)
    bpy.context.view_layer.objects.active = obs[-1]


def tri_count(me: bpy.types.Mesh) -> int:
    return sum(len(p.vertices) - 2 for p in me.polygons)


def world_bbox(ob: bpy.types.Object) -> tuple[Vector, Vector]:
    corners = [ob.matrix_world @ Vector(c) for c in ob.bound_box]
    xs = [c.x for c in corners]
    ys = [c.y for c in corners]
    zs = [c.z for c in corners]
    return Vector((min(xs), min(ys), min(zs))), Vector((max(xs), max(ys), max(zs)))


def mesh_world_bbox(*obs: bpy.types.Object) -> tuple[Vector, Vector]:
    mins = Vector((1e9, 1e9, 1e9))
    maxs = Vector((-1e9, -1e9, -1e9))
    for ob in obs:
        if ob is None or ob.type != "MESH":
            continue
        for v in ob.data.vertices:
            w = ob.matrix_world @ v.co
            mins.x = min(mins.x, w.x)
            mins.y = min(mins.y, w.y)
            mins.z = min(mins.z, w.z)
            maxs.x = max(maxs.x, w.x)
            maxs.y = max(maxs.y, w.y)
            maxs.z = max(maxs.z, w.z)
    return mins, maxs


def rename_materials(ob: bpy.types.Object) -> None:
    """Map imported mat names onto woodBirch / leafsFall (deterministic)."""
    for slot in ob.material_slots:
        mat = slot.material
        if mat is None:
            continue
        n = mat.name
        low = n.lower()
        if "leaf" in low:
            mat.name = LEAF_MAT
        elif "wood" in low or "birch" in low or "bark" in low:
            mat.name = WOOD_MAT


def find_mat(ob: bpy.types.Object, name: str) -> bpy.types.Material | None:
    for slot in ob.material_slots:
        if slot.material and slot.material.name == name:
            return slot.material
    return None


def import_tree(path: Path) -> bpy.types.Object:
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(path.resolve()), merge_vertices=True)
    new = [o for o in bpy.data.objects if o not in before]
    meshes = [o for o in new if o.type == "MESH"]
    if not meshes:
        raise RuntimeError(f"no mesh in {path}")
    for m in meshes:
        mw = m.matrix_world.copy()
        m.parent = None
        m.matrix_world = mw
    for o in new:
        if o.type != "MESH":
            bpy.data.objects.remove(o, do_unlink=True)
    activate(*meshes)
    if len(meshes) > 1:
        bpy.ops.object.join()
    body = bpy.context.view_layer.objects.active
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    body.name = "tree_intact"
    rename_materials(body)
    return body


def separate_by_material(body: bpy.types.Object) -> dict[str, bpy.types.Object]:
    """Split into wood + leaf mesh objects keyed by material name."""
    activate(body)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.separate(type="MATERIAL")
    bpy.ops.object.mode_set(mode="OBJECT")

    out: dict[str, bpy.types.Object] = {}
    for ob in list(bpy.data.objects):
        if ob.type != "MESH":
            continue
        mats = [s.material.name for s in ob.material_slots if s.material]
        if not mats:
            continue
        # Prefer leaf if present (single-mat pieces after separate).
        key = LEAF_MAT if LEAF_MAT in mats else (WOOD_MAT if WOOD_MAT in mats else mats[0])
        if key in out:
            # Join duplicates of same material (deterministic: keep first name).
            activate(out[key], ob)
            bpy.ops.object.join()
            out[key] = bpy.context.view_layer.objects.active
        else:
            out[key] = ob
    if WOOD_MAT not in out:
        raise RuntimeError(f"missing {WOOD_MAT} after material separate; got {list(out)}")
    if LEAF_MAT not in out:
        raise RuntimeError(f"missing {LEAF_MAT} after material separate; got {list(out)}")
    return out


def duplicate_object(ob: bpy.types.Object, name: str) -> bpy.types.Object:
    activate(ob)
    bpy.ops.object.duplicate()
    dup = bpy.context.view_layer.objects.active
    dup.name = name
    dup.data.name = name
    return dup


def ensure_wood_slot(ob: bpy.types.Object, wood: bpy.types.Material) -> int:
    for i, slot in enumerate(ob.material_slots):
        if slot.material and slot.material.name == WOOD_MAT:
            return i
    if not ob.material_slots:
        ob.data.materials.append(wood)
        return 0
    # Prefer empty slot, else append.
    for i, slot in enumerate(ob.material_slots):
        if slot.material is None:
            slot.material = wood
            return i
    ob.data.materials.append(wood)
    return len(ob.material_slots) - 1


def bisect_keep(
    ob: bpy.types.Object,
    cut_z: float,
    *,
    keep_below: bool,
    wood: bpy.types.Material,
) -> None:
    """Plane bisect + fill. keep_below=True → stump; False → log."""
    activate(ob)
    wood_idx = ensure_wood_slot(ob, wood)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    # plane_no +Z: clear_outer removes above; clear_inner removes below.
    bpy.ops.mesh.bisect(
        plane_co=(0.0, 0.0, cut_z),
        plane_no=(0.0, 0.0, 1.0),
        clear_inner=not keep_below,
        clear_outer=keep_below,
        use_fill=True,
        threshold=1e-5,
    )
    bpy.ops.object.mode_set(mode="OBJECT")

    # Assign woodBirch to any face whose verts all sit on the cut plane (the cap).
    me = ob.data
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.faces.ensure_lookup_table()
    for face in bm.faces:
        zs = [v.co.z for v in face.verts]
        if max(zs) - min(zs) < 1e-4 and abs(sum(zs) / len(zs) - cut_z) < 1e-3:
            face.material_index = wood_idx
    bm.to_mesh(me)
    bm.free()
    me.update()


def set_origin_world(ob: bpy.types.Object, world_pt: Vector) -> None:
    """Move object origin to world_pt without shifting mesh in world space."""
    ensure_object_mode()
    mw = ob.matrix_world.copy()
    local = mw.inverted() @ world_pt
    me = ob.data
    for v in me.vertices:
        v.co -= local
    me.update()
    ob.location = world_pt
    bpy.context.view_layer.update()


def cut_centre_from_wood(wood_ob: bpy.types.Object, cut_z: float) -> Vector:
    """XZ from wood AABB centre; Z = cut plane (deterministic)."""
    mins, maxs = mesh_world_bbox(wood_ob)
    return Vector(((mins.x + maxs.x) * 0.5, (mins.y + maxs.y) * 0.5, cut_z))


def export_glb(path: Path, *obs: bpy.types.Object) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    # Stable export order: select in NODE_ORDER.
    bpy.ops.object.select_all(action="DESELECT")
    for name in NODE_ORDER:
        ob = next(o for o in obs if o.name == name)
        ob.select_set(True)
    bpy.context.view_layer.objects.active = next(o for o in obs if o.name == NODE_ORDER[0])
    # Clear parents; keep world transforms.
    for ob in obs:
        mw = ob.matrix_world.copy()
        ob.parent = None
        ob.matrix_world = mw
    bpy.ops.export_scene.gltf(
        filepath=str(path.resolve()),
        export_format="GLB",
        use_selection=True,
        export_apply=False,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_image_format="AUTO",
        export_yup=True,
    )


def run() -> None:
    args = parse_args()
    inp = args.inp.resolve()
    out = args.out.resolve()
    cut_frac = float(args.cut_frac)
    if not inp.is_file():
        print(f"missing input: {inp}", file=sys.stderr)
        sys.exit(1)

    clear_scene()
    intact = import_tree(inp)
    intact_tris = tri_count(intact.data)
    intact_min, intact_max = mesh_world_bbox(intact)
    intact_size = intact_max - intact_min
    z0 = intact_min.z
    height = intact_size.z
    cut_z = z0 + cut_frac * height
    print("intact_tris", intact_tris)
    print("intact_bbox_min", tuple(intact_min))
    print("intact_bbox_max", tuple(intact_max))
    print("cut_z", cut_z, "cut_frac", cut_frac, "height", height)

    parts = separate_by_material(intact)
    wood = parts[WOOD_MAT]
    leaf = parts[LEAF_MAT]
    wood_mat = find_mat(wood, WOOD_MAT)
    if wood_mat is None:
        raise RuntimeError("wood material missing on wood mesh")

    hinge = cut_centre_from_wood(wood, cut_z)
    print("hinge", tuple(hinge))

    stump = duplicate_object(wood, "stump")
    log = duplicate_object(wood, "log")
    # Remove original wood (duplicates remain).
    bpy.data.objects.remove(wood, do_unlink=True)

    bisect_keep(stump, cut_z, keep_below=True, wood=wood_mat)
    bisect_keep(log, cut_z, keep_below=False, wood=wood_mat)

    leaf.name = "canopy"
    leaf.data.name = "canopy"

    # Stump origin stays at world origin (base). Log + canopy hinge at cut centre.
    stump.location = (0.0, 0.0, 0.0)
    set_origin_world(log, hinge)
    set_origin_world(leaf, hinge)

    # Drop any leftover empties / extras.
    keep = {stump, log, leaf}
    for ob in list(bpy.data.objects):
        if ob not in keep:
            bpy.data.objects.remove(ob, do_unlink=True)

    # Re-assert material names after bisect/export prep.
    for ob in (stump, log, leaf):
        rename_materials(ob)

    chunk_tris = {ob.name: tri_count(ob.data) for ob in (stump, log, leaf)}
    total_tris = sum(chunk_tris.values())
    ratio = total_tris / max(intact_tris, 1)

    # Assembled bounds: evaluate world positions (log/canopy at hinge).
    asm_min, asm_max = mesh_world_bbox(stump, log, leaf)
    asm_size = asm_max - asm_min
    size_err = [
        abs(asm_size[i] - intact_size[i]) / max(intact_size[i], 1e-6) for i in range(3)
    ]
    print("chunk_tris", chunk_tris)
    print("total_tris", total_tris, "ratio", round(ratio, 4))
    print("assembled_bbox_min", tuple(asm_min))
    print("assembled_bbox_max", tuple(asm_max))
    print("size_err_frac", [round(e, 5) for e in size_err])

    if ratio > 1.5 + 1e-6:
        print("TRI_BUDGET_FAIL", ratio, file=sys.stderr)
        sys.exit(2)
    if any(e > 0.02 + 1e-6 for e in size_err):
        print("BOUNDS_FAIL", size_err, file=sys.stderr)
        sys.exit(2)

    # halfExtents / localPosition for orchestrator (native glTF Y-up after export:
    # report Blender Z-up now; smoke script re-checks after load).
    for ob in (stump, log, leaf):
        mins, maxs = mesh_world_bbox(ob)
        size = maxs - mins
        center = (mins + maxs) * 0.5
        half = size * 0.5
        print(
            f"chunk_def {ob.name}",
            "halfExtents",
            (round(half.x, 5), round(half.z, 5), round(half.y, 5)),  # hint Y-up remap
            "localPosition_blender",
            (round(ob.location.x, 5), round(ob.location.y, 5), round(ob.location.z, 5)),
            "world_center",
            (round(center.x, 5), round(center.y, 5), round(center.z, 5)),
        )

    export_glb(out, stump, log, leaf)
    print("exported", out)


if __name__ == "__main__":
    run()
