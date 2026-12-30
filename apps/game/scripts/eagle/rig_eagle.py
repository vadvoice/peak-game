"""Rig the static eagle: add an armature (Body, WingL, WingR), skin Mesh_0, export GLB + eagle-rig.json.

Run:
  /opt/homebrew/bin/blender -b --factory-startup -P rig_eagle.py -- <src.glb> <dst.glb> <rig.json>

Blender space: head -Y, feet at Z=0, up = +Z. glTF export converts to Y-up with the same
scale, so the glTF frame is unchanged. Bones are placed from the measured mesh (wing tips
at Y about -0.29, Z about 1.03; wing roots at Z about 0.98).

Axis convention for runtime: flapAxis is a local axis of the WING bone (rest), chosen so a
positive rotation about it lifts the tip toward +Z. Both wing bones share the same local
axis; flapSign and foldSign flip the right wing because its span points to -X.
"""
import bpy
import json
import os
import math
import struct
import sys
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:]
SRC, DST, RIG_JSON = argv[0], argv[1], argv[2]

BONES = ('Body', 'WingL', 'WingR')
SHOULDER_Z = 0.98
WING_HALF_SPAN_ROOT = 0.22
WING_TIP = (0.50, -0.29, 1.03)
# Stroke axis: tilted 30 deg from the fore-aft axis toward up-forward. Positive angle
# lifts the wing; the fold pose is a raised wing, not a verified trident (see report).
STROKE_N = Vector((0.0, -0.866, -0.5)).normalized()

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
mesh = bpy.data.objects['Mesh_0']
assert mesh.type == 'MESH'
for ob in list(bpy.data.objects):
    if ob is not mesh:
        bpy.data.objects.remove(ob, do_unlink=True)
for a in list(bpy.data.armatures):
    bpy.data.armatures.remove(a)
mesh.parent = None
for m in list(mesh.modifiers):
    mesh.modifiers.remove(m)

# ---- armature -------------------------------------------------------------
arm_data = bpy.data.armatures.new('EagleRig')
arm = bpy.data.objects.new('EagleRig', arm_data)
bpy.context.scene.collection.objects.link(arm)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='EDIT')
eb = arm_data.edit_bones


def bone(name, head, tail, parent=None):
    b = eb.new(name)
    b.head = Vector(head)
    b.tail = Vector(tail)
    if parent:
        b.parent = eb[parent]
    b.use_connect = False
    b.use_deform = True
    return b


body = bone('Body', (0.0, 0.60, 0.45), (0.0, -0.45, 1.25))
body.align_roll(Vector((1.0, 0.0, 0.0)))
for side, sx in (('WingL', 1.0), ('WingR', -1.0)):
    wb = bone(side, (sx * WING_HALF_SPAN_ROOT, 0.0, SHOULDER_Z),
              (sx * WING_TIP[0], WING_TIP[1], WING_TIP[2]), parent='Body')
    wb.align_roll(STROKE_N)
bpy.ops.object.mode_set(mode='OBJECT')

# ---- skin: function weights (automatic weights bled: torso got wing weight, mantle got Body) ----
# Wing blend = span(|X|) gated off for the neck/head (Y < -0.5 and |X| < 0.3).
# WingL = +X, WingR = -X. Body = remainder. Outer wing (|X| > 0.27, Z > 0.7) is 100% wing.
bpy.ops.object.select_all(action='DESELECT')
mesh.select_set(True)
arm.select_set(True)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.parent_set(type='ARMATURE_NAME')
bpy.ops.object.select_all(action='DESELECT')
me = mesh.data


def smooth(e0, e1, x):
    t = min(1.0, max(0.0, (x - e0) / (e1 - e0)))
    return t * t * (3.0 - 2.0 * t)


def wing_weight(co):
    ax = abs(co.x)
    span = smooth(0.15, 0.27, ax)
    neck = 1.0 - (1.0 - smooth(-0.62, -0.48, co.y)) * (1.0 - smooth(0.30, 0.36, ax))
    # Lower mantle (hangs to Z about 0) stays on Body; a rigid rotation about the shoulder
    # would drag it down into a cape instead of a raised wing.
    upper = smooth(0.30, 0.70, co.z)
    return span * neck * upper


for g in list(mesh.vertex_groups):
    mesh.vertex_groups.remove(g)
groups = {n: mesh.vertex_groups.new(name=n) for n in BONES}
for v in me.vertices:
    w = wing_weight(v.co)
    side = 'WingL' if v.co.x >= 0 else 'WingR'
    if w >= 0.01:
        groups[side].add([v.index], w, 'REPLACE')
    if 1.0 - w >= 0.01:
        groups['Body'].add([v.index], 1.0 - w, 'REPLACE')


def read_weights():
    names = {g.index: g.name for g in mesh.vertex_groups}
    return [{names[g.group]: g.weight for g in v.groups if names.get(g.group) in BONES}
            for v in me.vertices]


def wing_sum(ws):
    return ws.get('WingL', 0.0) + ws.get('WingR', 0.0)


def report(tag, W):
    wing = [(v.co, W[v.index]) for v in me.vertices if abs(v.co.x) > 0.35]
    tips = [(v.co, W[v.index]) for v in me.vertices if abs(v.co.x) > 0.45]
    body = [(v.co, W[v.index]) for v in me.vertices if abs(v.co.x) < 0.15]
    ws_w = [wing_sum(w) for _, w in wing]
    tip_w = [wing_sum(w) for _, w in tips]
    b_w = [w.get('Body', 0.0) for _, w in body]
    print(f'[{tag}] |X|>0.35 n={len(wing)} wing-sum mean={sum(ws_w)/len(ws_w):.3f} min={min(ws_w):.3f}')
    print(f'[{tag}] |X|>0.45 tips n={len(tips)} wing-sum mean={sum(tip_w)/len(tip_w):.3f} min={min(tip_w):.3f}')
    print(f'[{tag}] |X|<0.15 n={len(body)} Body mean={sum(b_w)/len(b_w):.3f} min={min(b_w):.3f}')
    print(f'[{tag}] |X|<0.15 with Body<0.99: {sum(1 for x in b_w if x < 0.99)}')
    sh = [(round(abs(v.co.x), 2), round(wing_sum(W[v.index]), 2)) for v in me.vertices if abs(v.co.z - 1.0) < 0.05 and v.co.y > -0.1 and v.co.y < 0.1]
    print(f'[{tag}] shoulder band |X|->wing (sample):', sorted(set(sh))[:: max(1, len(set(sh)) // 8)])


W = read_weights()
report('final', W)

# ---- export (pose at rest, skins on, no animations) ---------------------------
# Runtime rotates glTF node local frames, which can differ from Blender's re-imported
# bone frames, so the axes are read back from the exported GLB node transforms.
for pb in arm.pose.bones:
    pb.rotation_mode = 'QUATERNION'
    pb.rotation_quaternion = (1, 0, 0, 0)
    pb.location = (0, 0, 0)
    pb.scale = (1, 1, 1)
arm_data.pose_position = 'REST'
os.makedirs(os.path.dirname(DST), exist_ok=True)
bpy.ops.object.select_all(action='DESELECT')
mesh.select_set(True)
arm.select_set(True)
bpy.context.view_layer.objects.active = arm
bpy.ops.export_scene.gltf(
    filepath=DST,
    export_format='GLB',
    use_selection=True,
    export_yup=True,
    export_apply=False,
    export_animations=False,
    export_skins=True,
    export_cameras=False,
    export_lights=False,
    export_image_format='JPEG',
    export_materials='EXPORT',
)
print('EXPORTED', DST, os.path.getsize(DST))


# ---- axes from the exported glTF node frames (glTF is Y-up; Blender (x,y,z) -> glTF (x,z,-y)) ----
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


with open(DST, 'rb') as f:
    blob = f.read()
gj = json.loads(blob[20:20 + struct.unpack_from('<I', blob, 12)[0]])
nodes = gj['nodes']
by_name = {n['name']: i for i, n in enumerate(nodes)}
parent = {c: i for i, n in enumerate(nodes) for c in n.get('children', [])}


def world_rot(i):
    q = (0.0, 0.0, 0.0, 1.0)
    while i is not None:
        q = qmul(tuple(nodes[i].get('rotation', (0, 0, 0, 1))), q)
        i = parent.get(i)
    return q


desired = to_gltf(STROKE_N)
axes = {}
for side in ('WingL', 'WingR'):
    rw = world_rot(by_name[side])
    b = arm_data.bones[side]
    r = to_gltf(b.tail_local - b.head_local)
    cands = []
    for ei, e in enumerate(((1, 0, 0), (0, 1, 0), (0, 0, 1))):
        aw = qrot(rw, e)
        cands.append((sum(x * y for x, y in zip(aw, desired)), ei, aw))
    dot, ei, aw = max(cands, key=lambda c: abs(c[0]))
    local = [0, 0, 0]
    local[ei] = 1 if dot >= 0 else -1
    d = cross(aw if dot >= 0 else tuple(-c for c in aw), r)
    axes[side] = dict(local=local, lift=d[1], fwd=d[2], sign=1 if d[1] > 0 else -1)
    print(side, 'glTF local axis', local, 'world', [round(c, 3) for c in aw],
          'lift/rad', round(d[1], 4), 'fwd/rad', round(d[2], 4))

assert axes['WingL']['local'] == axes['WingR']['local'], 'wing bones need a shared local flap axis'

# Fold axis: in the wing's rest local YZ plane at FOLD_ANGLE_DEG (x part dropped so both wings
# share one local vector). Chosen by measuring skinned tip heights at the game's foldRad (2.2):
# this angle keeps both tips above rest. A forward sweep at that angle is not reachable with
# one shared axis; the tips sweep back as they rise.
FOLD_ANGLE_DEG = 129.0
fa = math.radians(FOLD_ANGLE_DEG)
fold = {}
for side in ('WingL', 'WingR'):
    rw = world_rot(by_name[side])
    loc = (0.0, math.cos(fa), math.sin(fa))
    aw = qrot(rw, loc)
    r = to_gltf(arm_data.bones[side].tail_local - arm_data.bones[side].head_local)
    d = cross(aw, r)
    fold[side] = dict(local=loc, lift=d[1], fwd=d[2], sign=1 if d[1] > 0 else -1)
    print(side, 'fold local', [round(c, 4) for c in loc], 'lift/rad', round(d[1], 4), 'fwd/rad', round(d[2], 4))
assert all(abs(a - b) < 1e-3 for a, b in zip(fold['WingL']['local'], fold['WingR']['local'])), 'fold axis must be shared'

sign = {'wingL': axes['WingL']['sign'], 'wingR': axes['WingR']['sign']}
fsign = {'wingL': fold['WingL']['sign'], 'wingR': fold['WingR']['sign']}
rig = {
    'bones': {'body': 'Body', 'wingL': 'WingL', 'wingR': 'WingR'},
    'flapAxis': [float(c) for c in axes['WingL']['local']],
    'flapSign': sign,
    'foldAxis': [round(float(c), 4) for c in fold['WingL']['local']],
    'foldSign': fsign,
}
with open(RIG_JSON, 'w') as f:
    json.dump(rig, f, indent=2)
    f.write('\n')
print('RIG', json.dumps(rig))
