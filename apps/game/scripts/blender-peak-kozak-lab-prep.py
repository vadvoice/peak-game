"""
Re-export the Kozak work .blend after a GUI weight-paint pass. Never re-binds and never
re-imports the GLB (a glTF round-trip can change bone rest orientations vs KayKit clips).
Open the .blend written by blender-peak-rig-medium.py:
  blender-cli.sh -b refs/work/kozak-rigged.blend --python apps/game/scripts/blender-peak-kozak-lab-prep.py
Env:
  PEAK_KOZAK_OUT — output .glb (e.g. refs/work/kozak-rigged.glb)
"""
from __future__ import annotations

import importlib.util
import os
import sys

import bpy

OUT_GLB = os.environ.get("PEAK_KOZAK_OUT", "")

sys.dont_write_bytecode = True
_spec = importlib.util.spec_from_file_location(
    "peak_rig_medium", os.path.join(os.path.dirname(os.path.abspath(__file__)), "blender-peak-rig-medium.py")
)
rig = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(rig)


def run() -> None:
    if not OUT_GLB:
        print("PEAK_KOZAK_OUT required", file=sys.stderr)
        sys.exit(1)
    arm = bpy.data.objects.get("Rig_Medium")
    body = bpy.data.objects.get("KozakBody")
    if not (arm and body):
        print("open the .blend from blender-peak-rig-medium.py (Rig_Medium + KozakBody)", file=sys.stderr)
        sys.exit(1)

    rig.normalize_weights(body)
    rig.weight_qa(body, arm)
    rig.smoke_pose(body, arm)
    bpy.ops.wm.save_mainfile()
    print("saved_blend", bpy.data.filepath)
    rig.export_glb(OUT_GLB)


if __name__ == "__main__":
    run()
