"""Clean the user's eagle GLB into a static browser GLB.

Run: /opt/homebrew/bin/blender -b --factory-startup -P export_eagle.py -- <src.glb> <dst.glb> [target_faces=20000]

Keeps only Mesh_0, bakes away the armature (no skin, no animations), decimates
by collapse, caps textures at 1024 px, and exports Y-up GLB. The mesh's world
transform is kept as imported (no extra rotation or scale).
"""
import bpy
import os
import sys

argv = sys.argv[sys.argv.index('--') + 1:]
SRC, DST = argv[0], argv[1]
TARGET_FACES = int(argv[2]) if len(argv) > 2 else 20000
TEX_MAX = 1024

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)

mesh = bpy.data.objects['Mesh_0']
assert mesh.type == 'MESH'

# Armature: put it in rest pose, then drop the deform modifier. The mesh keeps its
# imported (bind) vertices and world transform.
arm = next((m.object for m in mesh.modifiers if m.type == 'ARMATURE' and m.object), None)
if arm:
    arm.data.pose_position = 'REST'
    print('ARMATURE', arm.name, 'bones', len(arm.data.bones))

world = mesh.matrix_world.copy()
for mod in list(mesh.modifiers):
    if mod.type == 'ARMATURE':
        mesh.modifiers.remove(mod)
mesh.parent = None
mesh.matrix_world = world

for ob in list(bpy.data.objects):
    if ob is not mesh:
        bpy.data.objects.remove(ob, do_unlink=True)
for me in list(bpy.data.meshes):
    if me is not mesh.data:
        bpy.data.meshes.remove(me)
for a in list(bpy.data.armatures):
    bpy.data.armatures.remove(a)

# Decimate by collapse. Ratio is taken from the triangle count, since collapse works on triangles.
tris = sum(max(len(p.vertices) - 2, 0) for p in mesh.data.polygons)
ratio = min(1.0, TARGET_FACES / tris)
print('TRIS before', tris, 'ratio', round(ratio, 4))

bpy.context.view_layer.objects.active = mesh
mesh.select_set(True)
dec = mesh.modifiers.new('Decimate', 'DECIMATE')
dec.decimate_type = 'COLLAPSE'
dec.ratio = ratio
dec.use_collapse_triangulate = True
bpy.ops.object.modifier_apply(modifier=dec.name)
print('FACES after', len(mesh.data.polygons))

# Textures: cap the long side at TEX_MAX, keep aspect, never upscale.
for im in bpy.data.images:
    if im.type != 'IMAGE' or im.size[0] == 0:
        continue
    w, h = im.size
    if max(w, h) > TEX_MAX:
        s = TEX_MAX / max(w, h)
        im.scale(max(1, int(w * s)), max(1, int(h * s)))
    print('TEX', im.name, tuple(im.size))

os.makedirs(os.path.dirname(DST), exist_ok=True)
bpy.ops.object.select_all(action='DESELECT')
mesh.select_set(True)
bpy.context.view_layer.objects.active = mesh
bpy.ops.export_scene.gltf(
    filepath=DST,
    export_format='GLB',
    use_selection=True,
    export_yup=True,
    export_apply=False,
    export_animations=False,
    export_skins=False,
    export_cameras=False,
    export_lights=False,
    export_image_format='JPEG',
    export_materials='EXPORT',
)
print('EXPORTED', DST, os.path.getsize(DST))
