"""
Bind a cleaned character mesh to the KayKit Barbarian Rig_Medium armature (bone heat).
Fits the MESH to the armature (uniform scale + A→T arm pose); the armature stays KayKit.
Fails (exit 2, no export) when overlap or weight QA gates break.
See docs/art/kozak-model-process.md.
Env:
  PEAK_RIG_MESH_GLB — cleaned, unskinned character glb
  PEAK_RIG_SOURCE — Barbarian.glb path
  PEAK_RIG_OUTPUT — output .glb
  PEAK_RIG_BLEND — optional work .blend saved after a passing bind
"""
from __future__ import annotations

import os
import sys

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

MESH_GLB = os.environ.get("PEAK_RIG_MESH_GLB", "")
RIG_GLB = os.environ.get("PEAK_RIG_SOURCE", "")
OUT_GLB = os.environ.get("PEAK_RIG_OUTPUT", "")
OUT_BLEND = os.environ.get("PEAK_RIG_BLEND", "")

LANDMARK_BONES = ("hips", "head", "upperleg.l", "upperleg.r", "foot.l", "foot.r", "upperarm.l", "upperarm.r")
# Bone heat leaves verts with no deform weight; the glTF exporter parks them on `neutral_bone`.
MAX_UNWEIGHTED_FRACTION = 0.01
MIN_DOMINANT_VERTS = 15
VOXEL_SIZE = 0.015
REQUIRED_CHAINS = {
    "leg.l": ("upperleg.l", "lowerleg.l", "foot.l", "toes.l"),
    "leg.r": ("upperleg.r", "lowerleg.r", "foot.r", "toes.r"),
    "arm.l": ("upperarm.l", "lowerarm.l", "wrist.l", "hand.l", "handslot.l"),
    "arm.r": ("upperarm.r", "lowerarm.r", "wrist.r", "hand.r", "handslot.r"),
    "spine": ("hips", "spine", "chest"),
    "head": ("head",),
}


def fail(msg: str) -> None:
    print("RIG_GATE_FAIL", msg, file=sys.stderr)
    sys.exit(2)


def clear_scene() -> None:
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)


def find_armature() -> bpy.types.Object:
    for ob in bpy.data.objects:
        if ob.type == "ARMATURE":
            return ob
    raise RuntimeError("no armature after rig import")


def activate(*obs: bpy.types.Object) -> None:
    bpy.ops.object.select_all(action="DESELECT")
    for ob in obs:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = obs[-1]


def import_body() -> bpy.types.Object:
    before = set(bpy.data.objects)
    # glTF splits verts at color/normal seams; bone heat fails on that face soup.
    bpy.ops.import_scene.gltf(filepath=os.path.abspath(MESH_GLB), merge_vertices=True)
    new = [o for o in bpy.data.objects if o not in before]
    meshes = [o for o in new if o.type == "MESH"]
    if not meshes:
        raise RuntimeError("no mesh in PEAK_RIG_MESH_GLB")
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
    body.name = "KozakBody"
    return body


def neck_z(coords: list[Vector], height: float) -> float:
    """Narrowest slice in the upper-body band = neck."""
    best_z, best_w = 0.0, float("inf")
    step = height * 0.02
    z = height * 0.55
    while z < height * 0.75:
        band = [abs(c.x) for c in coords if z <= c.z < z + step]
        if len(band) >= 4 and max(band) < best_w:
            best_w, best_z = max(band), z + step / 2
        z += step
    return best_z


def fit_mesh(body: bpy.types.Object, joints: dict[str, Vector]) -> float:
    """Feet on Z=0, centered XY, uniform scale so the neck lands on the head joint."""
    verts = body.data.vertices
    lo = Vector([min(v.co[i] for v in verts) for i in range(3)])
    hi = Vector([max(v.co[i] for v in verts) for i in range(3)])
    origin = Vector(((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, lo.z))
    for v in verts:
        v.co = v.co - origin
    raw_h = hi.z - lo.z
    neck = neck_z([v.co for v in verts], raw_h)
    scale = joints["head"].z / neck
    if not 0.6 <= scale <= 1.8:
        fail(f"fit scale {scale:.3f} out of range (neck {neck:.3f})")
    for v in verts:
        v.co = v.co * scale
    body.data.update()
    print(f"fit raw_height {raw_h:.3f} neck_z {neck:.3f} -> head joint {joints['head'].z:.3f} scale {scale:.3f}")
    return scale


def half_width_at(coords: list[Vector], z: float, band: float = 0.04) -> float:
    xs = [abs(c.x) for c in coords if abs(c.z - z) < band]
    return max(xs) if xs else 0.0


def proportion_report(body: bpy.types.Object, joints: dict[str, Vector]) -> None:
    coords = [v.co for v in body.data.vertices]
    lo = [min(c[i] for c in coords) for i in range(3)]
    hi = [max(c[i] for c in coords) for i in range(3)]
    print("bind_bbox min", [round(x, 3) for x in lo], "max", [round(x, 3) for x in hi])
    leg = joints["upperleg.l"]
    arm = joints["upperarm.l"]
    print(f"hip band half-width @z{leg.z:.3f} {half_width_at(coords, leg.z):.3f} vs upperleg x {leg.x:.3f}")
    print(f"shoulder band half-width @z{arm.z:.3f} {half_width_at(coords, arm.z):.3f} vs upperarm x {arm.x:.3f}")
    for name in LANDMARK_BONES:
        print(f"joint {name} z {joints[name].z:.3f}")


def overlap_gate(body: bpy.types.Object, joints: dict[str, Vector]) -> None:
    coords = [v.co for v in body.data.vertices]
    lo = Vector([min(c[i] for c in coords) for i in range(3)])
    hi = Vector([max(c[i] for c in coords) for i in range(3)])
    for name in ("hips", "upperleg.l", "upperleg.r"):
        p = joints[name]
        if not all(lo[i] <= p[i] <= hi[i] for i in range(3)):
            fail(f"mesh AABB misses {name} head {tuple(round(x, 3) for x in p)}")
    print("overlap_gate ok")


def keep_largest_island(ob: bpy.types.Object) -> None:
    """Stray voxel specks make the heat solve singular for every bone."""
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    seen: set[int] = set()
    islands: list[list[bmesh.types.BMVert]] = []
    for v in bm.verts:
        if v.index in seen:
            continue
        seen.add(v.index)
        stack, comp = [v], []
        while stack:
            x = stack.pop()
            comp.append(x)
            for e in x.link_edges:
                o = e.other_vert(x)
                if o.index not in seen:
                    seen.add(o.index)
                    stack.append(o)
        islands.append(comp)
    islands.sort(key=len, reverse=True)
    for comp in islands[1:]:
        bmesh.ops.delete(bm, geom=comp, context="VERTS")
    bm.to_mesh(ob.data)
    bm.free()
    print(f"proxy islands {len(islands)} kept {len(islands[0])} verts")


def heat_bind(body: bpy.types.Object, arm: bpy.types.Object) -> None:
    """Bone heat on a watertight voxel proxy (Meshy shells are open), then copy weights to body."""
    proxy = body.copy()
    proxy.data = body.data.copy()
    bpy.context.collection.objects.link(proxy)
    remesh = proxy.modifiers.new("voxel", "REMESH")
    remesh.mode = "VOXEL"
    remesh.voxel_size = VOXEL_SIZE
    activate(proxy)
    bpy.ops.object.modifier_apply(modifier=remesh.name)
    keep_largest_island(proxy)
    activate(proxy, arm)
    bpy.ops.object.parent_set(type="ARMATURE_AUTO")

    for g in proxy.vertex_groups:
        body.vertex_groups.new(name=g.name)
    xfer = body.modifiers.new("weights", "DATA_TRANSFER")
    xfer.object = proxy
    xfer.use_vert_data = True
    xfer.data_types_verts = {"VGROUP_WEIGHTS"}
    xfer.vert_mapping = "POLYINTERP_NEAREST"
    xfer.layers_vgroup_select_src = "ALL"
    xfer.layers_vgroup_select_dst = "NAME"
    activate(body)
    bpy.ops.object.modifier_apply(modifier=xfer.name)
    print(f"heat_bind proxy verts {len(proxy.data.vertices)} -> body {len(body.data.vertices)}")
    proxy_data = proxy.data
    bpy.data.objects.remove(proxy, do_unlink=True)
    bpy.data.meshes.remove(proxy_data)
    activate(body, arm)
    bpy.ops.object.parent_set(type="ARMATURE")


def pose_rigid(arm: bpy.types.Object, rotations: dict[str, Matrix]) -> None:
    """Rotate pose bones about their rest head in armature space (children follow)."""
    activate(arm)
    bpy.ops.object.mode_set(mode="POSE")
    for name, rot in rotations.items():
        pb = arm.pose.bones[name]
        head = pb.bone.head_local
        pb.matrix = Matrix.Translation(head) @ rot.to_4x4() @ Matrix.Translation(-head) @ pb.bone.matrix_local
        bpy.context.view_layer.update()
    bpy.ops.object.mode_set(mode="OBJECT")


def arms_to_t_pose(body: bpy.types.Object, arm: bpy.types.Object) -> None:
    """Hanging mesh arms → Rig_Medium T-pose via a throwaway A-pose copy of the armature."""
    coords = [v.co.copy() for v in body.data.vertices]
    rotations: dict[str, Matrix] = {}
    for side, sign in (("l", 1.0), ("r", -1.0)):
        bone = arm.data.bones[f"upperarm.{side}"]
        head = bone.head_local
        reach = max(sign * c.x for c in coords)
        hand = [c for c in coords if sign * c.x > reach * 0.85]
        hand_c = sum(hand, Vector()) / len(hand)
        rest_dir = (bone.tail_local - head).normalized()
        mesh_dir = (hand_c - head).normalized()
        drop = rest_dir.angle(mesh_dir)
        print(f"arm.{side} hand {tuple(round(x, 3) for x in hand_c)} drop {drop * 57.2958:.1f} deg")
        if drop < 0.35:
            continue
        rotations[bone.name] = rest_dir.rotation_difference(mesh_dir).to_matrix()
    if not rotations:
        print("arms already near T-pose")
        return

    aux = arm.copy()
    aux.data = arm.data.copy()
    bpy.context.collection.objects.link(aux)
    pose_rigid(aux, rotations)
    activate(aux)
    bpy.ops.object.mode_set(mode="POSE")
    bpy.ops.pose.armature_apply(selected=False)
    bpy.ops.object.mode_set(mode="OBJECT")

    heat_bind(body, aux)
    pose_rigid(aux, {n: r.transposed() for n, r in rotations.items()})

    activate(body)
    mod = next(m for m in body.modifiers if m.type == "ARMATURE")
    bpy.ops.object.modifier_apply(modifier=mod.name)
    mw = body.matrix_world.copy()
    body.parent = None
    body.matrix_world = mw
    body.vertex_groups.clear()
    aux_data = aux.data
    bpy.data.objects.remove(aux, do_unlink=True)
    bpy.data.armatures.remove(aux_data)
    print("arms_to_t_pose", sorted(rotations))


def weight_qa(body: bpy.types.Object, arm: bpy.types.Object) -> None:
    bones = {b.name for b in arm.data.bones if b.use_deform}
    names = {g.index: g.name for g in body.vertex_groups}
    dominant: dict[str, int] = {}
    unweighted = 0
    for v in body.data.vertices:
        ws = [(g.weight, names[g.group]) for g in v.groups if names.get(g.group) in bones and g.weight > 1e-4]
        if not ws:
            unweighted += 1
            continue
        top = max(ws)[1]
        dominant[top] = dominant.get(top, 0) + 1
    total = len(body.data.vertices)
    print("weight_hist", dict(sorted(dominant.items(), key=lambda kv: -kv[1])))
    print(f"unweighted (-> neutral_bone) {unweighted}/{total}")
    if unweighted > total * MAX_UNWEIGHTED_FRACTION:
        fail(f"{unweighted} verts without deform weight")
    for chain, members in REQUIRED_CHAINS.items():
        n = sum(dominant.get(m, 0) for m in members)
        print(f"chain {chain} {n}")
        if n < MIN_DOMINANT_VERTS:
            fail(f"chain {chain} only dominates {n} verts")


def smoke_pose(body: bpy.types.Object, arm: bpy.types.Object) -> None:
    rest = [v.co.copy() for v in body.data.vertices]
    for name in ("upperleg.l", "upperarm.l"):
        activate(arm)
        bpy.ops.object.mode_set(mode="POSE")
        pb = arm.pose.bones[name]
        pb.rotation_mode = "XYZ"
        pb.rotation_euler = Euler((0.6, 0.0, 0.3), "XYZ")
        bpy.ops.object.mode_set(mode="OBJECT")
        depsgraph = bpy.context.evaluated_depsgraph_get()
        evaluated = body.evaluated_get(depsgraph)
        moved = [rest[i] for i, v in enumerate(evaluated.to_mesh().vertices) if (v.co - rest[i]).length > 0.01]
        evaluated.to_mesh_clear()
        pb.rotation_euler = Euler((0.0, 0.0, 0.0), "XYZ")
        bpy.context.view_layer.update()
        if not moved:
            fail(f"posing {name} moved no verts")
        mean_x = sum(c.x for c in moved) / len(moved)
        print(f"smoke {name} moved {len(moved)} mean_x {mean_x:.3f} z {min(c.z for c in moved):.3f}..{max(c.z for c in moved):.3f}")
        if mean_x <= 0:
            fail(f"posing {name} moved the wrong side (mean_x {mean_x:.3f})")


def normalize_weights(body: bpy.types.Object) -> None:
    activate(body)
    bpy.ops.object.vertex_group_normalize_all(lock_active=False)
    bpy.ops.object.vertex_group_limit_total(limit=4)


def export_glb(path: str) -> None:
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=os.path.abspath(path),
        export_format="GLB",
        use_selection=False,
        export_apply=True,
        export_skins=True,
        export_animations=False,
    )
    print("rigged_export", path)


def run() -> None:
    if not (MESH_GLB and RIG_GLB and OUT_GLB):
        print("PEAK_RIG_MESH_GLB, PEAK_RIG_SOURCE, PEAK_RIG_OUTPUT required", file=sys.stderr)
        sys.exit(1)

    clear_scene()
    bpy.ops.import_scene.gltf(filepath=os.path.abspath(RIG_GLB))
    arm = find_armature()
    for ob in list(bpy.data.objects):
        if ob.type != "ARMATURE":
            bpy.data.objects.remove(ob, do_unlink=True)
    arm.name = "Rig_Medium"
    joints = {n: arm.matrix_world @ arm.data.bones[n].head_local for n in LANDMARK_BONES}

    body = import_body()
    fit_mesh(body, joints)
    arms_to_t_pose(body, arm)
    proportion_report(body, joints)
    overlap_gate(body, joints)

    heat_bind(body, arm)
    normalize_weights(body)
    weight_qa(body, arm)
    smoke_pose(body, arm)

    if OUT_BLEND:
        os.makedirs(os.path.dirname(os.path.abspath(OUT_BLEND)), exist_ok=True)
        bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(OUT_BLEND))
        print("saved_blend", OUT_BLEND)
    export_glb(OUT_GLB)


if __name__ == "__main__":
    run()
