"""
Revenge spirit armor, built locally (no generator). See docs/design/spirit-of-revenge-art-pass.md.

Method (no bone heat, no retarget):
  1. Shell: copies of the Barbarian's own skinned body parts (body, head, arms, legs),
     thickened outward with Solidify. The copies inherit the KayKit Rig_Medium weights.
     Bear hat is left out; the helmet plate replaces it.
  2. Plates (mirror-symmetric about X=0): centre plates are conformed, then cut to x>=0 and
     mirrored (exact pairs). Left plates (_l) are conformed once and mirrored to _r. Rigid armor pieces (helmet, crest, nasal, pauldrons, forearm guards, cuirass,
     rib bands, belt, thigh skirts, eyes). Each plate has one vertex group with weight 1.0
     on one Rig_Medium bone, so it moves rigidly with that bone. Helmet, pauldrons and eyes
     are sized from the head/arm shell bounds and bypass Shrinkwrap.
  3. Budget: if the total passes the target, the shell (not the plates) is decimated.
  4. Join shell + plates into ONE mesh (Armature -> Rig_Medium, 3 materials), export one
     skinned GLB at the Barbarian's bind scale (meters). Runtime scales it.

Run (from the repo root):
  apps/game/scripts/blender-cli.sh -b --factory-startup --python apps/game/scripts/spirit/script.py

Env (all optional):
  SPIRIT_SOURCE        Barbarian.glb path
  SPIRIT_OUT           output .glb (default: apps/game/scripts/spirit/out/spirit.glb)
  SPIRIT_BLEND         optional .blend to save
  SPIRIT_TARGET_TRIS   total triangle target (default 7000)

Exit 2 = a QA gate failed; nothing is written.
Design intent comes from ref/spirit.jpeg (read by people, not by Blender).
"""
from __future__ import annotations

import os
import sys

import bmesh
import bpy
from mathutils import Vector
from mathutils.kdtree import KDTree

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", "..", "..", ".."))
SOURCE = os.environ.get(
    "SPIRIT_SOURCE",
    os.path.join(REPO, "apps/game/public/models/characters/Barbarian.glb"),
)
OUT = os.environ.get("SPIRIT_OUT", os.path.join(HERE, "out", "spirit.glb"))
OUT_BLEND = os.environ.get("SPIRIT_BLEND", "")
TARGET_TRIS = int(os.environ.get("SPIRIT_TARGET_TRIS", "7000"))

SHELL_PARTS = (
    "Barbarian_Body",
    "Barbarian_Head",
    "Barbarian_ArmLeft",
    "Barbarian_ArmRight",
    "Barbarian_LegLeft",
    "Barbarian_LegRight",
)
SHELL_THICKNESS = 0.02  # metres; armor layer over the body
WELD_DIST = 0.0001  # metres; merges glTF seam duplicates (pipeline step 1)
PLATE_OFFSET = 0.06  # metres; plates stand proud of the shell (SHELL_THICKNESS)
FRONT_PUSH = 0.8  # metres; plates start this far in front (-Y) so they wrap the front surface
IRON = (0.0576, 0.0645, 0.0685)  # linear approx of #3a3f44
MAROON = (0.0995, 0.0116, 0.0137)  # linear approx of #5a1a1f
EYES = (1.0, 0.55, 0.08)  # glowing amber, also set as emission
# Plates placed from shell bounds, not shrinkwrapped (the Barbarian head/arm are too small to wrap).
BYPASS_CONFORM = {"spirit_helmet", "spirit_crest", "spirit_nasal",
                  "spirit_pauldron_l", "spirit_eye_l"}
MIRROR_TOL = 1e-4  # metres; QA: every plate vertex must have an x-mirror partner this close
SHELL_MIRROR_TOL = 1e-3  # metres; QA: shell (all vertices) max x-mirror gap
UNMIRRORED_MAX = 50  # QA: joined mesh unique verts (3 dp) with no x-mirror partner


def fail(msg: str) -> None:
    print(f"SPIRIT FAIL: {msg}")
    sys.exit(2)


def tri_count(obj) -> int:
    return sum(max(0, len(p.vertices) - 2) for p in obj.data.polygons)


def bbox_size(obj) -> Vector:
    return Vector(obj.dimensions)


def set_material(obj, rgb: tuple[float, float, float], name: str, glow: bool = False) -> None:
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf is not None:
        bsdf.inputs["Base Color"].default_value = (*rgb, 1.0)
        if glow:
            bsdf.inputs["Emission Color"].default_value = (*rgb, 1.0)
            bsdf.inputs["Emission Strength"].default_value = 4.0
    obj.data.materials.clear()
    obj.data.materials.append(mat)


def apply_first(obj, mod_name: str) -> None:
    """Move a modifier to the top of the stack and apply it (keeps Armature below)."""
    bpy.context.view_layer.objects.active = obj
    idx = next(i for i, m in enumerate(obj.modifiers) if m.name == mod_name)
    if idx:
        bpy.ops.object.modifier_move_to_index(modifier=mod_name, index=0)
    bpy.ops.object.modifier_apply(modifier=mod_name)


def recalc_outward(obj) -> None:
    """Weld glTF seam duplicates, then make normals point outward before Solidify.

    Without the weld, Solidify sees every seam as an open edge and extrudes spikes.
    """
    import bmesh

    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=WELD_DIST)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.normal_update()
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()


def bone_world_head(arm, name: str) -> Vector:
    bone = arm.data.bones.get(name)
    if bone is None:
        fail(f"rig has no bone {name!r}")
    return arm.matrix_world @ bone.head_local


def world_bounds(obj) -> tuple[Vector, Vector]:
    pts = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
    lo = Vector(tuple(min(p[i] for p in pts) for i in range(3)))
    hi = Vector(tuple(max(p[i] for p in pts) for i in range(3)))
    return lo, hi


def conform_target(name: str) -> str:
    """Which shell part a plate sits on (the Barbarian torso is wider than a hand-placed plate)."""
    if name.startswith("spirit_forearm_"):
        return "spirit_shell_Arm" + ("Left" if name.endswith("_l") else "Right")
    if name.startswith("spirit_skirt_"):
        return "spirit_shell_Leg" + ("Left" if name.endswith("_l") else "Right")
    return "spirit_shell_Body"


def push_dir() -> Vector:
    """Start each plate in front of the part it sits on (figure faces -Y), so nearest-surface lands on the front."""
    return Vector((0, -FRONT_PUSH, 0))


def conform(obj, target_name: str, push: Vector) -> None:
    """Shrinkwrap the plate onto the shell surface, pushed out by PLATE_OFFSET, then bake it."""
    target = bpy.data.objects.get(target_name)
    if target is None:
        fail(f"conform target {target_name!r} missing")
    # Nearest-surface from a point inside the body can land on the far side; start outside.
    obj.location += push
    mod = obj.modifiers.new("Conform", "SHRINKWRAP")
    mod.target = target
    mod.wrap_method = "NEAREST_SURFACEPOINT"
    mod.offset = PLATE_OFFSET
    apply_first(obj, "Conform")


def dome_mesh(name: str, loc: Vector) -> bpy.types.Object:
    """Upper hemisphere of radius 1 with its rim on z=0 (scale it to size the dome)."""
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=16, v_segments=8, radius=1.0)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < -1e-6], context="VERTS")
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.location = loc
    return obj


def mirror_x(obj) -> None:
    """Apply an X=0 mirror to obj: original + mirror copy, seam merged, groups .l<->.r swapped.

    use_mirror_vertex_groups gives the copy the flipped bone weights (upperarm.l -> upperarm.r).
    Applied to the mesh, so the copy is stored, not re-evaluated.
    """
    bpy.context.view_layer.objects.active = obj
    mod = obj.modifiers.new("Mirror", "MIRROR")
    mod.use_axis[0] = True
    mod.use_clip = True
    mod.use_mirror_merge = True
    mod.merge_threshold = 1e-5
    mod.use_mirror_vertex_groups = True
    apply_first(obj, "Mirror")


def symmetrise_centre(obj) -> None:
    """Keep the +X half of a centre part, then mirror it across X=0 (exact pairs, seam shared).

    Conform is per-vertex and the source is asymmetric, so a centre part is only symmetric
    after this step. Used for plates (after conform) and the shell Body/Head (before Solidify).
    """
    if abs(obj.location.x) > 1e-9:
        fail(f"{obj.name}: centre part must be built at x=0 (got {obj.location.x})")
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
    bmesh.ops.bisect_plane(bm, geom=geom, dist=1e-7, plane_co=(0.0, 0.0, 0.0),
                           plane_no=(1.0, 0.0, 0.0), clear_inner=True)
    for v in bm.verts:
        if abs(v.co.x) < 1e-6:
            v.co.x = 0.0
    if any(v.co.x < 0.0 for v in bm.verts):
        fail(f"{obj.name}: half cut kept the wrong side")
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()
    mirror_x(obj)


def shell_mirror_gap(objs) -> float:
    """Worst x-mirror gap over all shell vertices together (metres). Shell QA gate."""
    pts = [o.matrix_world @ v.co for o in objs for v in o.data.vertices]
    kd = KDTree(len(pts))
    for i, p in enumerate(pts):
        kd.insert(p, i)
    kd.balance()
    return max((kd.find(Vector((-p.x, p.y, p.z)))[2] for p in pts), default=0.0)


def mirror_plate(src, name_r: str, bone_r: str):
    """Exact X-mirror of a left plate (already parented to the rig) as its right twin.

    Object basis is world space here (parent inverse = rig inverse), so negating the
    location and the mesh X mirrors the plate about the rig midline. Faces are reversed
    so normals stay outward; the single left bone group is renamed to the right bone.
    """
    dup = src.copy()
    dup.data = src.data.copy()
    dup.name = name_r
    bpy.context.collection.objects.link(dup)
    dup.location.x = -src.location.x
    bm = bmesh.new()
    bm.from_mesh(dup.data)
    for v in bm.verts:
        v.co.x = -v.co.x
    bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
    bm.to_mesh(dup.data)
    bm.free()
    dup.data.update()
    for g in dup.vertex_groups:
        if g.name.endswith(".l"):
            g.name = bone_r
    bpy.context.view_layer.update()  # matrix_world of the moved copy is read by the QA gate
    return dup


def mirror_gap(a, b) -> float:
    """Worst distance from each vertex's x-mirror of object a to the nearest vertex of object b (metres)."""
    kd = KDTree(len(b.data.vertices))
    for i, v in enumerate(b.data.vertices):
        kd.insert(b.matrix_world @ v.co, i)
    kd.balance()
    worst = 0.0
    for v in a.data.vertices:
        p = a.matrix_world @ v.co
        _, _, dist = kd.find(Vector((-p.x, p.y, p.z)))
        worst = max(worst, dist)
    return worst


def rigid_plate(arm, kind: str, name: str, bone: str, loc: Vector, scale, rot=(0.0, 0.0, 0.0),
                mat=(IRON, "SpiritIron"), centre: bool = False):
    """One rigid armor piece, weight 1.0 on one bone, parented to the rig.

    centre=True: the plate is symmetrised about X=0 after conform (see symmetrise_centre).
    """
    if kind == "dome":
        obj = dome_mesh(name, loc)
    else:
        if kind == "sphere":
            bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=8, radius=1.0, location=loc)
        elif kind == "cylinder":
            bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=1.0, depth=1.0, location=loc)
        else:
            bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc)
        obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    obj.rotation_euler = rot
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    if name not in BYPASS_CONFORM:
        conform(obj, conform_target(name), push_dir())
    if centre:
        symmetrise_centre(obj)
    vg = obj.vertex_groups.new(name=bone)
    vg.add(list(range(len(obj.data.vertices))), 1.0, "REPLACE")
    mod = obj.modifiers.new("Armature", "ARMATURE")
    mod.object = arm
    obj.parent = arm
    obj.matrix_parent_inverse = arm.matrix_world.inverted()
    set_material(obj, mat[0], mat[1], glow=(mat[1] == "SpiritEyes"))
    return obj


def build_shell(arm) -> list:
    """Body and Head: symmetric about X=0 (half + mirror). ArmLeft and LegLeft: left only, mirrored
    to the right after decimate (mirror_limbs), so the right limb is an exact twin of the left."""
    shell = []
    for part in SHELL_PARTS:
        if part.endswith("Right"):
            continue  # made by mirroring the Left part later
        src = bpy.data.objects.get(part)
        if src is None:
            fail(f"source mesh {part!r} missing")
        new = src.copy()
        new.data = src.data.copy()
        new.name = part.replace("Barbarian_", "spirit_shell_")
        bpy.context.collection.objects.link(new)
        if len(new.vertex_groups) != len(src.vertex_groups) or not len(new.vertex_groups):
            fail(f"{part}: vertex groups did not carry over")
        if part.endswith("Body") or part.endswith("Head"):
            symmetrise_centre(new)
        before = bbox_size(new)
        recalc_outward(new)
        solid = new.modifiers.new("Solidify", "SOLIDIFY")
        solid.thickness = SHELL_THICKNESS
        solid.offset = 1.0
        apply_first(new, "Solidify")
        after = bbox_size(new)
        if not (after.x >= before.x - 1e-6 and after.y >= before.y - 1e-6 and after.z >= before.z - 1e-6):
            fail(f"{part}: shell shrank (normals may point inward)")
        set_material(new, MAROON, "SpiritMaroon")
        shell.append(new)
    return shell


def build_plates(arm) -> list:
    """Centre plates on x=0; left plates built once (conformed on the left shell) and mirrored to _r."""
    plates = []
    chest = bone_world_head(arm, "chest")
    spine = bone_world_head(arm, "spine")
    hips = bone_world_head(arm, "hips")
    ua_l = bone_world_head(arm, "upperarm.l")
    la_l = bone_world_head(arm, "lowerarm.l")
    ul_l = bone_world_head(arm, "upperleg.l")

    # Helmet: dome sized from the Barbarian_Head world bounds, rim 0.12 m under the top.
    # Centre x is exactly 0 and the width is the symmetric half-width of the head shell.
    hlo, hhi = world_bounds(bpy.data.objects["spirit_shell_Head"])
    hcy = (hlo.y + hhi.y) / 2
    half_w = max(abs(hlo.x), abs(hhi.x))
    rim_z = hhi.z - 0.12
    dome_rz = 0.38
    dome_ry = 0.45 * (hhi.y - hlo.y)
    dome_rx = 0.42 * (2 * half_w)
    plates.append(rigid_plate(arm, "dome", "spirit_helmet", "head",
                              Vector((0.0, hcy, rim_z)), (dome_rx, dome_ry, dome_rz), centre=True))
    dome_top = rim_z + dome_rz
    # Nasal guard down the front of the dome, tall crest above it.
    plates.append(rigid_plate(arm, "cube", "spirit_nasal", "head",
                              Vector((0.0, hcy - dome_ry - 0.02, rim_z - 0.1)), (0.025, 0.03, 0.12),
                              centre=True))
    plates.append(rigid_plate(arm, "cube", "spirit_crest", "head",
                              Vector((0.0, hcy, dome_top + 0.1)), (0.03, 0.16, 0.2), centre=True))

    # Left-side plates: built once at +X, then mirrored to _r (exact twin, right bone).
    # Glowing eye on the front of the head (-Y), just under the helmet rim.
    eye_l = rigid_plate(arm, "sphere", "spirit_eye_l", "head",
                        Vector((0.17, hlo.y - 0.005, rim_z - 0.15)),
                        (0.035, 0.035, 0.035), mat=(EYES, "SpiritEyes"))
    plates.append(eye_l)
    plates.append(mirror_plate(eye_l, "spirit_eye_r", "head"))

    # Pauldron: dome over the left shoulder joint, sized from the upper-arm shell bounds.
    alo, ahi = world_bounds(bpy.data.objects["spirit_shell_ArmLeft"])
    rxy = 0.65 * max(ahi.y - alo.y, ahi.z - alo.z)
    rz = 0.12
    top = ahi.z + 0.06  # above the arm shell, outside the torso shell
    pauldron_l = rigid_plate(arm, "dome", "spirit_pauldron_l", "upperarm.l",
                             Vector((ua_l.x + 0.12, ua_l.y, top - rz)), (rxy * 1.1, rxy, rz))
    plates.append(pauldron_l)
    plates.append(mirror_plate(pauldron_l, "spirit_pauldron_r", "upperarm.r"))

    # Forearm guard, left, then mirrored.
    forearm_l = rigid_plate(arm, "cube", "spirit_forearm_l", "lowerarm.l",
                            la_l + Vector((0.13, 0, 0)), (0.15, 0.11, 0.11))
    plates.append(forearm_l)
    plates.append(mirror_plate(forearm_l, "spirit_forearm_r", "lowerarm.r"))

    # Cuirass and rib bands on the spine (centre, x=0).
    plates.append(rigid_plate(arm, "cube", "spirit_cuirass", "chest",
                              Vector((0.0, chest.y, chest.z + 0.06)), (0.2, 0.15, 0.17), centre=True))
    for i, z in enumerate((0.70, 0.78, 0.86)):
        plates.append(rigid_plate(arm, "cylinder", f"spirit_rib_{i}", "spine",
                                  Vector((0.0, spine.y, z)), (0.2, 0.16, 0.012), centre=True))

    # Belt (centre) and thigh skirt, left, then mirrored.
    plates.append(rigid_plate(arm, "cylinder", "spirit_belt", "hips",
                              Vector((0.0, hips.y, hips.z + 0.03)), (0.19, 0.15, 0.05), centre=True))
    skirt_l = rigid_plate(arm, "cube", "spirit_skirt_l", "upperleg.l",
                          Vector((ul_l.x, ul_l.y, 0.48)), (0.13, 0.1, 0.16))
    plates.append(skirt_l)
    plates.append(mirror_plate(skirt_l, "spirit_skirt_r", "upperleg.r"))
    return plates


def check_plate_mirror(plates) -> None:
    """QA gate, per plate, before join. Centre plates must mirror onto themselves; each left plate
    (_l) must mirror exactly onto its right twin (_r), both ways. Exit 2 on any gap over MIRROR_TOL."""
    by_name = {p.name: p for p in plates}
    worst_all = 0.0
    checked = 0
    for p in plates:
        if p.name.endswith("_r"):
            continue  # checked through its left twin below
        if p.name.endswith("_l"):
            twin = by_name.get(p.name[:-2] + "_r")
            if twin is None:
                fail(f"{p.name}: no right twin")
            gap = max(mirror_gap(p, twin), mirror_gap(twin, p))
            label = f"{p.name}<->{twin.name}"
        else:
            gap = mirror_gap(p, p)
            label = p.name
        worst_all = max(worst_all, gap)
        checked += 1
        if gap > MIRROR_TOL:
            fail(f"{label}: mirror gap {gap:.6f} m > {MIRROR_TOL} m")
    print(f"SPIRIT mirror gate ok: {checked} plate groups ({len(plates)} plates), "
          f"max mismatch {worst_all:.2e} m")


def unmirrored_count(obj) -> int:
    """Same metric as the lead's probe: unique verts rounded to 3 dp, with no x-mirror partner."""
    keys = set((round(v.x, 3), round(v.y, 3), round(v.z, 3))
               for v in (obj.matrix_world @ w.co for w in obj.data.vertices))
    return sum(1 for (x, y, z) in keys if (round(-x, 3), y, z) not in keys)


def join_all(objs, arm):
    """Join shell + plates into one mesh that keeps the Armature modifier and Rig_Medium groups."""
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    base = objs[0]  # shell Body keeps the copied Armature modifier
    bpy.context.view_layer.objects.active = base
    bpy.ops.object.join()
    spirit = bpy.context.view_layer.objects.active
    spirit.name = spirit.data.name = "spirit"
    arm_mod = next((m for m in spirit.modifiers if m.type == "ARMATURE"), None)
    if arm_mod is None:
        fail("joined mesh has no Armature modifier")
    arm_mod.object = arm
    spirit.parent = arm
    spirit.matrix_parent_inverse = arm.matrix_world.inverted()
    names = {g.name: g.index for g in spirit.vertex_groups}
    for bone in ("head", "chest", "spine", "hips", "upperarm.l", "upperarm.r", "lowerarm.l",
                 "lowerarm.r", "upperleg.l", "upperleg.r"):
        if bone not in names:
            fail(f"vertex group {bone!r} lost in join")
    bound = sum(1 for v in spirit.data.vertices for g in v.groups if g.weight > 0.5 and g.group == names["head"])
    print(f"SPIRIT groups: {len(names)} (Rig_Medium), head-bound verts={bound}, "
          f"materials={[s.material.name for s in spirit.material_slots]}, "
          f"modifiers={[m.type for m in spirit.modifiers]}")
    return spirit


def export_selection(objs, arm) -> None:
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    arm.select_set(True)
    bpy.context.view_layer.objects.active = arm
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=OUT,
        export_format="GLB",
        use_selection=True,
        export_apply=False,
        export_animations=False,
        export_skins=True,
        export_materials="EXPORT",
    )


def main() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=SOURCE)
    arm = next((o for o in bpy.data.objects if o.type == "ARMATURE"), None)
    if arm is None:
        fail("no armature in source")
    if arm.name != "Rig_Medium":
        print(f"note: armature is {arm.name!r}, expected Rig_Medium")

    shell = build_shell(arm)
    # Shell parts came from the source with their modifiers; drop anything left over.
    for part in SHELL_PARTS:
        src = bpy.data.objects.get(part)
        if src is not None:
            bpy.data.objects.remove(src, do_unlink=True)
    plates = build_plates(arm)
    # Drop every other source mesh (bear hat, Icosphere helper, ...) so only shell + plates export.
    keep = set(shell + plates)
    for o in list(bpy.data.objects):
        if o.type == "MESH" and o not in keep:
            bpy.data.objects.remove(o, do_unlink=True)

    check_plate_mirror(plates)

    # Limbs are Left-only until here: decimate the half, then mirror (right = exact twin of left).
    limbs = [o for o in shell if o.name.endswith("Left")]
    plate_tris = sum(tri_count(o) for o in plates)
    shell_tris = sum(tri_count(o) for o in shell if o not in limbs) + 2 * sum(tri_count(o) for o in limbs)
    total = shell_tris + plate_tris
    if total > TARGET_TRIS:
        ratio = max(0.2, (TARGET_TRIS - plate_tris) / max(1, shell_tris))
        for o in shell:
            bpy.context.view_layer.objects.active = o
            dec = o.modifiers.new("Decimate", "DECIMATE")
            dec.ratio = ratio
            if o not in limbs:
                dec.use_symmetry = True  # centre parts stay symmetric through the collapse
                dec.symmetry_axis = "X"
            apply_first(o, "Decimate")
    for o in limbs:
        mirror_x(o)
        recalc_outward(o)
        o.name = o.name.replace("ArmLeft", "Arms").replace("LegLeft", "Legs")
    shell_tris = sum(tri_count(o) for o in shell)
    total = shell_tris + plate_tris
    print(f"SPIRIT tris: shell={shell_tris} plates={plate_tris} total={total} target={TARGET_TRIS}")
    if total > TARGET_TRIS:
        fail(f"total {total} still over target {TARGET_TRIS}")

    for p in plates:
        if not p.vertex_groups or not any(m.type == "ARMATURE" for m in p.modifiers):
            fail(f"{p.name}: missing rig binding")

    gap = shell_mirror_gap(shell)
    print(f"SPIRIT shell max mirror gap: {gap:.2e} m (gate < {SHELL_MIRROR_TOL} m)")
    if gap >= SHELL_MIRROR_TOL:
        fail(f"shell mirror gap {gap:.6f} m >= {SHELL_MIRROR_TOL} m")

    spirit = join_all(shell + plates, arm)
    unmirrored = unmirrored_count(spirit)
    print(f"SPIRIT tris joined: {tri_count(spirit)} verts={len(spirit.data.vertices)}")
    print(f"SPIRIT joined unmirrored (3dp): {unmirrored} (gate < {UNMIRRORED_MAX})")
    if unmirrored >= UNMIRRORED_MAX:
        fail(f"joined unmirrored {unmirrored} >= {UNMIRRORED_MAX}")
    export_selection([spirit], arm)
    if OUT_BLEND:
        bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)
    if not os.path.exists(OUT) or os.path.getsize(OUT) == 0:
        fail("GLB was not written")
    print(f"SPIRIT ok: {OUT} ({os.path.getsize(OUT)} bytes), meshes=1")


main()
