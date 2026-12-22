"""
Peak destruction house: offline cut of a kit roof into 6 flat-lying sections + its gable.

The cut is done on the raw glTF arrays (not through Blender import/export), so the kit's
authored normals, UVs and material settings survive untouched. Blender supplies polygon
tessellation, texture downscaling and the contact-sheet render.

Usage:
  PEAK_ROOF_KIT_DIR=refs/assets/environment/Quaternius_Medieval_Village_MegaKit_glTF/glTF \\
  PEAK_ROOF_OUT_DIR=apps/game/public/models/destruction/house \\
  PEAK_ROOF_CONTACT=/tmp/roof_contact.png \\
  apps/game/scripts/blender-cli.sh -b --python-exit-code 1 -P apps/game/scripts/blender-peak-chunk-roof.py

Env:
  PEAK_ROOF_KIT_DIR - required, folder with Roof_RoundTiles_4x6 and Roof_Front_Brick4
  PEAK_ROOF_OUT_DIR - required, sibling of the wall/ folder that ships the shared textures
  PEAK_ROOF_CONTACT - optional contact sheet PNG
"""
from __future__ import annotations

import json
import math
import os
import shutil
from collections import Counter, defaultdict
from pathlib import Path

import bpy
import numpy as np
from mathutils import Quaternion, Vector
from mathutils.geometry import tessellate_polygon

KIT = Path(os.environ["PEAK_ROOF_KIT_DIR"]).resolve()
OUT = Path(os.environ["PEAK_ROOF_OUT_DIR"]).resolve()
CONTACT = os.environ.get("PEAK_ROOF_CONTACT", "")

ROOF, GABLE, SECTIONS = "Roof_RoundTiles_4x6", "Roof_Front_Brick4", "Roof_4x6_Sections"
WOOD, TILES = "MI_WoodTrim", "MI_RoundTiles"
CUT_Z = (-1.0, 1.0)
# A part that pokes past a cut by less than this stays whole instead of leaving a sliver.
SLIVER_M = 0.15
TEXTURE_PX = 1024
MAX_TRIS_RATIO = 1.5
BOUNDS_TOL = 0.02
# Light plank band of T_WoodTrim (0..0.3 in V); cut faces read as fresh wood.
CAP_UV_PER_M, CAP_V0, CAP_V1 = 0.5, 0.015, 0.295


# --- glTF in -----------------------------------------------------------------
# A corner is one row: position(3) normal(3) uv(2). A triangle is a (3, 8) array.


def read_tris(name: str) -> dict[str, np.ndarray]:
    doc = json.loads((KIT / f"{name}.gltf").read_text())
    blob = (KIT / f"{name}.bin").read_bytes()

    def accessor(i: int) -> np.ndarray:
        a = doc["accessors"][i]
        view = doc["bufferViews"][a["bufferView"]]
        width = {"SCALAR": 1, "VEC2": 2, "VEC3": 3}[a["type"]]
        dtype = {5126: "<f4", 5123: "<u2"}[a["componentType"]]
        offset = view.get("byteOffset", 0) + a.get("byteOffset", 0)
        return np.frombuffer(blob, dtype, a["count"] * width, offset).reshape(-1, width)

    out = {}
    for prim in doc["meshes"][0]["primitives"]:
        # TEXCOORD_1 is unused by the materials; without it the wood batches with the wall kit.
        attrs = [accessor(prim["attributes"][k]) for k in ("POSITION", "NORMAL", "TEXCOORD_0")]
        corners = np.hstack(attrs).astype(np.float64)
        out[doc["materials"][prim["material"]]["name"]] = corners[accessor(prim["indices"]).reshape(-1, 3)]
    return out


def key(p) -> tuple:
    return tuple(int(v) for v in np.round(np.asarray(p[:3]) * 1e4))


def islands(tris: np.ndarray) -> list[np.ndarray]:
    parent: dict[tuple, tuple] = {}

    def find(a):
        while parent.setdefault(a, a) != a:
            a = parent[a]
        return a

    for t in tris:
        root = find(key(t[0]))
        for c in t[1:]:
            parent[find(key(c))] = root
    groups = defaultdict(list)
    for t in tris:
        groups[find(key(t[0]))].append(t)
    return [np.array(g) for g in groups.values()]


# --- cutting -----------------------------------------------------------------


def clip(tris: np.ndarray, axis: int, at: float, sign: int):
    """Keep the side where sign * (p[axis] - at) >= 0. Returns (tris, cut segments)."""
    kept, segments = [], []
    for t in tris:
        d = sign * (t[:, axis] - at)
        d[np.abs(d) < 1e-6] = 0.0
        if d.min() >= 0:
            if d.max() > 0:
                kept.append(t)
            continue
        if d.max() <= 0:
            continue
        poly, on_plane = [], []
        for i in range(3):
            j = (i + 1) % 3
            if d[i] >= 0:
                poly.append(t[i])
                if d[i] == 0:
                    on_plane.append(t[i])
            if d[i] * d[j] < 0:
                # Interpolate from the kept side so both triangles on an edge agree.
                a, b = (i, j) if d[i] > 0 else (j, i)
                c = t[a] + (t[b] - t[a]) * (d[a] / (d[a] - d[b]))
                c[axis] = at
                c[3:6] /= np.linalg.norm(c[3:6])
                poly.append(c)
                on_plane.append(c)
        kept += [np.array([poly[0], poly[i], poly[i + 1]]) for i in range(1, len(poly) - 1)]
        if len(on_plane) == 2:
            segments.append((on_plane[0][:3], on_plane[1][:3]))
    return (np.array(kept) if kept else np.zeros((0, 3, 8))), segments


def chains(segments) -> tuple[list, list]:
    """Join cut segments into (closed loops, open chains) of points."""
    points, links = {}, defaultdict(list)
    for a, b in segments:
        ka, kb = key(a), key(b)
        if ka == kb or kb in links[ka]:
            continue
        points[ka], points[kb] = a, b
        links[ka].append(kb)
        links[kb].append(ka)
    closed, opened = [], []
    # Odd-degree ends first, so an open chain is walked from its end.
    for start in sorted(links, key=lambda k: (len(links[k]) % 2 == 0, k)):
        while links[start]:
            path = [start]
            while links[path[-1]]:
                nxt = min(links[path[-1]])
                links[path[-1]].remove(nxt)
                links[nxt].remove(path[-1])
                path.append(nxt)
                if nxt == start:
                    break
            pts = [points[k] for k in path]
            if path[0] == path[-1]:
                closed.append(pts[:-1])
            else:
                opened.append(pts)
    return closed, opened


def drop_collinear(pts: np.ndarray) -> np.ndarray:
    before, after = pts - np.roll(pts, 1, axis=0), np.roll(pts, -1, axis=0) - pts
    turn = np.linalg.norm(np.cross(before, after), axis=1)
    return pts[turn > 1e-3 * np.linalg.norm(before, axis=1) * np.linalg.norm(after, axis=1)]


def cap_tris(polygon, normal, grain) -> list[np.ndarray]:
    """Fill a planar polygon with wood, grain running along `grain`."""
    pts = drop_collinear(np.array(polygon))
    normal, grain = np.array(normal, float), np.array(grain, float)
    across = np.cross(normal, grain)
    u, v = pts @ grain, pts @ across
    v = (v - v.min()) * CAP_UV_PER_M + CAP_V0
    if v.max() > CAP_V1:  # taller than the plank band: squeeze rather than bleed into the next trim
        v = CAP_V0 + (v - CAP_V0) * (CAP_V1 - CAP_V0) / (v.max() - CAP_V0)
    rows = np.hstack([pts, np.tile(normal, (len(pts), 1)), np.stack([u * CAP_UV_PER_M, v], 1)])
    out = []
    for tri in tessellate_polygon([[Vector(p) for p in pts]]):
        t = rows[list(tri)]
        n = np.cross(t[1, :3] - t[0, :3], t[2, :3] - t[0, :3])
        if np.linalg.norm(n) < 1e-9:
            continue
        out.append(t if n @ normal > 0 else t[::-1])
    return out


def ridge_cap(tile_sheet: np.ndarray, side: int, y_soffit: float) -> list[np.ndarray]:
    """Close the slope at the ridge: from the tile sheet's wavy top edge down to the soffit boards."""
    count = Counter(
        frozenset((key(t[i]), key(t[(i + 1) % 3]))) for t in tile_sheet for i in range(3)
    )
    out = []
    for t in tile_sheet:
        for i in range(3):
            a, b = t[i, :3], t[(i + 1) % 3, :3]
            if count[frozenset((key(a), key(b)))] != 1:
                continue
            if max(abs(a[0]), abs(b[0])) > 0.2 or min(a[1], b[1]) < 3.0 or abs(a[2] - b[2]) < 1e-4:
                continue
            quad = np.array([a, b, [0, y_soffit, b[2]], [0, y_soffit, a[2]]])
            n = np.cross(quad[1] - quad[0], quad[2] - quad[0])
            n /= np.linalg.norm(n)
            if n[0] * side > 0:
                n, quad = -n, quad[::-1]
            uv = np.stack([quad[:, 2] * CAP_UV_PER_M, CAP_V0 + (quad[:, 1] - y_soffit) * 0.35], 1)
            rows = np.hstack([quad, np.tile(n, (4, 1)), uv])
            out += [rows[[0, 1, 2]], rows[[0, 2, 3]]]
    return out


def cut_roof(kit: dict[str, np.ndarray]) -> dict[str, dict[str, np.ndarray]]:
    parts = [(mat, isl) for mat in (WOOD, TILES) for isl in islands(kit[mat])]
    sections = {}
    for side, tag in ((-1, "l"), (1, "r")):
        slope = []  # (material, tris, role)
        for mat, tris in parts:
            lo, hi = tris[:, :, 0].min(), tris[:, :, 0].max()
            if mat == TILES and hi - lo < 1.0:
                # Ridge tiles stay whole and all ride the right slope.
                if side == 1:
                    slope.append((mat, tris, "ridge"))
                continue
            if (hi if side == 1 else -lo) < SLIVER_M:
                continue  # soffit boards of the other slope, poking just past the ridge
            clipped, segments = clip(tris, 0, 0.0, side)
            role = "tiles" if mat == TILES else "wood"
            if role == "wood" and min(-lo, hi) < SLIVER_M and hi - lo > 1.0:
                role = "soffit"
            slope.append((mat, clipped, role))
            if role == "wood" and segments:
                loops, opened = chains(segments)
                assert loops and not opened, f"beam is not closed at the ridge ({tag})"
                for loop in loops:
                    slope.append((WOOD, np.array(cap_tris(loop, (-side, 0, 0), (0, 0, 1))), "wood"))
        assert [r for _, _, r in slope].count("soffit") == 1 and [r for _, _, r in slope].count("tiles") == 1
        soffit = next(t for _, t, r in slope if r == "soffit")
        sheet = next(t for _, t, r in slope if r == "tiles")
        slope_dir = np.array([side * 0.6, -0.8, 0.0])

        for bay, (z0, z1) in enumerate(((None, CUT_Z[0]), CUT_Z, (CUT_Z[1], None))):
            got = {WOOD: [], TILES: []}
            edges = {}  # (role, plane) -> open cut chain
            for mat, tris, role in slope:
                for at, sign in ((z0, 1), (z1, -1)):
                    if at is None or not len(tris):
                        continue
                    lo, hi = tris[:, :, 2].min(), tris[:, :, 2].max()
                    inside, outside = (hi - at, at - lo) if sign == 1 else (at - lo, hi - at)
                    if inside < SLIVER_M:
                        tris = tris[:0]
                        continue
                    if outside < SLIVER_M:
                        continue
                    tris, segments = clip(tris, 2, at, sign)
                    loops, opened = chains(segments)
                    for loop in loops:
                        got[WOOD] += cap_tris(loop, (0, 0, -sign), slope_dir)
                    if role in ("soffit", "tiles"):
                        assert len(opened) == 1, f"{tag}{bay} {role}: {len(opened)} chains"
                        chain = opened[0]
                        edges[role, at] = chain if chain[0][1] > chain[-1][1] else chain[::-1]
                    else:
                        assert not opened, f"{tag}{bay} {role}: uncapped cut"
                got[mat] += list(tris)
                if role == "tiles":
                    got[WOOD] += ridge_cap(tris, side, float(soffit[:, :, 1].max()))
            for at, sign in ((z0, 1), (z1, -1)):
                if at is not None:
                    polygon = edges["tiles", at] + edges["soffit", at][::-1]
                    got[WOOD] += cap_tris(polygon, (0, 0, -sign), slope_dir)
            sections[f"roof_{tag}_{bay}"] = {m: np.array(t) for m, t in got.items()}
    return sections


# --- laying flat -------------------------------------------------------------


def rot_z(a: float) -> np.ndarray:
    c, s = math.cos(a), math.sin(a)
    return np.array([[c, -s, 0], [s, c, 0], [0, 0, 1.0]])


def lay_flat(section: dict[str, np.ndarray], side: int):
    """Move a section into its own frame: outward normal = +Y, thinnest slab, centred."""
    pts = np.vstack([t.reshape(-1, 8)[:, :3] for t in section.values()])
    angles = -side * np.radians(np.arange(30, 75, 0.01))
    # Local Y of every point for every candidate angle.
    height = np.outer(np.cos(angles), pts[:, 1]) - np.outer(np.sin(angles), pts[:, 0])
    angle = float(angles[np.argmin(np.ptp(height, axis=1))])
    rot = rot_z(angle)
    local = pts @ rot
    centre = (local.min(0) + local.max(0)) / 2
    flat = {}
    for mat, tris in section.items():
        t = tris.copy()
        t[:, :, :3] = t[:, :, :3] @ rot - centre
        t[:, :, 3:6] = t[:, :, 3:6] @ rot
        flat[mat] = t
    pose = {
        "position": [round(float(v), 6) for v in rot @ centre],
        "rotation": [0, 0, round(math.sin(angle / 2), 8), round(math.cos(angle / 2), 8)],
        "halfExtents": [round(float(v), 5) for v in np.ptp(local, axis=0) / 2],
    }
    return flat, pose


# --- glTF out ----------------------------------------------------------------


def shared_uri(uri: str) -> str:
    return uri if (OUT / uri).is_file() else f"../wall/{uri}"


def write_gltf(flat: dict[str, dict[str, np.ndarray]]) -> tuple[str, bytes]:
    """Kit document (materials, textures, samplers, images) with our meshes swapped in."""
    kit = json.loads((KIT / f"{ROOF}.gltf").read_text())
    material_index = {m["name"]: i for i, m in enumerate(kit["materials"])}
    blob, views, accessors, meshes = bytearray(), [], [], []

    def add(data: np.ndarray, kind: str, target: int, bounds=False) -> int:
        views.append({"buffer": 0, "byteOffset": len(blob), "byteLength": data.nbytes, "target": target})
        blob.extend(data.tobytes())
        blob.extend(b"\0" * (-len(blob) % 4))
        acc = {
            "bufferView": len(views) - 1,
            "componentType": 5123 if data.dtype == np.dtype("<u2") else 5126,
            "count": len(data),
            "type": kind,
        }
        if bounds:
            acc["min"], acc["max"] = data.min(0).tolist(), data.max(0).tolist()
        accessors.append(acc)
        return len(accessors) - 1

    for name, mats in flat.items():
        prims = []
        for mat, tris in mats.items():
            rows, index = np.unique(tris.reshape(-1, 8).astype("<f4"), axis=0, return_inverse=True)
            assert len(rows) < 65536
            prims.append(
                {
                    "attributes": {
                        "POSITION": add(rows[:, :3].copy(), "VEC3", 34962, True),
                        "NORMAL": add(rows[:, 3:6].copy(), "VEC3", 34962),
                        "TEXCOORD_0": add(rows[:, 6:].copy(), "VEC2", 34962),
                    },
                    "indices": add(index.ravel().astype("<u2"), "SCALAR", 34963),
                    "material": material_index[mat],
                }
            )
        meshes.append({"name": name, "primitives": prims})

    for image in kit["images"]:
        image["uri"] = shared_uri(image["uri"])
    kit["asset"]["generator"] = "blender-peak-chunk-roof.py"
    kit["scenes"] = [{"name": "Scene", "nodes": list(range(len(meshes)))}]
    kit["nodes"] = [{"mesh": i, "name": m["name"]} for i, m in enumerate(meshes)]
    kit["meshes"], kit["accessors"], kit["bufferViews"] = meshes, accessors, views
    kit["buffers"] = [{"byteLength": len(blob), "uri": f"{SECTIONS}.bin"}]
    return json.dumps(kit, indent=1) + "\n", bytes(blob)


def write_textures() -> None:
    for src in sorted(KIT.glob("T_RoundTiles_*.png")):
        img = bpy.data.images.load(str(src))
        img.alpha_mode = "CHANNEL_PACKED"
        img.scale(TEXTURE_PX, TEXTURE_PX)
        img.filepath_raw = str(OUT / src.name)
        img.file_format = "PNG"
        img.save()
        bpy.data.images.remove(img)


def write_gable() -> None:
    doc = json.loads((KIT / f"{GABLE}.gltf").read_text())
    for image in doc["images"]:
        image["uri"] = shared_uri(image["uri"])
    (OUT / f"{GABLE}.gltf").write_text(json.dumps(doc, indent=1) + "\n")
    shutil.copyfile(KIT / f"{GABLE}.bin", OUT / f"{GABLE}.bin")


# --- checks ------------------------------------------------------------------


def check(kit, flat, poses) -> None:
    source = np.vstack([t.reshape(-1, 8)[:, :3] for t in kit.values()])
    placed = []
    for pose in poses:
        rot = rot_z(2 * math.atan2(pose["rotation"][2], pose["rotation"][3]))
        for tris in flat[pose["node"]].values():
            placed.append(tris.reshape(-1, 8)[:, :3] @ rot.T + pose["position"])
    placed = np.vstack(placed)
    size = np.ptp(source, axis=0)
    drift = max(np.abs((f(placed, axis=0) - f(source, axis=0)) / size).max() for f in (np.min, np.max))
    assert drift < BOUNDS_TOL, f"bounds drift {drift:.4f}"

    before = sum(len(t) for t in kit.values())
    per_section = {n: sum(len(t) for t in m.values()) for n, m in flat.items()}
    ratio = sum(per_section.values()) / before
    assert ratio <= MAX_TRIS_RATIO, f"triangle ratio {ratio:.3f}"

    for path in (OUT / f"{SECTIONS}.gltf", OUT / f"{GABLE}.gltf"):
        doc = json.loads(path.read_text())
        for entry in doc["images"] + doc["buffers"]:
            assert (path.parent / entry["uri"]).is_file(), f"{path.name}: missing {entry['uri']}"
    print("CHECKS ok", json.dumps({"bounds_drift": round(float(drift), 6), "tris_ratio": round(ratio, 3), "tris": per_section}))


# --- contact sheet -----------------------------------------------------------


def to_blender(p) -> Vector:
    return Vector((p[0], -p[2], p[1]))


def render_contact(poses) -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene

    def load(path: Path) -> list:
        bpy.ops.import_scene.gltf(filepath=str(path))
        return list(bpy.context.selected_objects)

    def place_sections(offset: Vector, spread: float) -> None:
        objects = {o.name.split(".")[0]: o for o in load(OUT / f"{SECTIONS}.gltf")}
        for pose in poses:
            ob = objects[pose["node"]]
            x, y, z, w = pose["rotation"]
            ob.rotation_mode = "QUATERNION"
            ob.rotation_quaternion = Quaternion((w, x, -z, y))
            p = to_blender(pose["position"])
            ob.location = p + offset + Vector((p.x, p.y, 0)) * spread

    for ob in load(KIT / f"{ROOF}.gltf"):
        ob.location.x = -9
    place_sections(Vector((0, 0, 0)), 0)
    place_sections(Vector((12, 0, 0)), 0.6)
    for z, turn in ((3.0, 0), (-3.0, math.pi)):
        for ob in load(OUT / f"{GABLE}.gltf"):
            ob.rotation_mode = "XYZ"
            ob.location = to_blender((0, 0, z))
            ob.rotation_euler = (0, 0, turn)

    world = bpy.data.worlds.new("w")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.6, 0.65, 0.75, 1)
    scene.world = world
    for energy, rot in ((3.0, (0.7, 0.3, 0.5)), (1.0, (2.6, 0.4, 0))):
        sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
        sun.data.energy, sun.rotation_euler = energy, rot
        scene.collection.objects.link(sun)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    scene.collection.objects.link(cam)
    scene.camera = cam
    scene.view_settings.view_transform = "Standard"
    width, height = 1600, 640
    scene.render.resolution_x, scene.render.resolution_y = width, height

    shots = (  # eye, target, lens; lens None = orthographic (Blender space)
        ((12, -26, 17), (1.5, 0, 1.4), None),  # original | reassembled + gables | exploded
        ((12, 26, -17), (1.5, 0, 1.4), None),  # the same three from below
        ((18, -11, 7), (12, 0, 1.2), 36),  # exploded close
        ((6, -9, 6), (12, 0, 1.6), 36),  # exploded close, other slope
        ((0.6, 2.2, -1.2), (-0.3, -1.6, 1.9), 18),  # standing inside, looking up
    )
    rows = []
    for i, (eye, target, lens) in enumerate(shots):
        cam.location = eye
        cam.rotation_euler = (Vector(target) - Vector(eye)).to_track_quat("-Z", "Y").to_euler()
        cam.data.type = "PERSP" if lens else "ORTHO"
        cam.data.lens = lens or 50
        cam.data.ortho_scale = 31
        scene.render.filepath = f"{CONTACT}.{i}.png"
        bpy.ops.render.render(write_still=True)
        img = bpy.data.images.load(scene.render.filepath)
        rows.append(np.array(img.pixels[:], np.float32).reshape(height, width, 4))
        os.remove(scene.render.filepath)
    sheet = bpy.data.images.new("sheet", width, height * len(rows))
    sheet.pixels = np.vstack(rows[::-1]).ravel().tolist()  # image rows run bottom-up
    sheet.filepath_raw, sheet.file_format = CONTACT, "PNG"
    sheet.save()


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    write_textures()

    def build():
        kit = read_tris(ROOF)
        flat, poses = {}, []
        for name, section in cut_roof(kit).items():
            flat[name], pose = lay_flat(section, -1 if "_l_" in name else 1)
            poses.append({"node": name, **pose})
        return kit, flat, poses, write_gltf(flat)

    kit, flat, poses, (text, blob) = build()
    assert build()[2:] == (poses, (text, blob)), "rebuild differs"
    (OUT / f"{SECTIONS}.gltf").write_text(text)
    (OUT / f"{SECTIONS}.bin").write_bytes(blob)
    (OUT / "roof_sections.json").write_text(json.dumps(poses, indent=2) + "\n")
    write_gable()
    check(kit, flat, poses)
    if CONTACT:
        render_contact(poses)


if __name__ == "__main__":
    main()
