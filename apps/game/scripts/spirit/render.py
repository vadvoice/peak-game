"""
Headless Workbench preview of out/spirit.glb (QA only, not shipped).

Run:
  apps/game/scripts/blender-cli.sh -b --factory-startup --python apps/game/scripts/spirit/render.py

Env (optional):
  SPIRIT_GLB    GLB to preview (default: out/spirit.glb next to this file)
  RENDER_CLIP   glTF animation to pose (e.g. swingSlash); RENDER_FRAME the frame (default 1)
  RENDER_SIDE   1 = side view from +X (figure faces -Y, so this is its profile)
  RENDER_OUT    PNG path (default /tmp/spirit_front.png, or /tmp/spirit_side.png with RENDER_SIDE=1)

Colours: SpiritIron red, body grey, SpiritEyes amber.
"""
import math
import os

import bpy
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
GLB = os.environ.get("SPIRIT_GLB", os.path.join(HERE, "out", "spirit.glb"))
SIDE = os.environ.get("RENDER_SIDE", "") == "1"
OUT = os.environ.get("RENDER_OUT", "/tmp/spirit_side.png" if SIDE else "/tmp/spirit_front.png")

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=GLB)

scene = bpy.context.scene
# Optional pose: RENDER_CLIP names a glTF animation, RENDER_FRAME picks the frame.
clip = os.environ.get("RENDER_CLIP", "")
if clip:
    arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    arm.animation_data_create()
    arm.animation_data.action = bpy.data.actions[clip]
    scene.frame_set(int(os.environ.get("RENDER_FRAME", "1")))
scene.render.engine = "BLENDER_WORKBENCH"
scene.render.resolution_x = 800
scene.render.resolution_y = 1000
scene.render.image_settings.file_format = "PNG"
scene.display.shading.light = "STUDIO"
scene.display.shading.color_type = "MATERIAL"
scene.display.shading.background_type = "WORLD"
scene.world = bpy.data.worlds.new("W")
scene.world.color = (0.08, 0.08, 0.09)

# The glTF importer adds an "Icosphere" bone-display helper in glTF_not_exported; it is not in the GLB.
meshes = [o for o in bpy.data.objects if o.type == "MESH" and "glTF_not_exported" not in [c.name for c in o.users_collection]]
if not meshes:
    raise SystemExit("SPIRIT RENDER FAIL: no mesh in GLB")

# Flat role colours so the armor and the body read apart.
for o in meshes:
    for s in o.material_slots:
        if s.material is None:
            continue
        name = s.material.name
        if name.startswith("SpiritIron"):
            s.material.diffuse_color = (0.9, 0.1, 0.1, 1)
        elif name.startswith("SpiritEyes"):
            s.material.diffuse_color = (1.0, 0.75, 0.2, 1)
        else:
            s.material.diffuse_color = (0.6, 0.6, 0.6, 1)

mins = Vector((1e9, 1e9, 1e9))
maxs = Vector((-1e9, -1e9, -1e9))
for o in meshes:
    for c in o.bound_box:
        w = o.matrix_world @ Vector(c)
        mins = Vector(min(a, b) for a, b in zip(mins, w))
        maxs = Vector(max(a, b) for a, b in zip(maxs, w))
center = (mins + maxs) / 2
height = maxs.z - mins.z
dist = height * 1.9

cam = bpy.data.cameras.new("C")
cam.lens = 50
camo = bpy.data.objects.new("C", cam)
scene.collection.objects.link(camo)
if SIDE:
    camo.location = Vector((center.x + dist, center.y, center.z))
    camo.rotation_euler = (math.radians(90), 0, math.radians(90))  # looks -X
else:
    camo.location = Vector((center.x, center.y - dist, center.z))  # -Y is the figure's front
    camo.rotation_euler = (math.radians(90), 0, 0)  # looks +Y
scene.camera = camo

bpy.ops.render.render()
bpy.data.images["Render Result"].save_render(OUT)
print("RENDER", OUT, "height", round(height, 3), "meshes", len(meshes))
