"""
Peak lab cannon: generated model for the destruction lab (replaces the code-built cannonModel.ts greybox).

Builds the cannon from closed primitives in the lab palette (wood, iron, bronze), with small bevels so the
matte light reads. Writes:
  - public/models/destruction/cannon/cannon.gltf (+ .bin): named nodes, native metres, Y-up, identity root.
    cannon_pivot (empty) and cannon_barrel share the trunnion (0, 0.9, 0); cannon_barrel's origin is the
    trunnion, its X axis is the elevation axis; cannon_muzzle (empty) is a child of cannon_barrel at (0, 0, 1.5).
  - public/models/destruction/cannon/cannon_chunks.glb: 7 break chunks, one node per part group, origin at
    the part's bounding-box centre.
  - public/data/destruction/cannon.chunks.json: the DestructionChunkSet for the chunks above.
  - a contact sheet (front, side, three-quarter, exploded) at /tmp/cannon/sheet.png.

Coordinates: all geometry is written in glTF space (x right, y up, z toward the muzzle at rest) and converted
to Blender space on the way in (bl = (x, -z, y)); the glTF exporter (export_yup) maps it back unchanged.

Usage:
  apps/game/scripts/blender-cli.sh -b --python-exit-code 1 -P apps/game/scripts/blender-peak-cannon.py
Env (optional): PEAK_CANNON_OUT_DIR, PEAK_CANNON_CHUNKS_JSON, PEAK_CANNON_SCRATCH (default /tmp/cannon).
"""
from __future__ import annotations

import json
import math
import os
import struct
import subprocess
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

REPO = Path(__file__).resolve().parents[3]
OUT_DIR = Path(os.environ.get("PEAK_CANNON_OUT_DIR", REPO / "apps/game/public/models/destruction/cannon"))
OUT_GLTF = OUT_DIR / "cannon.gltf"
OUT_CHUNKS_GLB = OUT_DIR / "cannon_chunks.glb"
OUT_CHUNKS_JSON = Path(os.environ.get("PEAK_CANNON_CHUNKS_JSON", REPO / "apps/game/public/data/destruction/cannon.chunks.json"))
SCRATCH = Path(os.environ.get("PEAK_CANNON_SCRATCH", "/tmp/cannon"))
TEX_DIR = REPO / "apps/game/public/models/props"
CONTACT = SCRATCH / "sheet.png"
PUB_PREFIX = "/models/destruction/cannon/"

# Dimensions (m), from cannonModel.ts: TRUNNION_Y 0.9, BARREL_LEN 1.8, MUZZLE_Z 1.5, WHEEL_R 0.45, WHEEL_X 0.55.
PIVOT = (0.0, 0.9, 0.0)
WHEEL_HUB = {"cannon_wheel_l": (-0.55, 0.45, 0.0), "cannon_wheel_r": (0.55, 0.45, 0.0)}
MUZZLE_LOCAL = (0.0, 0.0, 1.5)
BEVEL = 0.012
# Full-cannon bounds, from the geometry above (tyre x +-0.64, hub x +-0.68, top 1.10 at the breech cap, handspike tail z -2.45, muzzle ring z 1.525).
EXPECTED_MIN = (-0.68, 0.0, -2.45)
EXPECTED_MAX = (0.68, 1.10, 1.525)
BOUNDS_TOL = 0.02
TRI_BUDGET = 4000
CHUNK_IDS = [
    "cannon_barrel",
    "cannon_carriage",
    "cannon_cheek_l",
    "cannon_cheek_r",
    "cannon_wheel_l",
    "cannon_wheel_r",
    "cannon_trail",
]
REQUIRED_NODES = ["cannon_root", "cannon_pivot", "cannon_muzzle", *CHUNK_IDS]


def gl2b(p) -> Vector:
    """glTF point to Blender space (proper rotation: x stays, y -> z, z -> -y)."""
    return Vector((p[0], -p[2], p[1]))


def b2gl(v) -> tuple[float, float, float]:
    return (v.x, v.z, -v.y)


def rot_z_to(axis_gl) -> Matrix:
    """Rotation taking local +Z to the glTF axis (given in glTF space), as a 4x4 in Blender space."""
    a = gl2b(axis_gl).normalized()
    return Vector((0.0, 0.0, 1.0)).rotation_difference(a).to_matrix().to_4x4()


def lin(c: float) -> float:
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_lin(h: int) -> tuple[float, float, float]:
    return tuple(lin(((h >> s) & 255) / 255.0) for s in (16, 8, 0))


def avg_tex_lin(name: str) -> tuple[float, float, float]:
    """Mean colour of a shipped texture (the lab's wood and metal maps), linear. Read raw, then decoded as sRGB."""
    img = bpy.data.images.load(str(TEX_DIR / name), check_existing=False)
    img.colorspace_settings.name = "Non-Color"
    buf = np.empty(len(img.pixels), dtype=np.float32)
    img.pixels.foreach_get(buf)
    bpy.data.images.remove(img)
    mean = buf.reshape(-1, 4)[:, :3].mean(axis=0)
    return tuple(lin(float(c)) for c in mean)


def make_mat(name: str, rgb, rough: float, metal: float):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*rgb, 1.0)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    return m


def make_mats() -> dict:
    wood_c = avg_tex_lin("T_WoodTrim_BaseColor.png")
    metal_c = avg_tex_lin("T_Trim_Metal_BaseColor.png")
    # Same as cannonModel.ts: bronze is the metal map multiplied by the 0xc9a26b tint; iron is the metal map.
    bronze_c = tuple(m * t for m, t in zip(metal_c, hex_lin(0xC9A26B)))
    print("base colours (linear) wood", wood_c, "iron", metal_c, "bronze", bronze_c)
    return {
        "wood": make_mat("cannon_wood", wood_c, 0.85, 0.0),
        "iron": make_mat("cannon_iron", metal_c, 0.55, 0.0),
        "bronze": make_mat("cannon_bronze", bronze_c, 0.55, 0.0),
    }


def barrel_radius(zc: float) -> float:
    """Taper of the barrel at barrel-centre local zc (cannonModel.ts barrelRadius)."""
    return 0.18 + (0.13 - 0.18) * ((zc + 0.9) / 1.8)


def mark(bm):
    # Element sets, not counts: bmesh reuses freed slots, so new geometry is not always at the end of the list.
    return set(bm.verts), set(bm.edges), set(bm.faces)


def new_geom(bm, m):
    v0, e0, f0 = m
    return list(set(bm.verts) - v0), list(set(bm.edges) - e0), list(set(bm.faces) - f0)


def bevel_edges(bm, edges, seg: int) -> None:
    if edges:
        bmesh.ops.bevel(
            bm,
            geom=edges,
            offset=BEVEL,
            offset_type="OFFSET",
            segments=seg,
            profile=0.5,
            affect="EDGES",
            clamp_overlap=True,
        )


class Part:
    """One named part: a single bmesh in Blender space, with its material slots."""

    def __init__(self, name: str, mats: dict):
        self.name = name
        self.bm = bmesh.new()
        self.mats = mats
        self.slots: list = []

    def _tag(self, faces, mat) -> None:
        if mat not in self.slots:
            self.slots.append(mat)
        idx = self.slots.index(mat)
        for f in faces:
            f.material_index = idx

    def box(self, c, size, mat, rot_x: float = 0.0, bevel: bool = True) -> None:
        m = mark(self.bm)
        bmesh.ops.create_cube(self.bm, size=1.0)
        verts, edges, faces = new_geom(self.bm, m)
        # Unit cube -> size (glTF x, y, z = Blender x, z, y), rotated about the glTF X axis, then placed.
        mat4 = (
            Matrix.Translation(gl2b(c))
            @ Matrix.Rotation(rot_x, 4, "X")
            @ Matrix.Diagonal(Vector((size[0], size[2], size[1], 1.0)))
        )
        bmesh.ops.transform(self.bm, matrix=mat4, verts=verts)
        self._tag(faces, self.mats[mat])
        if bevel:
            bevel_edges(self.bm, edges, 2)

    def cyl(self, c, axis, r1, r2, depth, seg, mat, bevel: bool = True) -> None:
        """Cylinder (cone when r1 != r2) along glTF `axis`, centred on c. r1 is at the -axis end."""
        m = mark(self.bm)
        bmesh.ops.create_cone(
            self.bm, cap_ends=True, cap_tris=False, segments=seg, radius1=r1, radius2=r2, depth=depth
        )
        verts, edges, faces = new_geom(self.bm, m)
        bmesh.ops.transform(self.bm, matrix=Matrix.Translation(gl2b(c)) @ rot_z_to(axis), verts=verts)
        self._tag(faces, self.mats[mat])
        if bevel:
            # Rim only: edges between a side quad and an n-gon cap.
            rim = [e for e in edges if any(len(f.verts) > 4 for f in e.link_faces)]
            bevel_edges(self.bm, rim, 1)

    def torus(self, c, axis, big_r, tube_r, nu, nv, mat) -> None:
        m = mark(self.bm)
        grid = []
        for i in range(nu):
            u = 2 * math.pi * i / nu
            row = []
            for j in range(nv):
                v = 2 * math.pi * j / nv
                rr = big_r + tube_r * math.cos(v)
                row.append(self.bm.verts.new((rr * math.cos(u), rr * math.sin(u), tube_r * math.sin(v))))
            grid.append(row)
        for i in range(nu):
            for j in range(nv):
                self.bm.faces.new(
                    (
                        grid[i][j],
                        grid[(i + 1) % nu][j],
                        grid[(i + 1) % nu][(j + 1) % nv],
                        grid[i][(j + 1) % nv],
                    )
                )
        verts, _, faces = new_geom(self.bm, m)
        bmesh.ops.transform(self.bm, matrix=Matrix.Translation(gl2b(c)) @ rot_z_to(axis), verts=verts)
        self._tag(faces, self.mats[mat])

    def open_edges(self) -> int:
        return sum(1 for e in self.bm.edges if len(e.link_faces) != 2)

    def tris(self) -> int:
        return sum(len(f.verts) - 2 for f in self.bm.faces)

    def bounds(self):
        pts = [b2gl(v.co) for v in self.bm.verts]
        mn = tuple(min(p[i] for p in pts) for i in range(3))
        mx = tuple(max(p[i] for p in pts) for i in range(3))
        return mn, mx


def build_parts(mats: dict) -> dict[str, Part]:
    """Every part in glTF space (absolute positions), before origins are applied."""
    parts: dict[str, Part] = {}

    # Barrel: tapered tube from the breech (z -0.3) to the muzzle (z 1.5), bands, breech cap, muzzle ring, trunnion.
    b = parts["cannon_barrel"] = Part("cannon_barrel", mats)
    b.cyl((0, PIVOT[1], 0.6), (0, 0, 1), 0.18, 0.13, 1.8, 12, "bronze")
    for zc in (-0.65, -0.05, 0.6):
        r = barrel_radius(zc) + 0.025
        b.cyl((0, PIVOT[1], 0.6 + zc), (0, 0, 1), r, r, 0.07, 14, "bronze")
    b.cyl((0, PIVOT[1], -0.3), (0, 0, 1), 0.2, 0.2, 0.08, 12, "bronze")
    b.cyl((0, PIVOT[1], 1.5), (0, 0, 1), 0.14, 0.14, 0.05, 12, "bronze")
    b.cyl(PIVOT, (1, 0, 0), 0.07, 0.07, 1.2, 8, "iron")

    # Carriage: wooden deck, wedge resting on its rear top, iron axle.
    c = parts["cannon_carriage"] = Part("cannon_carriage", mats)
    c.box((0, 0.55, 0), (0.9, 0.45, 1.6), "wood")
    c.box((0, 0.84, -0.7), (0.3, 0.12, 0.3), "wood")
    c.cyl((0, 0.45, 0), (1, 0, 0), 0.05, 0.05, 1.2, 8, "iron")

    # Cheeks: wooden side plates, raised to carry the trunnion.
    for side, sx in (("l", -0.48), ("r", 0.48)):
        k = parts[f"cannon_cheek_{side}"] = Part(f"cannon_cheek_{side}", mats)
        k.box((sx, 0.69, 0), (0.06, 0.48, 1.5), "wood")

    # Wheels: wooden tyre and three spokes, iron hub. Origin at the hub (the rolling axis).
    for side, sx in (("l", -0.55), ("r", 0.55)):
        w = parts[f"cannon_wheel_{side}"] = Part(f"cannon_wheel_{side}", mats)
        hub = (sx, 0.45, 0.0)
        w.torus(hub, (1, 0, 0), 0.36, 0.09, 18, 8, "wood")
        w.cyl(hub, (1, 0, 0), 0.1, 0.1, 0.26, 10, "iron")
        for k in range(3):
            w.box(hub, (0.1, 0.9, 0.05), "wood", rot_x=k * math.pi / 3)

    # Trail: wooden beam from the carriage rear and the iron handspike that runs back from it.
    t = parts["cannon_trail"] = Part("cannon_trail", mats)
    t.box((0, 0.46, -1.5), (0.12, 0.14, 1.4), "wood")
    t.cyl((0.35, 0.45, -1.65), (0, 0, 1), 0.03, 0.03, 1.6, 6, "iron")
    return parts


def check_parts(parts: dict[str, Part]) -> dict:
    for name, p in parts.items():
        assert p.open_edges() == 0, f"{name} has open edges: {p.open_edges()}"
    tris = sum(p.tris() for p in parts.values())
    assert tris < TRI_BUDGET, f"triangle budget exceeded: {tris}"
    mins = [p.bounds()[0] for p in parts.values()]
    maxs = [p.bounds()[1] for p in parts.values()]
    mn = tuple(min(m[i] for m in mins) for i in range(3))
    mx = tuple(max(m[i] for m in maxs) for i in range(3))
    for i in range(3):
        span = EXPECTED_MAX[i] - EXPECTED_MIN[i]
        assert abs(mn[i] - EXPECTED_MIN[i]) <= BOUNDS_TOL * span, f"bounds min {mn} vs {EXPECTED_MIN}"
        assert abs(mx[i] - EXPECTED_MAX[i]) <= BOUNDS_TOL * span, f"bounds max {mx} vs {EXPECTED_MAX}"
    return {"tris": tris, "min": mn, "max": mx}


def clear_scene() -> None:
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    for m in list(bpy.data.meshes):
        if m.users == 0:
            bpy.data.meshes.remove(m)


def to_object(part: Part, origin, link_to=None):
    """Finish a part: its origin (given, or the bounding-box centre), mesh local to it, object at the origin."""
    mn, mx = part.bounds()
    if origin is None:
        origin = tuple((mn[i] + mx[i]) / 2 for i in range(3))
    bmesh.ops.translate(part.bm, verts=list(part.bm.verts), vec=-gl2b(origin))
    bmesh.ops.recalc_face_normals(part.bm, faces=list(part.bm.faces))
    mesh = bpy.data.meshes.new(part.name)
    part.bm.to_mesh(mesh)
    part.bm.free()
    for mat in part.slots:
        mesh.materials.append(mat)
    obj = bpy.data.objects.new(part.name, mesh)
    obj.location = gl2b(origin)
    bpy.context.scene.collection.objects.link(obj)
    return obj, mn, mx, tuple(origin)


def empty(name: str, loc_gl, parent=None):
    o = bpy.data.objects.new(name, None)
    o.empty_display_type = "PLAIN_AXES"
    o.empty_display_size = 0.12
    o.location = gl2b(loc_gl)
    bpy.context.scene.collection.objects.link(o)
    if parent is not None:
        o.parent = parent
    return o


def build_cannon_scene(mats: dict) -> dict:
    """The cannon as glTF nodes: identity root, pivot and barrel at the trunnion, muzzle under the barrel."""
    clear_scene()
    parts = build_parts(mats)
    stats = check_parts(parts)
    root = empty("cannon_root", (0, 0, 0))
    empty("cannon_pivot", PIVOT, root)
    objs = {}
    bounds = {}
    for name, part in parts.items():
        origin = PIVOT if name == "cannon_barrel" else WHEEL_HUB.get(name)
        obj, mn, mx, _ = to_object(part, origin)
        obj.parent = root
        objs[name] = obj
        bounds[name] = (mn, mx)
    empty("cannon_muzzle", MUZZLE_LOCAL, objs["cannon_barrel"])
    return {"root": root, "objs": objs, "bounds": bounds, "stats": stats}


def export_gltf() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    bpy.ops.export_scene.gltf(
        filepath=str(OUT_GLTF),
        export_format="GLTF_SEPARATE",
        use_selection=False,
        export_yup=True,
        export_apply=False,
        export_materials="EXPORT",
        export_image_format="NONE",
        export_texcoords=False,
        export_normals=True,
        export_cameras=False,
        export_lights=False,
        export_animations=False,
    )


def export_chunks(mats: dict) -> list[dict]:
    """Chunk GLB (one node per part group, origin at its bounding-box centre) and the chunk JSON."""
    clear_scene()
    parts = build_parts(mats)
    defs = []
    objs = []
    for name in CHUNK_IDS:
        obj, mn, mx, org = to_object(parts[name], None)
        objs.append(obj)
        half = [(mx[i] - mn[i]) / 2 for i in range(3)]
        defs.append(
            {
                "id": name,
                "node": name,
                "halfExtents": [round(h, 5) for h in half],
                "localPosition": [round(o, 5) for o in org],
            }
        )
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    OUT_CHUNKS_GLB.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(OUT_CHUNKS_GLB),
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=False,
        export_materials="EXPORT",
        export_image_format="NONE",
        export_texcoords=False,
        export_normals=True,
        export_cameras=False,
        export_lights=False,
        export_animations=False,
    )
    payload = {
        "id": "cannon",
        "intactAsset": PUB_PREFIX + "cannon.gltf",
        "chunksAsset": PUB_PREFIX + "cannon_chunks.glb",
        "chunks": defs,
    }
    OUT_CHUNKS_JSON.parent.mkdir(parents=True, exist_ok=True)
    with open(OUT_CHUNKS_JSON, "w", encoding="utf-8") as f:
        json.dump(payload, f, indent=2)
        f.write("\n")
    return defs


def read_glb_json(path: Path) -> dict:
    data = path.read_bytes()
    magic, version, _length = struct.unpack("<4sII", data[:12])
    assert magic == b"glTF" and version == 2, f"{path} is not glTF 2 binary"
    clen, ctype = struct.unpack("<I4s", data[12:20])
    assert ctype == b"JSON", "first GLB chunk is not JSON"
    return json.loads(data[20 : 20 + clen])


def verify_outputs(defs: list[dict]) -> dict:
    gl = json.loads(OUT_GLTF.read_text(encoding="utf-8"))
    nodes = gl["nodes"]
    names = [n.get("name", "") for n in nodes]
    for req in REQUIRED_NODES:
        assert req in names, f"missing node {req} in cannon.gltf"
    root = nodes[names.index("cannon_root")]
    assert not root.get("translation") and not root.get("rotation") and not root.get("scale"), "root not identity"
    barrel = nodes[names.index("cannon_barrel")]
    muzzle_idx = names.index("cannon_muzzle")
    assert muzzle_idx in barrel.get("children", []), "cannon_muzzle is not under cannon_barrel"
    chunk_names = [n.get("name", "") for n in read_glb_json(OUT_CHUNKS_GLB)["nodes"]]
    ids = [d["id"] for d in defs]
    assert sorted(chunk_names) == sorted(ids), f"chunk nodes {chunk_names} != json ids {ids}"
    assert len(ids) == 7, "expected 7 chunks"
    return {"gltf_nodes": names, "chunk_nodes": chunk_names}


def setup_render(scn) -> None:
    try:
        scn.render.engine = "BLENDER_EEVEE"
    except TypeError:
        scn.render.engine = "BLENDER_WORKBENCH"
    scn.render.resolution_x = 640
    scn.render.resolution_y = 480
    scn.render.image_settings.file_format = "PNG"
    scn.view_settings.view_transform = "Standard"
    world = bpy.data.worlds.new("preview_world")
    world.use_nodes = True
    bg = world.node_tree.nodes["Background"]
    bg.inputs[0].default_value = (0.62, 0.62, 0.64, 1.0)
    bg.inputs[1].default_value = 1.0
    scn.world = world
    ground_mat = make_mat("preview_ground", (0.3, 0.28, 0.25), 0.9, 0.0)
    bpy.ops.mesh.primitive_plane_add(size=12.0, location=(0, 0, 0))
    bpy.context.active_object.data.materials.append(ground_mat)
    for name, rot, energy in (
        ("key", (math.radians(50), 0.0, math.radians(30)), 3.5),
        ("fill", (math.radians(65), 0.0, math.radians(-140)), 1.2),
    ):
        ld = bpy.data.lights.new(name, "SUN")
        ld.energy = energy
        lo = bpy.data.objects.new(name, ld)
        lo.rotation_euler = rot
        scn.collection.objects.link(lo)


def camera(scn, name: str, pos, target):
    cam = bpy.data.cameras.new(name)
    cam.lens = 45
    o = bpy.data.objects.new(name, cam)
    scn.collection.objects.link(o)
    o.location = gl2b(pos)
    d = gl2b(target) - o.location
    o.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    return o


def render_contact_sheet(mats: dict, bounds: dict) -> None:
    scn = bpy.context.scene
    SCRATCH.mkdir(parents=True, exist_ok=True)
    scene = build_cannon_scene(mats)
    setup_render(scn)
    target = (0.0, 0.55, -0.46)
    views = [
        ("front", (0.0, 1.1, 6.0)),
        ("side", (6.0, 1.0, -0.46)),
        ("three_quarter", (4.2, 2.8, 3.8)),
    ]
    shots = []
    for name, pos in views:
        scn.camera = camera(scn, f"cam_{name}", pos, target)
        scn.render.filepath = str(SCRATCH / f"view_{name}.png")
        bpy.ops.render.render(write_still=True)
        shots.append(SCRATCH / f"view_{name}.png")
    # Exploded: every top-level part pushed away from the cannon centre; children (the muzzle) follow the barrel.
    centre = Vector(target)
    for name, obj in scene["objs"].items():
        mn, mx = scene["bounds"][name]
        pc = Vector(tuple((mn[i] + mx[i]) / 2 for i in range(3)))
        obj.location = obj.location + gl2b((pc - centre) * 0.8)
    scn.camera = camera(scn, "cam_exploded", (-3.6, 2.8, -3.2), target)
    scn.render.filepath = str(SCRATCH / "view_exploded.png")
    bpy.ops.render.render(write_still=True)
    shots.append(SCRATCH / "view_exploded.png")
    ff = [
        "ffmpeg", "-y", "-loglevel", "error",
        "-i", str(shots[0]), "-i", str(shots[1]), "-i", str(shots[2]), "-i", str(shots[3]),
        "-filter_complex", "[0][1]hstack[t];[2][3]hstack[b];[t][b]vstack",
        str(CONTACT),
    ]
    subprocess.run(ff, check=True)
    print("contact sheet", CONTACT)


def main() -> None:
    mats = make_mats()
    scene = build_cannon_scene(mats)
    stats = scene["stats"]
    print("tris", stats["tris"], "min", stats["min"], "max", stats["max"])
    export_gltf()
    defs = export_chunks(mats)
    checks = verify_outputs(defs)
    print("gltf nodes", checks["gltf_nodes"])
    print("chunks", [d["id"] for d in defs])
    render_contact_sheet(mats, scene["bounds"])
    print("RESULT", json.dumps({"tris": stats["tris"], "min": stats["min"], "max": stats["max"], "chunks": len(defs)}))


main()
