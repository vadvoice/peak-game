"""
Berserk spirit: Meshy draft -> browser-ready half-body GLB. See docs/art/model-creation-pipeline.md.

Runs the pipeline's fixed Blender order on the raw Meshy draft, cuts it at the waist (Susanoo has
no legs), fits Rig_Medium to the cut body, weights each vertex by distance to the bone segments,
and exports one skinned GLB at the Barbarian's scale (metres).

  1. Merge by distance (weld seam duplicates)
  2. Decimate to the triangle budget
  3. Recolour to <= 6 flat materials (k-means over the draft's texture colours)
  4. Cut in half and mirror (keeps the +X half; the -X half carries the saber, so it is dropped)
  4b. Waist cut: keep z >= SPIRIT_WAIST of the height
  5. Degenerate dissolve + delete loose
  6. Shade smooth by angle (30 deg)
  7. Fit the upper Rig_Medium bones to the cut body (x/y spread), weight by bone distance, export

Run (from the repo root):
  apps/game/scripts/blender-cli.sh -b --factory-startup --python apps/game/scripts/spirit/meshy_cleanup.py

Env (all optional):
  SPIRIT_DRAFT         Meshy draft .blend (default: refs/assets/characters/meshy-berserk-spirit/berserk_spirit_meshy_draft.blend)
  SPIRIT_SOURCE        Barbarian.glb path
  SPIRIT_OUT           output .glb (default: apps/game/public/models/berserk/spirit.glb)
  SPIRIT_TARGET_TRIS   triangle target after cleanup (default 7000)
  SPIRIT_WAIST         waist cut height as a fraction of total height, 0 < f < 1 (default 0.5)

Exit 2 = a QA gate failed; nothing is written.
"""
from __future__ import annotations

import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", "..", "..", ".."))
DRAFT = os.environ.get(
    "SPIRIT_DRAFT",
    os.path.join(REPO, "refs/assets/characters/meshy-berserk-spirit/berserk_spirit_meshy_draft.blend"),
)
SOURCE = os.environ.get("SPIRIT_SOURCE", os.path.join(REPO, "apps/game/public/models/characters/Barbarian.glb"))
OUT = os.environ.get("SPIRIT_OUT", os.path.join(REPO, "apps/game/public/models/berserk/spirit.glb"))
TARGET_TRIS = int(os.environ.get("SPIRIT_TARGET_TRIS", "7000"))
WAIST = float(os.environ.get("SPIRIT_WAIST", "0.5"))
if not 0 < WAIST < 1:
    print(f"SPIRIT FAIL: SPIRIT_WAIST must be in (0, 1), got {WAIST}")
    sys.exit(2)
PALETTE_SIZE = 6  # docs/art/model-creation-pipeline.md: <= 6 flat roles
WELD_DIST = 1e-4  # metres
SMOOTH_ANGLE = math.radians(30)
SHELL_PARTS = ("Barbarian_Body", "Barbarian_Head", "Barbarian_ArmLeft", "Barbarian_ArmRight",
               "Barbarian_LegLeft", "Barbarian_LegRight")
# Bones with these words in their name are below the waist cut or are weapon sockets: not weighted.
SKIP_BONE_WORDS = ("leg", "foot", "toe", "slot")
# Root and hips carry the clips' whole-body bob; weighting them would crouch the torso, so the spine anchors it.
UNWEIGHTED_BONES = ("root", "hips")
WEIGHT_TOP_K = 3
WEIGHT_POWER = 4


def fail(msg: str) -> None:
    print(f"SPIRIT FAIL: {msg}")
    sys.exit(2)


def tri_count(me) -> int:
    me.calc_loop_triangles()
    return len(me.loop_triangles)


def apply_xform(obj, **kw) -> None:
    """transform_apply works on selected objects only; the glTF import leaves the draft unselected."""
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.transform_apply(**kw)


def world_z_range(objs) -> tuple[float, float]:
    zs = [(o.matrix_world @ v.co).z for o in objs for v in o.data.vertices]
    return min(zs), max(zs)


def seg_dist(p: Vector, a: Vector, b: Vector) -> float:
    ab = b - a
    n2 = ab.length_squared
    t = 0.0 if n2 < 1e-12 else max(0.0, min(1.0, (p - a).dot(ab) / n2))
    return (p - (a + ab * t)).length


# ---------- load ----------
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.wm.open_mainfile(filepath=DRAFT)
draft = bpy.data.objects.get("model")
if draft is None or draft.type != "MESH":
    fail(f"no mesh object named 'model' in {DRAFT}")
for o in list(bpy.data.objects):
    if o is not draft:
        bpy.data.objects.remove(o, do_unlink=True)

apply_xform(draft, location=False, rotation=True, scale=True)
draft.name = "spirit"
me = draft.data
me.name = "spirit"

# Scale the draft to the Barbarian's height and stand it on z=0 (hero scale, metres).
bpy.ops.import_scene.gltf(filepath=SOURCE)
parts = [o for o in bpy.data.objects if o.name in SHELL_PARTS]
rig = bpy.data.objects.get("Rig_Medium")
if len(parts) != len(SHELL_PARTS) or rig is None or rig.type != "ARMATURE":
    fail("Barbarian.glb is missing its body parts or Rig_Medium")
bz0, bz1 = world_z_range(parts)
dz = [v.co.z for v in me.vertices]
height_draft = max(dz) - min(dz)
scale = (bz1 - bz0) / height_draft
draft.scale = (scale, scale, scale)
apply_xform(draft, location=False, rotation=False, scale=True)
dz = [v.co.z for v in me.vertices]
draft.location.z = bz0 - min(dz)
apply_xform(draft, location=True, rotation=False, scale=False)
_zr = [v.co.z for v in me.vertices]
print(f"SPIRIT load check: local z {min(_zr):.3f}..{max(_zr):.3f} (expect {bz0:.3f}..{bz1:.3f})")
if abs(min(_zr) - bz0) > 1e-3 or abs(max(_zr) - bz1) > 1e-3:
    fail("draft is not at the Barbarian's height after apply")
print(f"SPIRIT scaled draft x{scale:.3f} to Barbarian height {bz1 - bz0:.3f} m")

# Barbarian body measures for the bone fit (step 7). Read before the parts are removed.
part_pts = [o.matrix_world @ v.co for o in parts for v in o.data.vertices]
b_halfx = max(abs(p.x) for p in part_pts)
b_y0 = min(p.y for p in part_pts)
b_y1 = max(p.y for p in part_pts)

# ---------- 1. merge by distance ----------
bpy.context.view_layer.objects.active = draft
bpy.ops.object.mode_set(mode="OBJECT")
bm = bmesh.new()
bm.from_mesh(me)
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=WELD_DIST)
bm.to_mesh(me)
bm.free()
print(f"SPIRIT 1 weld: tris={tri_count(me)}")

# ---------- 2. decimate to budget ----------
# Step 4's cut + mirror adds about 9% seam triangles (measured), so decimate lower than the target.
SEAM_OVERHEAD = 1.10
pre = tri_count(me)
pre_target = TARGET_TRIS / SEAM_OVERHEAD
if pre > pre_target:
    mod = draft.modifiers.new("Decimate", "DECIMATE")
    mod.decimate_type = "COLLAPSE"
    mod.ratio = pre_target / pre
    bpy.ops.object.modifier_apply(modifier=mod.name)
print(f"SPIRIT 2 decimate: tris={tri_count(me)}")

# ---------- 3. recolour to <= 6 flat materials ----------
# Sample the draft's base-colour texture at each face's UV centre, then k-means the colours.
mat0 = draft.active_material
img = None
if mat0 and mat0.use_nodes:
    for n in mat0.node_tree.nodes:
        if n.type == "TEX_IMAGE" and n.image and "normal" not in n.image.name and "metal" not in n.image.name \
                and "rough" not in n.image.name:
            img = n.image
            break
if img is None:
    fail("draft has no base-colour texture to sample")
img.colorspace_settings.name = "Non-Color"  # raw encoded values
w, h = img.size
px = np.empty(w * h * 4, dtype=np.float32)
img.pixels.foreach_get(px)
px = px.reshape(h, w, 4)[:, :, :3]
uv_layer = me.uv_layers.active.data
face_rgb = np.zeros((len(me.polygons), 3), dtype=np.float32)
for poly in me.polygons:
    uvs = np.array([uv_layer[i].uv for i in poly.loop_indices])
    u, v = uvs.mean(axis=0)
    x = min(max(int(u * w), 0), w - 1)
    y = min(max(int(v * h), 0), h - 1)
    face_rgb[poly.index] = px[y, x]

rng = np.random.default_rng(0)
centers = face_rgb[rng.choice(len(face_rgb), PALETTE_SIZE, replace=False)].copy()
for _ in range(30):
    d = ((face_rgb[:, None, :] - centers[None, :, :]) ** 2).sum(axis=2)
    label = d.argmin(axis=1)
    for k in range(PALETTE_SIZE):
        sel = label == k
        if sel.any():
            centers[k] = face_rgb[sel].mean(axis=0)
d = ((face_rgb[:, None, :] - centers[None, :, :]) ** 2).sum(axis=2)
labels = d.argmin(axis=1)

me.materials.clear()
for k in range(PALETTE_SIZE):
    m = bpy.data.materials.new(f"SpiritFlat{k}")
    m.use_nodes = True
    lin = np.clip(centers[k], 0, 1) ** 2.2  # sRGB-ish -> linear, approximate
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (float(lin[0]), float(lin[1]), float(lin[2]), 1.0)
    bsdf.inputs["Roughness"].default_value = 0.75
    bsdf.inputs["Metallic"].default_value = 0.0
    me.materials.append(m)
for poly in me.polygons:
    poly.material_index = int(labels[poly.index])
print(f"SPIRIT 3 recolour: {PALETTE_SIZE} flat materials, faces per material={np.bincount(labels, minlength=PALETTE_SIZE).tolist()}")

# ---------- 4. cut in half and mirror (keep +X, mirror to -X) ----------
bm = bmesh.new()
bm.from_mesh(me)
bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:],
                       plane_co=(0, 0, 0), plane_no=(1, 0, 0), clear_outer=False, clear_inner=True)
bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=WELD_DIST)
if min(v.co.x for v in bm.verts) < -WELD_DIST * 10 or max(v.co.x for v in bm.verts) < 0.05:
    bm.free()
    fail("cut kept the wrong side; expected only x >= 0 geometry")
dup = bmesh.ops.duplicate(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:])
dup_verts = [e for e in dup["geom"] if isinstance(e, bmesh.types.BMVert)]
dup_faces = [e for e in dup["geom"] if isinstance(e, bmesh.types.BMFace)]
bmesh.ops.transform(bm, matrix=Matrix.Diagonal((-1, 1, 1, 1)), verts=dup_verts)
bmesh.ops.reverse_faces(bm, faces=dup_faces)
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=WELD_DIST)
bm.to_mesh(me)
bm.free()
xs = [v.co.x for v in me.vertices]
print(f"SPIRIT 4 mirror: x range {min(xs):.3f}..{max(xs):.3f}, tris={tri_count(me)}")
if abs(min(xs) + max(xs)) > 0.02:
    fail(f"mirror is not symmetric (x min {min(xs):.3f}, max {max(xs):.3f})")

# ---------- 4b. waist cut (no legs): keep z >= WAIST of the height ----------
zc = bz0 + WAIST * (bz1 - bz0)
bm = bmesh.new()
bm.from_mesh(me)
bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:],
                       plane_co=(0, 0, zc), plane_no=(0, 0, 1), clear_outer=False, clear_inner=True)
if not bm.verts or min(v.co.z for v in bm.verts) < zc - WELD_DIST * 10 or max(v.co.z for v in bm.verts) < bz1 - 0.01:
    bm.free()
    fail(f"waist cut kept the wrong side at z={zc:.3f}")
bm.to_mesh(me)
bm.free()
print(f"SPIRIT 4b waist cut at z={zc:.3f} (WAIST={WAIST}): tris={tri_count(me)}")

# ---------- 5. degenerate dissolve + delete loose ----------
bm = bmesh.new()
bm.from_mesh(me)
bmesh.ops.dissolve_degenerate(bm, edges=bm.edges[:], dist=1e-6)
loose = [v for v in bm.verts if not v.link_faces]
bmesh.ops.delete(bm, geom=loose, context="VERTS")
bm.to_mesh(me)
bm.free()
me.update()
print(f"SPIRIT 5 degenerate + loose: tris={tri_count(me)}")

# ---------- 6. shade smooth by angle ----------
bpy.ops.object.shade_smooth_by_angle(angle=SMOOTH_ANGLE)

# ---------- 7. fit Rig_Medium, weight by bone distance, export ----------
for o in list(bpy.data.objects):
    if o.name not in ("spirit", "Rig_Medium"):
        bpy.data.objects.remove(o, do_unlink=True)
if rig.matrix_world != Matrix.Identity(4):
    fail("Rig_Medium is not at identity; the fit assumes the draft and rig share space")

# Same height and waist fraction on both bodies, so z needs no change. x/y scale to the body's spread
# (Meshy proportions differ from the chibi Barbarian). Applied to joint points, so bone chains stay connected.
s_pts = [v.co for v in me.vertices]
s_halfx = max(abs(p.x) for p in s_pts)
s_yc = (min(p.y for p in s_pts) + max(p.y for p in s_pts)) / 2
b_yc = (b_y0 + b_y1) / 2
kx = s_halfx / b_halfx
ky = (max(p.y for p in s_pts) - min(p.y for p in s_pts)) / (b_y1 - b_y0)


def fit(p: Vector) -> Vector:
    return Vector((p.x * kx, s_yc + (p.y - b_yc) * ky, p.z))


bpy.context.view_layer.objects.active = rig
rig.select_set(True)
bpy.ops.object.mode_set(mode="EDIT")
for eb in rig.data.edit_bones:
    if any(word in eb.name for word in SKIP_BONE_WORDS):
        continue
    eb.head = fit(eb.head)
    eb.tail = fit(eb.tail)
    if (eb.tail - eb.head).length < 1e-4:
        eb.tail = eb.head + Vector((0, 0, 0.01))

# Arms: the Meshy arms hang out, not down like the Barbarian's. Re-aim each arm chain along the
# mesh arm (shoulder -> arm centroid), keep the Barbarian's bone proportions, and stretch the
# chain to the mesh's reach. Otherwise the clips rotate bones that do not line up with the arm.
eb_map = {eb.name: eb for eb in rig.data.edit_bones}
z_lo = min(p.z for p in s_pts)
H_mesh = max(p.z for p in s_pts) - z_lo
for suf in (".l", ".r"):
    up, lo = eb_map.get("upperarm" + suf), eb_map.get("lowerarm" + suf)
    wr, hd = eb_map.get("wrist" + suf), eb_map.get("hand" + suf)
    if not (up and lo and wr and hd):
        fail(f"arm chain {suf} missing from Rig_Medium")
    S = up.head.copy()
    sx = 1.0 if S.x >= 0 else -1.0
    arm = [p for p in s_pts if p.x * sx > 0.4 * s_halfx and z_lo < p.z < S.z + 0.05 * H_mesh]
    if len(arm) < 20:
        fail(f"too few mesh verts for arm {suf}: {len(arm)}")
    centroid = sum(arm, Vector()) / len(arm)
    d = (centroid - S).normalized()
    reach = max((p - S).dot(d) for p in arm)
    ub = (up.tail - up.head).length
    lb = (lo.tail - lo.head).length
    wb = (wr.tail - wr.head).length
    hb = (hd.tail - hd.head).length
    k = reach / (ub + lb + wb + hb)
    E = S + d * ub * k
    W = E + d * lb * k
    Wt = W + d * wb * k
    T = Wt + d * hb * k
    up.tail = E
    lo.head = E
    lo.tail = W
    wr.head = W
    wr.tail = Wt
    hd.head = Wt
    hd.tail = T
bpy.ops.object.mode_set(mode="OBJECT")

segs = [(b.name, b.head_local.copy(), b.tail_local.copy())
        for b in rig.data.bones
        if not any(word in b.name for word in SKIP_BONE_WORDS) and b.name not in UNWEIGHTED_BONES]
if not segs:
    fail("no weighted bones left after the skip list")
groups = {name: draft.vertex_groups.new(name=name) for name, _, _ in segs}
for v in me.vertices:
    near = sorted((seg_dist(v.co, a, b), name) for name, a, b in segs)[:WEIGHT_TOP_K]
    raw = [(1.0 / ((d + 1e-3) ** WEIGHT_POWER), name) for d, name in near]
    total = sum(r for r, _ in raw)
    for r, name in raw:
        groups[name].add([v.index], r / total, "REPLACE")

draft.parent = rig
arm_mod = draft.modifiers.new("Armature", "ARMATURE")
arm_mod.object = rig
unbound = [v.index for v in me.vertices if not any(g.weight > 0 for g in v.groups)]
if unbound:
    fail(f"weights: {len(unbound)} unbound verts")
print(f"SPIRIT 7 bind: {len(segs)} bones fitted and weighted (skipped words: {SKIP_BONE_WORDS})")

tris = tri_count(me)
print(f"SPIRIT FINAL tris={tris} materials={len(me.materials)} bones={len(rig.data.bones)} "
      f"waist={WAIST} kx={kx:.3f} ky={ky:.3f}")
if tris > 7000:
    fail(f"triangle budget exceeded: {tris} > 7000")

bpy.ops.object.select_all(action="DESELECT")
draft.select_set(True)
rig.select_set(True)
bpy.context.view_layer.objects.active = rig
os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.export_scene.gltf(
    filepath=OUT,
    export_format="GLB",
    use_selection=True,
    export_apply=False,
    export_animations=False,
    export_skins=True,
    export_materials="EXPORT",
    export_yup=True,
)
print(f"SPIRIT wrote {OUT}")
