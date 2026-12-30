"""Adopt the user's simplified eagle .blend into the browser game (one run, all steps in order).

Run:
  /opt/homebrew/bin/blender -b --factory-startup -P adopt_simplified_eagle.py -- \
      <src.blend> <dst.glb> <rig.json> [renders_dir]

Steps (docs/art/model-creation-pipeline.md, Step 3 then Step 4 then Step 5 gate):
  1 Merge by Distance      2 Decimate to 7k tris (skipped when already under budget)
  3 Six flat role colours  4 Cut at X=0 and Mirror across X (modifier applied)
  5 Degenerate dissolve + delete loose
  6 Shade smooth by 30 deg (faceted read)
  7 Non-manifold check (report only; see the printed count)
  Rig: Body (root), WingL/WingR, Tail. Auto weights, then rule-based clean weights.
  Scale: uniform so the glTF height (Blender Z) is 1.9, feet (belly) at Y=0, beak along +Z.
  Export GLB (skinned, flat colours, no animations), read the axes from the glTF node frames,
  then check them on the skinned mesh in Blender, and render pose tests.

Never saves the input .blend. Scratch stays in the paths passed in.
"""
import bmesh
import bpy
import json
import math
import os
import struct
import sys
from mathutils import Matrix, Quaternion, Vector

argv = sys.argv[sys.argv.index('--') + 1:]
SRC, DST_GLB, DST_RIG = argv[0], argv[1], argv[2]
RENDER_DIR = argv[3] if len(argv) > 3 else None

TRI_BUDGET = 7000
MERGE_DIST = 1e-5
SMOOTH_ANGLE_DEG = 30.0
TARGET_HEIGHT = 1.9  # glTF Y extent (Blender Z), model units

# Six flat roles, sRGB hex for the report. Index = role id used on faces.
ROLES = [
    ('beak_feet', '#D9A521'),
    ('head_neck', '#F3EEDF'),
    ('body', '#5B4030'),
    ('wings', '#7A5638'),
    ('tail', '#2E211A'),
    ('eye', '#111111'),
]


def log(*a):
    print('[adopt]', *a)


def srgb_to_lin(c):
    c = c / 255.0
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def tri_count(me):
    me.calc_loop_triangles()
    return len(me.loop_triangles)


def smooth(e0, e1, x):
    t = min(1.0, max(0.0, (x - e0) / (e1 - e0)))
    return t * t * (3.0 - 2.0 * t)


# ---------------------------------------------------------------- load
bpy.ops.wm.open_mainfile(filepath=SRC)
obj = bpy.data.objects['geometry_0']
me = obj.data
assert obj.type == 'MESH'
assert obj.matrix_world == Matrix.Identity(4), 'expected identity object transform'
bpy.context.view_layer.objects.active = obj
for o in list(bpy.data.objects):
    if o is not obj:
        bpy.data.objects.remove(o, do_unlink=True)

log('LOADED verts', len(me.vertices), 'tris', tri_count(me), 'materials', [m.name for m in me.materials])

# ---------------------------------------------------------------- 1 merge by distance
bm = bmesh.new()
bm.from_mesh(me)
v0 = len(bm.verts)
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=MERGE_DIST)
bm.to_mesh(me)
bm.free()
log('STEP1 merge by distance', MERGE_DIST, 'verts', v0, '->', len(me.vertices), 'removed', v0 - len(me.vertices),
    'tris', tri_count(me))

# ---------------------------------------------------------------- 2 decimate to budget
t_before = tri_count(me)
if t_before > TRI_BUDGET:
    dec = obj.modifiers.new('Decimate', 'DECIMATE')
    dec.decimate_type = 'COLLAPSE'
    dec.ratio = TRI_BUDGET / t_before
    dec.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier=dec.name)
    log('STEP2 decimate ratio', round(TRI_BUDGET / t_before, 4), 'tris', t_before, '->', tri_count(me))
else:
    log('STEP2 decimate skipped: tris', t_before, 'already <= budget', TRI_BUDGET, '(never upsampled)')


# ---------------------------------------------------------------- 3 six flat colours
def role_of(c):
    ax, y, z = abs(c.x), c.y, c.z
    if y < -0.27 and ax < 0.07:
        return 0  # beak tip
    if z < -0.21 and y > 0.18 and ax < 0.10:
        return 0  # feet at the tail base (lowest belly)
    if ax < 0.12 and -0.24 < y < -0.16 and -0.19 < z < -0.13:
        return 5  # eye
    if y < -0.12 and ax < 0.20:
        return 1  # head and neck
    if y > 0.20 and ax < 0.20:
        return 4  # tail fan
    if ax >= 0.20:
        return 3  # wings
    return 2  # body


while len(me.uv_layers):
    me.uv_layers.remove(me.uv_layers[0])
old_mats = list(me.materials)
me.materials.clear()
for name, hexc in ROLES:
    r, g, b = (int(hexc[i:i + 2], 16) for i in (1, 3, 5))
    mat = bpy.data.materials.new(f'Eagle_{name}')
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes['Principled BSDF']
    lin = (srgb_to_lin(r), srgb_to_lin(g), srgb_to_lin(b), 1.0)
    bsdf.inputs['Base Color'].default_value = lin
    bsdf.inputs['Roughness'].default_value = 0.8
    mat.diffuse_color = lin
    me.materials.append(mat)
counts = [0] * len(ROLES)
for p in me.polygons:
    r = role_of(p.center)
    p.material_index = r
    counts[r] += 1
for m in old_mats:
    if m is not None and m.users == 0:
        bpy.data.materials.remove(m)
for im in list(bpy.data.images):
    if im.users == 0:
        bpy.data.images.remove(im)
log('STEP3 roles (faces):', {ROLES[i][0]: counts[i] for i in range(len(ROLES))}, 'tris', tri_count(me))
log('STEP3 colours', [h for _, h in ROLES], 'image textures left', len(bpy.data.images))

# ---------------------------------------------------------------- 4 cut at X=0 and mirror
bm = bmesh.new()
bm.from_mesh(me)
bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], dist=1e-6,
                       plane_co=(0, 0, 0), plane_no=(1, 0, 0), clear_outer=True, clear_inner=False)
bm.to_mesh(me)
bm.free()
log('STEP4a cut kept X<=0, max X', round(max(v.co.x for v in me.vertices), 6), 'tris', tri_count(me))
mir = obj.modifiers.new('Mirror', 'MIRROR')
mir.use_axis[0] = True
mir.use_mirror_merge = True
mir.merge_threshold = MERGE_DIST
bpy.ops.object.modifier_apply(modifier=mir.name)
xs = [v.co.x for v in me.vertices]
log('STEP4b mirror applied: X range', round(min(xs), 4), round(max(xs), 4), 'asymmetry', round(min(xs) + max(xs), 6),
    'tris', tri_count(me), 'modifiers left', len(obj.modifiers))

# ---------------------------------------------------------------- 5 degenerate dissolve + delete loose
bm = bmesh.new()
bm.from_mesh(me)
zero_before = sum(1 for f in bm.faces if f.calc_area() < 1e-12)
bmesh.ops.dissolve_degenerate(bm, dist=1e-6, edges=bm.edges[:])
loose_v = [v for v in bm.verts if not v.link_edges]
bmesh.ops.delete(bm, geom=loose_v, context='VERTS')
loose_e = [e for e in bm.edges if not e.link_faces]
bmesh.ops.delete(bm, geom=loose_e, context='EDGES')
zero_after = sum(1 for f in bm.faces if f.calc_area() < 1e-12)
bm.to_mesh(me)
bm.free()
log('STEP5 zero-area faces', zero_before, '->', zero_after, 'loose verts removed', len(loose_v),
    'loose edges removed', len(loose_e), 'verts', len(me.vertices), 'tris', tri_count(me))

def shade_smooth_by_angle():
    """Smooth every face; mark an edge sharp when its faces turn more than SMOOTH_ANGLE_DEG (or it is open)."""
    thr = math.radians(SMOOTH_ANGLE_DEG)
    for p in me.polygons:
        p.use_smooth = True
    edge_faces = {}
    for p in me.polygons:
        for k in p.edge_keys:
            edge_faces.setdefault(tuple(sorted(k)), []).append(p.index)
    sharp = 0
    for e in me.edges:
        fs = edge_faces.get(tuple(sorted(e.vertices)), [])
        e.use_edge_sharp = False
        if len(fs) != 2 or me.polygons[fs[0]].normal.angle(me.polygons[fs[1]].normal) > thr:
            e.use_edge_sharp = True
            sharp += 1
    me.update()
    return sharp, len(me.edges)


# ---------------------------------------------------------------- 6 shade smooth by angle
sharp, n_edges = shade_smooth_by_angle()
log('STEP6 shade smooth by angle', SMOOTH_ANGLE_DEG, 'deg: sharp edges', sharp, 'of', n_edges)


# ---------------------------------------------------------------- 7 non-manifold check and small-hole fix
def nonmanifold_counts():
    bm = bmesh.new()
    bm.from_mesh(me)
    boundary = [e for e in bm.edges if len(e.link_faces) == 1]
    over = sum(1 for e in bm.edges if len(e.link_faces) > 2)
    bm.free()
    return len(boundary), over


b0, o0 = nonmanifold_counts()
log('STEP7 before fix: boundary edges', b0, 'edges with >2 faces', o0, 'total', b0 + o0)
bm = bmesh.new()
bm.from_mesh(me)
bnd = [e for e in bm.edges if len(e.link_faces) == 1]
bmesh.ops.holes_fill(bm, edges=bnd, sides=4)  # closes only tiny gaps (<=4 edges); open feather edges stay
bm.to_mesh(me)
bm.free()
sharp, n_edges = shade_smooth_by_angle()
b1, o1 = nonmanifold_counts()
log('STEP7 after small-hole fill: boundary edges', b1, 'edges with >2 faces', o1, 'total', b1 + o1,
    '| tris', tri_count(me))
nm = b1 + o1


# ---------------------------------------------------------------- rig
ROLL_Z = Vector((0.0, 1.0, 0.0))  # wing local Z = fore-aft, so flap is a rotation about local Z
BODY_HEAD = Vector((0.0, 0.20, -0.18))  # tail end of the body (Blender Y+ is the tail)
BODY_NECK = Vector((0.0, -0.20, -0.17))  # neck, beak at Y=-0.32
TAIL_TIP = Vector((0.0, 0.32, -0.20))
WING_ROOT = {1: Vector((0.14, 0.0, -0.12)), -1: Vector((-0.14, 0.0, -0.12))}
WING_TIP = {1: Vector((0.46, 0.03, 0.23)), -1: Vector((-0.46, 0.03, 0.23))}

arm_data = bpy.data.armatures.new('EagleRig')
arm = bpy.data.objects.new('EagleRig', arm_data)
bpy.context.scene.collection.objects.link(arm)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='EDIT')
eb = arm_data.edit_bones


def new_bone(name, head, tail, parent=None):
    b = eb.new(name)
    b.head = head
    b.tail = tail
    if parent:
        b.parent = eb[parent]
    b.use_connect = False
    b.use_deform = True
    return b


body = new_bone('Body', BODY_HEAD, BODY_NECK)
body.align_roll(Vector((0.0, 0.0, 1.0)))
new_bone('Tail', BODY_HEAD, TAIL_TIP, parent='Body').align_roll(Vector((0.0, 0.0, 1.0)))
for side, sx in (('WingL', 1), ('WingR', -1)):
    wb = new_bone(side, WING_ROOT[sx], WING_TIP[sx], parent='Body')
    wb.align_roll(ROLL_Z)
bpy.ops.object.mode_set(mode='OBJECT')
BONES = ('Body', 'WingL', 'WingR', 'Tail')

# ---------------------------------------------------------------- skin: automatic weights, then clean
bpy.ops.object.select_all(action='DESELECT')
obj.select_set(True)
arm.select_set(True)
bpy.context.view_layer.objects.active = arm
try:
    bpy.ops.object.parent_set(type='ARMATURE_AUTO')
    log('SKIN automatic weights generated')
except RuntimeError as exc:
    log('SKIN automatic weights failed, using empty groups:', exc)
    bpy.ops.object.parent_set(type='ARMATURE_NAME')
bpy.ops.object.select_all(action='DESELECT')

names = {g.index: g.name for g in obj.vertex_groups}
auto_head_wing = 0
for v in me.vertices:
    if v.co.y < -0.12 and abs(v.co.x) < 0.20:
        for g in v.groups:
            if names.get(g.group, '') in ('WingL', 'WingR') and g.weight > 0.05:
                auto_head_wing += 1
                break
log('SKIN auto weights: head/neck verts with a wing weight over 0.05 (before cleaning):', auto_head_wing)

for g in list(obj.vertex_groups):
    obj.vertex_groups.remove(g)
groups = {n: obj.vertex_groups.new(name=n) for n in BONES}


def weights_for(co):
    ax = abs(co.x)
    tail = smooth(0.18, 0.24, co.y) * (1.0 - smooth(0.20, 0.26, ax))
    wing = smooth(0.15, 0.25, ax) * (1.0 - tail)
    gate = 1.0 - (1.0 - smooth(-0.10, -0.06, co.y)) * (1.0 - smooth(0.20, 0.25, ax))
    wing *= gate  # no wing bone on head and neck
    body_w = max(0.0, 1.0 - tail - wing)
    side = 'WingL' if co.x >= 0 else 'WingR'
    return body_w, side, wing, tail


for v in me.vertices:
    b, side, w, t = weights_for(v.co)
    tot = b + w + t
    b, w, t = b / tot, w / tot, t / tot
    if b >= 1e-6:
        groups['Body'].add([v.index], b, 'REPLACE')
    if w >= 1e-6:
        groups[side].add([v.index], w, 'REPLACE')
    if t >= 1e-6:
        groups['Tail'].add([v.index], t, 'REPLACE')

names_now = {g.index: g.name for g in obj.vertex_groups}
W = [{names_now[g.group]: g.weight for g in v.groups if names_now[g.group] in BONES and g.weight > 0}
     for v in me.vertices]
max_inf = max(len(w) for w in W)
sums = [sum(w.values()) for w in W]
head = [i for i, v in enumerate(me.vertices) if v.co.y < -0.12 and abs(v.co.x) < 0.20]
head_wing = max([W[i].get('WingL', 0) + W[i].get('WingR', 0) for i in head] or [0])
tips = [i for i, v in enumerate(me.vertices) if abs(v.co.x) > 0.40]
tip_wing_min = min(W[i].get('WingL', 0) + W[i].get('WingR', 0) for i in tips)
mid = [i for i, v in enumerate(me.vertices) if abs(v.co.x) < 0.10 and -0.10 < v.co.y < 0.18]
body_min = min(W[i].get('Body', 0) for i in mid)
log('CHECK head/neck verts', len(head), 'max wing weight on them', round(head_wing, 5), '(must be 0)')
log('CHECK max influences per vertex', max_inf, '(limit 2); weight sums min', round(min(sums), 6), 'max', round(max(sums), 6))
log('CHECK wing-tip (|X|>0.40) min wing weight', round(tip_wing_min, 4))
log('CHECK torso (|X|<0.10, -0.10<Y<0.18) min Body weight', round(body_min, 4))
assert max_inf <= 2 and max(abs(x - 1.0) for x in sums) < 1e-4 and head_wing == 0

# ---------------------------------------------------------------- scale and feet on the floor
zs = [v.co.z for v in me.vertices]
ys = [v.co.y for v in me.vertices]
s = TARGET_HEIGHT / (max(zs) - min(zs))
yc = (max(ys) + min(ys)) / 2
M = Matrix.Translation((0.0, -yc * s, -min(zs) * s)) @ Matrix.Diagonal((s, s, s, 1.0))
me.transform(M)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='EDIT')
for b in arm_data.edit_bones:
    b.head = M @ b.head
    b.tail = M @ b.tail
bpy.ops.object.mode_set(mode='OBJECT')
me.update()
bb = [v.co for v in me.vertices]
log('SCALE factor', round(s, 4), '| glTF height (Y)', round(max(c.z for c in bb) - min(c.z for c in bb), 4),
    '| X range', round(min(c.x for c in bb), 4), round(max(c.x for c in bb), 4),
    '| glTF Z range', round(min(c.y for c in bb), 4), round(max(c.y for c in bb), 4),
    '| lowest point (feet)', round(min(c.z for c in bb), 6))

# ---------------------------------------------------------------- export GLB (rest pose, skinned, no anims)
for pb in arm.pose.bones:
    pb.rotation_mode = 'QUATERNION'
    pb.rotation_quaternion = (1, 0, 0, 0)
    pb.location = (0, 0, 0)
    pb.scale = (1, 1, 1)
arm_data.pose_position = 'REST'
os.makedirs(os.path.dirname(DST_GLB), exist_ok=True)
bpy.ops.object.select_all(action='DESELECT')
obj.select_set(True)
arm.select_set(True)
bpy.context.view_layer.objects.active = arm
bpy.ops.export_scene.gltf(
    filepath=DST_GLB, export_format='GLB', use_selection=True, export_yup=True, export_apply=False,
    export_animations=False, export_skins=True, export_cameras=False, export_lights=False,
    export_image_format='JPEG', export_materials='EXPORT',
)
log('EXPORTED', DST_GLB, os.path.getsize(DST_GLB), 'bytes')


# ---------------------------------------------------------------- axes from the exported glTF node frames
def to_gltf(v):
    return (v[0], v[2], -v[1])


def qmul(a, b):
    ax, ay, az, aw = a
    bx, by, bz, bw = b
    return (aw * bx + ax * bw + ay * bz - az * by,
            aw * by - ax * bz + ay * bw + az * bx,
            aw * bz + ax * by - ay * bx + az * bw,
            aw * bw - ax * bx - ay * by - az * bz)


def qrot(q, v):
    x, y, z, w = q
    t = [2 * (y * v[2] - z * v[1]), 2 * (z * v[0] - x * v[2]), 2 * (x * v[1] - y * v[0])]
    return (v[0] + w * t[0] + (y * t[2] - z * t[1]),
            v[1] + w * t[1] + (z * t[0] - x * t[2]),
            v[2] + w * t[2] + (x * t[1] - y * t[0]))


def cross(a, b):
    return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


with open(DST_GLB, 'rb') as f:
    blob = f.read()
gj = json.loads(blob[20:20 + struct.unpack_from('<I', blob, 12)[0]])
nodes = gj['nodes']
by_name = {n['name']: i for i, n in enumerate(nodes)}
parent_of = {c: i for i, n in enumerate(nodes) for c in n.get('children', [])}


def world_rot(i):
    q = (0.0, 0.0, 0.0, 1.0)
    while i is not None:
        q = qmul(tuple(nodes[i].get('rotation', (0, 0, 0, 1))), q)
        i = parent_of.get(i)
    return q


desired_fore_aft = to_gltf(Vector((0.0, 1.0, 0.0)))  # flap rotates about the fore-aft axis
flap_local = None
flap_sign_gltf = {}
for side in ('WingL', 'WingR'):
    rw = world_rot(by_name[side])
    b = arm_data.bones[side]
    r = to_gltf(b.tail_local - b.head_local)
    cands = []
    for ei, e in enumerate(((1, 0, 0), (0, 1, 0), (0, 0, 1))):
        aw = qrot(rw, e)
        cands.append((sum(x * y for x, y in zip(aw, desired_fore_aft)), ei, aw))
    dot, ei, aw = max(cands, key=lambda c: abs(c[0]))
    local = [0, 0, 0]
    local[ei] = 1 if dot >= 0 else -1
    d = cross(aw if dot >= 0 else tuple(-c for c in aw), r)
    flap_sign_gltf[side] = 1 if d[1] > 0 else -1
    if flap_local is None:
        flap_local = local
    assert flap_local == local, 'wing bones need a shared local flap axis'
    log(side, 'glTF local flap axis', local, 'lift/rad', round(d[1], 4))
FLAP_AXIS = [float(c) for c in flap_local]
log('FLAP axis (local)', FLAP_AXIS, 'glTF-frame sign', flap_sign_gltf)


# ---------------------------------------------------------------- pose tests on the skinned mesh (Blender)
TIP_X = 0.40 * s
tip_L = [i for i, v in enumerate(me.vertices) if v.co.x > TIP_X]
tip_R = [i for i, v in enumerate(me.vertices) if v.co.x < -TIP_X]


def pose(spec):
    arm_data.pose_position = 'POSE'  # export left REST; REST ignores pose bones
    for pb in arm.pose.bones:
        pb.rotation_mode = 'QUATERNION'
        pb.rotation_quaternion = (1, 0, 0, 0)
    for name, (ax, ang) in spec.items():
        arm.pose.bones[name].rotation_quaternion = Quaternion(Vector(ax), ang)
    bpy.context.view_layer.update()


def posed_coords():
    ev = obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
    m = ev.to_mesh()
    cs = [v.co.copy() for v in m.vertices]
    ev.to_mesh_clear()
    return cs


def tip_stats(cs):
    def mean(idx, k):
        return sum(cs[i][k] for i in idx) / len(idx)
    return {'L': (mean(tip_L, 0), mean(tip_L, 2)), 'R': (mean(tip_R, 0), mean(tip_R, 2))}


pose({})
rest = tip_stats(posed_coords())
log('POSE rest tips (x,z)', {k: (round(a, 3), round(b, 3)) for k, (a, b) in rest.items()})
measured = {}
for side, key in (('WingL', 'L'), ('WingR', 'R')):
    pose({side: (FLAP_AXIS, 0.75)})
    st = tip_stats(posed_coords())[key]
    measured[side] = 1 if st[1] > rest[key][1] else -1
    log('POSE raw +0.75 rad on', side, 'tip z', round(st[1], 3), 'vs rest', round(rest[key][1], 3), '-> sign', measured[side])
FLAP_SIGN = dict(measured)
assert all(FLAP_SIGN[k] == flap_sign_gltf[k] for k in FLAP_SIGN), ('glTF frame sign disagrees with skinned mesh', FLAP_SIGN, flap_sign_gltf)
pose({'WingL': (FLAP_AXIS, FLAP_SIGN['WingL'] * 0.75), 'WingR': (FLAP_AXIS, FLAP_SIGN['WingR'] * 0.75)})
up = tip_stats(posed_coords())
log('POSE flapSign*0.75 (raise) tips z L', round(up['L'][1], 3), 'R', round(up['R'][1], 3), 'both above rest:',
    up['L'][1] > rest['L'][1] and up['R'][1] > rest['R'][1])

# Fold axis: a shared local axis in the wing's XZ plane (perpendicular to the span), scanned so both
# tips rise above rest at FOLD_RAD and move inward. Each wing picks its own sign.
FOLD_RAD = 2.2
best = None
for deg in range(0, 360, 5):
    a = math.radians(deg)
    ax = (math.cos(a), 0.0, math.sin(a))
    pick = {}
    for side, key in (('WingL', 'L'), ('WingR', 'R')):
        cands = []
        for sign in (1, -1):
            pose({side: (ax, sign * FOLD_RAD)})
            fx, fz = tip_stats(posed_coords())[key]
            inward = abs(fx) < abs(rest[key][0])
            cands.append((fz if inward else -9.0, sign))
        pick[side] = max(cands)
    score = min(pick['WingL'][0], pick['WingR'][0])
    if best is None or score > best[0]:
        best = (score, deg, ax, pick)
score, deg, FOLD_AXIS, fpick = best
FOLD_SIGN = {'WingL': fpick['WingL'][1], 'WingR': fpick['WingR'][1]}
fold_spec = {'WingL': (FOLD_AXIS, FOLD_SIGN['WingL'] * FOLD_RAD), 'WingR': (FOLD_AXIS, FOLD_SIGN['WingR'] * FOLD_RAD)}
pose(fold_spec)
fold = tip_stats(posed_coords())
log('FOLD scan: best local axis angle', deg, 'deg, axis', [round(c, 4) for c in FOLD_AXIS], 'signs', FOLD_SIGN,
    '| min tip z', round(score, 3), 'rest tip z', round(rest['L'][1], 3))
log('POSE fold 2.2 tips (x,z) L', (round(fold['L'][0], 3), round(fold['L'][1], 3)),
    'R', (round(fold['R'][0], 3), round(fold['R'][1], 3)))
log('POSE fold raises both tips above rest:', fold['L'][1] > rest['L'][1] and fold['R'][1] > rest['R'][1],
    '| tips inward:', abs(fold['L'][0]) < abs(rest['L'][0]) and abs(fold['R'][0]) < abs(rest['R'][0]))

RIG = {
    'bones': {'body': 'Body', 'wingL': 'WingL', 'wingR': 'WingR'},
    'tailBone': 'Tail',
    'flapAxis': FLAP_AXIS,
    'flapSign': {'wingL': FLAP_SIGN['WingL'], 'wingR': FLAP_SIGN['WingR']},
    'foldAxis': [round(float(c), 4) for c in FOLD_AXIS],
    'foldSign': {'wingL': FOLD_SIGN['WingL'], 'wingR': FOLD_SIGN['WingR']},
}
os.makedirs(os.path.dirname(DST_RIG), exist_ok=True)
with open(DST_RIG, 'w') as f:
    json.dump(RIG, f, indent=2)
    f.write('\n')
log('RIG', json.dumps(RIG))

# ---------------------------------------------------------------- pose renders (scratch, not in the repo)
if RENDER_DIR:
    os.makedirs(RENDER_DIR, exist_ok=True)
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_WORKBENCH'
    sc.render.resolution_x = sc.render.resolution_y = 700
    sc.display.shading.light = 'STUDIO'
    sc.display.shading.color_type = 'MATERIAL'
    sc.render.image_settings.file_format = 'PNG'
    cam = bpy.data.cameras.new('PoseCam')
    camo = bpy.data.objects.new('PoseCam', cam)
    sc.collection.objects.link(camo)
    sc.camera = camo
    cam.type = 'ORTHO'
    poses = {
        'rest': {},
        'flap_up_075': {'WingL': (FLAP_AXIS, FLAP_SIGN['WingL'] * 0.75), 'WingR': (FLAP_AXIS, FLAP_SIGN['WingR'] * 0.75)},
        'flap_down_075': {'WingL': (FLAP_AXIS, -FLAP_SIGN['WingL'] * 0.75), 'WingR': (FLAP_AXIS, -FLAP_SIGN['WingR'] * 0.75)},
        'fold_22': fold_spec,
    }
    views = {'front': Vector((0, -1, 0)), 'side': Vector((1, 0, 0))}
    for pname, spec in poses.items():
        pose(spec)
        cs = posed_coords()
        mn = Vector((min(c.x for c in cs), min(c.y for c in cs), min(c.z for c in cs)))
        mx = Vector((max(c.x for c in cs), max(c.y for c in cs), max(c.z for c in cs)))
        c0 = (mn + mx) / 2
        size = max(mx - mn)
        cam.ortho_scale = size * 1.15
        for vname, d in views.items():
            camo.location = c0 + d * size * 3
            camo.rotation_euler = (c0 - camo.location).to_track_quat('-Z', 'Y').to_euler()
            sc.render.filepath = os.path.join(RENDER_DIR, f'{pname}_{vname}.png')
            bpy.ops.render.render(write_still=True)
            log('RENDER', sc.render.filepath)
    pose({})

log('SUMMARY tris', tri_count(me), '| non-manifold edges after cleanup', nm, '| bones', [b.name for b in arm_data.bones])
