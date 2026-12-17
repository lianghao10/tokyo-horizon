"""
Blender 5.3.1 High-Detail Tokyo Architectural Buildings, Landmark Tower,
Realistic Foliage & Expressway Gantry Builder for Tokyo Horizon.

Generates multi-material, metric-UV-projected, crevice-AO-baked GLB assets under
public/assets/models/ with zero "white clay" boxy placeholders.
Coordinates: Blender Z-up, car/building front faces +Y / -Y symmetrically around (0,0,0),
grounded strictly at Z = 0.0. Exported with export_yup=True for Three.js.
"""

import math
import os
import random
import bpy
import bmesh
from mathutils import Euler, Matrix, Vector

import build_detailed_trees

ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
RAW_PH_DIR = os.path.join(ROOT_DIR, "raw_assets", "polyhaven")
OUT_MODELS = os.path.join(ROOT_DIR, "public", "assets", "models")
TEX_DIR = os.path.join(ROOT_DIR, "public", "assets", "textures")


def _clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    if not bpy.context.scene.collection:
        col = bpy.data.collections.new("Collection")
        bpy.context.scene.collection.children.link(col)


def _get_bsdf(mat):
    if not mat or not mat.node_tree:
        return None
    return next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)


def _set_bsdf(bsdf, name, val):
    if bsdf and name in bsdf.inputs:
        bsdf.inputs[name].default_value = val


def _make_mat(
    name,
    base_color=(0.35, 0.37, 0.40, 1.0),
    metallic=0.0,
    roughness=0.75,
    coat=0.0,
    alpha=1.0,
    emission=None,
    emission_strength=0.0,
):
    existing = bpy.data.materials.get(name)
    if existing:
        return existing
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = _get_bsdf(mat)
    rgba = base_color if len(base_color) == 4 else (*base_color, 1.0)
    _set_bsdf(bsdf, "Base Color", rgba)
    _set_bsdf(bsdf, "Metallic", float(metallic))
    _set_bsdf(bsdf, "Roughness", float(roughness))
    _set_bsdf(bsdf, "Coat Weight", float(coat))
    _set_bsdf(bsdf, "Coat Roughness", 0.05)
    _set_bsdf(bsdf, "Alpha", float(alpha))
    if emission is not None and emission_strength > 0:
        ec = emission if len(emission) == 4 else (*emission, 1.0)
        _set_bsdf(bsdf, "Emission Color", ec)
        _set_bsdf(bsdf, "Emission Strength", float(emission_strength))
    if alpha < 0.99 and hasattr(mat, "blend_method"):
        mat.blend_method = "BLEND"
    return mat


def _build_arch_materials():
    """Consistent architectural material slots shared across buildings & runtime AssetLoader upgrades."""
    return {
        "WallConcrete": _make_mat("WallConcrete", (0.27, 0.29, 0.33), metallic=0.05, roughness=0.84),
        "WallConcreteDark": _make_mat("WallConcreteDark", (0.14, 0.16, 0.20), metallic=0.08, roughness=0.80),
        "WallBrick": _make_mat("WallBrick", (0.29, 0.16, 0.13), metallic=0.04, roughness=0.78),
        "WallStone": _make_mat("WallStone", (0.35, 0.33, 0.30), metallic=0.04, roughness=0.74),
        "WallPlaster": _make_mat("WallPlaster", (0.40, 0.37, 0.33), metallic=0.02, roughness=0.85),
        "WallMetal": _make_mat("WallMetal", (0.21, 0.24, 0.28), metallic=0.58, roughness=0.45),
        "TrimAluminum": _make_mat("TrimAluminum", (0.48, 0.51, 0.56), metallic=0.85, roughness=0.28),
        "TrimDarkSteel": _make_mat("TrimDarkSteel", (0.10, 0.11, 0.14), metallic=0.80, roughness=0.34),
        "WoodSoffit": _make_mat("WoodSoffit", (0.28, 0.18, 0.11), metallic=0.0, roughness=0.68),
        "GlassCurtain": _make_mat("GlassCurtain", (0.08, 0.13, 0.19), metallic=0.25, roughness=0.08, coat=1.0),
        "GlassOffice": _make_mat("GlassOffice", (0.10, 0.14, 0.18), metallic=0.20, roughness=0.10, coat=0.9),
        "GlassLobby": _make_mat(
            "GlassLobby",
            (0.24, 0.22, 0.20),
            metallic=0.18,
            roughness=0.08,
            coat=1.0,
            emission=(0.95, 0.72, 0.42),
            emission_strength=0.45,
        ),
        "GlassBalcony": _make_mat("GlassBalcony", (0.14, 0.24, 0.30), metallic=0.15, roughness=0.06, alpha=0.62),
        "RoofTar": _make_mat("RoofTar", (0.10, 0.11, 0.13), metallic=0.0, roughness=0.92),
        "SignageTokyo": _make_mat(
            "SignageTokyo",
            (0.85, 0.88, 0.94),
            metallic=0.05,
            roughness=0.35,
            emission=(0.75, 0.85, 1.0),
            emission_strength=0.65,
        ),
        "BeaconRed": _make_mat(
            "BeaconRed",
            (0.85, 0.10, 0.08),
            metallic=0.1,
            roughness=0.2,
            emission=(1.0, 0.14, 0.08),
            emission_strength=3.2,
        ),
        "TrussRed": _make_mat("TrussRed", (0.84, 0.14, 0.08), metallic=0.38, roughness=0.36),
        "TrussWhite": _make_mat("TrussWhite", (0.86, 0.88, 0.91), metallic=0.28, roughness=0.40),
        "TowerGlow": _make_mat(
            "TowerGlow",
            (1.0, 0.58, 0.22),
            metallic=0.10,
            roughness=0.28,
            emission=(1.0, 0.48, 0.14),
            emission_strength=1.8,
        ),
        "TrashGreen": _make_mat("TrashGreen", (0.10, 0.46, 0.24), metallic=0.22, roughness=0.42),
        "VendingRed": _make_mat("VendingRed", (0.74, 0.10, 0.10), metallic=0.36, roughness=0.32),
        "PostboxRed": _make_mat("PostboxRed", (0.82, 0.08, 0.08), metallic=0.42, roughness=0.28),
        "HighwaySignGreen": _make_mat(
            "HighwaySignGreen",
            (0.06, 0.36, 0.21),
            metallic=0.1,
            roughness=0.42,
            emission=(0.15, 0.32, 0.22),
            emission_strength=0.45,
        ),
        "LampGlow": _make_mat(
            "LampGlow",
            (0.95, 0.90, 0.80),
            metallic=0.0,
            roughness=0.2,
            emission=(1.0, 0.86, 0.64),
            emission_strength=2.2,
        ),
        "BarkTrunk": _make_mat("BarkTrunk", (0.20, 0.15, 0.11), metallic=0.0, roughness=0.90),
        "FoliageLeaf": _make_mat("FoliageLeaf", (0.13, 0.26, 0.10), metallic=0.0, roughness=0.76),
        "FoliagePine": _make_mat("FoliagePine", (0.09, 0.20, 0.09), metallic=0.0, roughness=0.80),
        "SignalRed": _make_mat("SignalRed", (0.95, 0.10, 0.08), metallic=0.0, roughness=0.25, emission=(1.0, 0.12, 0.08), emission_strength=2.2),
        "SignalYellow": _make_mat("SignalYellow", (0.98, 0.72, 0.08), metallic=0.0, roughness=0.25, emission=(1.0, 0.72, 0.06), emission_strength=1.8),
        "SignalGreen": _make_mat("SignalGreen", (0.08, 0.92, 0.45), metallic=0.0, roughness=0.25, emission=(0.06, 0.95, 0.48), emission_strength=2.2),
        "BusStopGlass": _make_mat("BusStopGlass", (0.22, 0.34, 0.42), metallic=0.12, roughness=0.06, coat=0.9, alpha=0.52),
        "VendingBlue": _make_mat("VendingBlue", (0.12, 0.30, 0.62), metallic=0.35, roughness=0.36),
        "HazardYellow": _make_mat("HazardYellow", (0.92, 0.70, 0.08), metallic=0.1, roughness=0.45),
        "TunnelVoid": _make_mat("TunnelVoid", (0.010, 0.012, 0.018), metallic=0.0, roughness=0.98),
    }


def _mat_slot(mats_dict, slot_list, slot_map, key):
    if key not in slot_map:
        slot_map[key] = len(slot_list)
        slot_list.append(mats_dict[key])
    return slot_map[key]


def _add_box(bm, uv_layer, col_layer, cx, cy, z0, sx, sy, sz, mat_idx, uv_mode="metric", uv_scale=0.125, ao_mul=1.0):
    """
    Create a crisp sharp-edged box spanning [z0, z0+sz] centered at (cx, cy),
    with true outward normals, metric triplanar UVs, and crevice AO vertex colors.
    """
    hx, hy = sx * 0.5, sy * 0.5
    z1 = z0 + sz
    coords = [
        (cx - hx, cy - hy, z0),
        (cx + hx, cy - hy, z0),
        (cx + hx, cy + hy, z0),
        (cx - hx, cy + hy, z0),
        (cx - hx, cy - hy, z1),
        (cx + hx, cy - hy, z1),
        (cx + hx, cy + hy, z1),
        (cx - hx, cy + hy, z1),
    ]
    verts = [bm.verts.new(c) for c in coords]
    # Outward winding faces
    face_defs = [
        (0, 3, 2, 1),  # bottom (-Z)
        (4, 5, 6, 7),  # top (+Z)
        (0, 1, 5, 4),  # front/south (-Y)
        (2, 3, 7, 6),  # back/north (+Y)
        (0, 4, 7, 3),  # left (-X)
        (1, 2, 6, 5),  # right (+X)
    ]

    for fi, fd in enumerate(face_defs):
        f = bm.faces.new([verts[i] for i in fd])
        f.material_index = mat_idx
        f.smooth = False
        f.normal_update()
        n = f.normal
        # Project UVs in world meters based on dominant face normal
        for loop in f.loops:
            p = loop.vert.co
            if uv_mode == "curtain":
                u = (p.x if abs(n.y) > 0.5 else p.y) / 12.0
                v = p.z / 12.0 if abs(n.z) < 0.5 else p.y / 12.0
            elif uv_mode == "office":
                u = (p.x if abs(n.y) > 0.5 else p.y) / 12.0
                v = p.z / 12.8 if abs(n.z) < 0.5 else p.y / 12.0
            else:
                if abs(n.z) > 0.6:
                    u, v = p.x * uv_scale, p.y * uv_scale
                elif abs(n.y) > 0.6:
                    u, v = p.x * uv_scale, p.z * uv_scale
                else:
                    u, v = p.y * uv_scale, p.z * uv_scale
            loop[uv_layer].uv = (u, v)

            z = max(0.0, p.z)
            t = min(1.0, z / 5.5)
            gnd_ao = 0.64 + 0.36 * (t * t * (3.0 - 2.0 * t))
            if fi == 0:  # downward overhang soffit
                gnd_ao *= 0.68
            ao = max(0.48, min(1.0, gnd_ao * ao_mul))
            loop[col_layer] = (ao, ao, ao, 1.0)
    return verts


def _add_sign_panel(bm, uv_layer, col_layer, cx, cy, z0, sx, sy, sz, mat_idx, tile_u0, tile_v0, tile_u1, tile_v1, face_axis="-Y"):
    """Add a vertical signboard housing mapped strictly to one atlas sub-rectangle."""
    hx, hy = sx * 0.5, sy * 0.5
    z1 = z0 + sz
    verts = [
        bm.verts.new((cx - hx, cy - hy, z0)),
        bm.verts.new((cx + hx, cy - hy, z0)),
        bm.verts.new((cx + hx, cy + hy, z0)),
        bm.verts.new((cx - hx, cy + hy, z0)),
        bm.verts.new((cx - hx, cy - hy, z1)),
        bm.verts.new((cx + hx, cy - hy, z1)),
        bm.verts.new((cx + hx, cy + hy, z1)),
        bm.verts.new((cx - hx, cy + hy, z1)),
    ]
    faces = [
        ((0, 3, 2, 1), False),
        ((4, 5, 6, 7), False),
        ((0, 1, 5, 4), face_axis in ("-Y", "BOTH")),  # -Y
        ((2, 3, 7, 6), face_axis in ("+Y", "BOTH")),  # +Y
        ((0, 4, 7, 3), face_axis == "-X"),            # -X
        ((1, 2, 6, 5), face_axis == "+X"),            # +X
    ]
    uv_quad = [(tile_u0, tile_v0), (tile_u1, tile_v0), (tile_u1, tile_v1), (tile_u0, tile_v1)]
    for fd, is_front in faces:
        f = bm.faces.new([verts[i] for i in fd])
        f.material_index = mat_idx
        f.smooth = False
        for li, loop in enumerate(f.loops):
            if is_front:
                loop[uv_layer].uv = uv_quad[li]
            else:
                loop[uv_layer].uv = (0.02, 0.02)
            loop[col_layer] = (1.0, 1.0, 1.0, 1.0)


def _add_cylinder(bm, uv_layer, col_layer, cx, cy, z0, r_bot, r_top, height, segs, mat_idx, smooth=True, ao_mul=1.0):
    bot_ring = []
    top_ring = []
    for i in range(segs):
        a = (i / segs) * math.pi * 2.0
        ca, sa = math.cos(a), math.sin(a)
        bot_ring.append(bm.verts.new((cx + ca * r_bot, cy + sa * r_bot, z0)))
        top_ring.append(bm.verts.new((cx + ca * r_top, cy + sa * r_top, z0 + height)))

    for i in range(segs):
        ni = (i + 1) % segs
        f = bm.faces.new([bot_ring[i], bot_ring[ni], top_ring[ni], top_ring[i]])
        f.material_index = mat_idx
        f.smooth = smooth
        u0, u1 = i / segs, (i + 1) / segs
        f.loops[0][uv_layer].uv = (u0, 0.0)
        f.loops[1][uv_layer].uv = (u1, 0.0)
        f.loops[2][uv_layer].uv = (u1, height * 0.25)
        f.loops[3][uv_layer].uv = (u0, height * 0.25)
        for loop in f.loops:
            z = max(0.0, loop.vert.co.z)
            t = min(1.0, z / 5.0)
            ao = max(0.55, min(1.0, (0.68 + 0.32 * (t * t * (3.0 - 2.0 * t))) * ao_mul))
            loop[col_layer] = (ao, ao, ao, 1.0)

    f_top = bm.faces.new(top_ring)
    f_top.material_index = mat_idx
    f_top.smooth = False
    for loop in f_top.loops:
        p = loop.vert.co
        loop[uv_layer].uv = (p.x * 0.2, p.y * 0.2)
        loop[col_layer] = (ao_mul, ao_mul, ao_mul, 1.0)


def _add_strut(bm, uv_layer, col_layer, p0, p1, r0, r1, segs, mat_idx, ao_mul=1.0, cap=False):
    """Connect two 3D points with an oriented tapered polygonal steel strut."""
    axis = p1 - p0
    length = axis.length
    if length < 1e-4:
        return
    z_ax = axis / length
    ref = Vector((1.0, 0.0, 0.0)) if abs(z_ax.x) < 0.85 else Vector((0.0, 1.0, 0.0))
    x_ax = z_ax.cross(ref).normalized()
    y_ax = z_ax.cross(x_ax).normalized()

    ring0 = []
    ring1 = []
    for i in range(segs):
        ang = (i / float(segs)) * math.pi * 2.0 + math.pi / float(segs)
        ca, sa = math.cos(ang), math.sin(ang)
        radial = x_ax * ca + y_ax * sa
        ring0.append(bm.verts.new(p0 + radial * r0))
        ring1.append(bm.verts.new(p1 + radial * r1))

    for i in range(segs):
        ni = (i + 1) % segs
        f = bm.faces.new([ring0[i], ring0[ni], ring1[ni], ring1[i]])
        f.material_index = mat_idx
        f.smooth = False
        u0, u1 = i / float(segs), (i + 1) / float(segs)
        f.loops[0][uv_layer].uv = (u0, 0.0)
        f.loops[1][uv_layer].uv = (u1, 0.0)
        f.loops[2][uv_layer].uv = (u1, length * 0.25)
        f.loops[3][uv_layer].uv = (u0, length * 0.25)
        for loop in f.loops:
            z = max(0.0, loop.vert.co.z)
            t = min(1.0, z / 8.0)
            ao = max(0.55, min(1.0, (0.72 + 0.28 * t) * ao_mul))
            loop[col_layer] = (ao, ao, ao, 1.0)

    if cap:
        for rng_verts, rev in ((ring0, True), (ring1, False)):
            verts = list(reversed(rng_verts)) if rev else rng_verts
            fc = bm.faces.new(verts)
            fc.material_index = mat_idx
            fc.smooth = False
            for loop in fc.loops:
                loop[uv_layer].uv = (0.0, 0.0)
                loop[col_layer] = (ao_mul, ao_mul, ao_mul, 1.0)


def _add_rooftop_plant(bm, uv_layer, col_layer, slot, w, d, z_top, has_beacon=True, has_helipad=False):
    parapet = slot("WallConcreteDark")
    roof = slot("RoofTar")
    metal = slot("TrimAluminum")
    dark_steel = slot("TrimDarkSteel")
    beacon = slot("BeaconRed")

    # Roof dark membrane pad
    _add_box(bm, uv_layer, col_layer, 0, 0, z_top, w - 0.8, d - 0.8, 0.14, roof, ao_mul=0.9)
    # Perimeter 0.95m concrete parapet walls
    ph = 0.95
    pt = 0.45
    _add_box(bm, uv_layer, col_layer, 0, -d * 0.5 + pt * 0.5, z_top, w, pt, ph, parapet)
    _add_box(bm, uv_layer, col_layer, 0, d * 0.5 - pt * 0.5, z_top, w, pt, ph, parapet)
    _add_box(bm, uv_layer, col_layer, -w * 0.5 + pt * 0.5, 0, z_top, pt, d - pt * 2, ph, parapet)
    _add_box(bm, uv_layer, col_layer, w * 0.5 - pt * 0.5, 0, z_top, pt, d - pt * 2, ph, parapet)

    # Penthouse mechanical room + louvers
    pw, pd, ph_box = w * 0.34, d * 0.34, 2.8
    _add_box(bm, uv_layer, col_layer, -w * 0.14, d * 0.12, z_top, pw, pd, ph_box, parapet)
    _add_box(bm, uv_layer, col_layer, -w * 0.14, d * 0.12, z_top + ph_box, pw + 0.3, pd + 0.3, 0.25, metal)

    # Twin industrial chiller / HVAC cylindrical fans
    _add_cylinder(bm, uv_layer, col_layer, w * 0.20, -d * 0.16, z_top + 0.14, 1.05, 1.05, 1.45, 12, metal)
    _add_cylinder(bm, uv_layer, col_layer, w * 0.20, d * 0.08, z_top + 0.14, 0.9, 0.9, 1.35, 12, dark_steel)

    if has_helipad:
        hw = min(w, d) * 0.42
        _add_box(bm, uv_layer, col_layer, 0, 0, z_top + 0.16, hw, hw, 0.22, dark_steel)
        _add_box(bm, uv_layer, col_layer, -hw * 0.22, 0, z_top + 0.39, hw * 0.1, hw * 0.52, 0.06, metal)
        _add_box(bm, uv_layer, col_layer, hw * 0.22, 0, z_top + 0.39, hw * 0.1, hw * 0.52, 0.06, metal)
        _add_box(bm, uv_layer, col_layer, 0, 0, z_top + 0.39, hw * 0.44, hw * 0.1, 0.06, metal)

    if has_beacon:
        _add_cylinder(bm, uv_layer, col_layer, -w * 0.14, d * 0.12, z_top + ph_box + 0.25, 0.14, 0.05, 5.8, 8, metal, smooth=True)
        _add_box(bm, uv_layer, col_layer, -w * 0.14, d * 0.12, z_top + ph_box + 6.0, 0.36, 0.36, 0.36, beacon)
        for sx in (-w * 0.46, w * 0.46):
            for sy in (-d * 0.46, d * 0.46):
                _add_box(bm, uv_layer, col_layer, sx, sy, z_top + ph, 0.28, 0.28, 0.28, beacon)


def _add_podium_lobby(bm, uv_layer, col_layer, slot, w, d, podium_h, wall_key="WallStone"):
    """Double-height colonnade podium with recessed warm lit glass lobby & entrance canopy."""
    wall = slot(wall_key)
    dark = slot("WallConcreteDark")
    lobby = slot("GlassLobby")
    steel = slot("TrimDarkSteel")
    wood = slot("WoodSoffit")

    # Plinth
    _add_box(bm, uv_layer, col_layer, 0, 0, 0, w, d, 0.45, dark)
    # Recessed lobby glass box
    _add_box(bm, uv_layer, col_layer, 0, 0, 0.45, w - 1.6, d - 1.6, podium_h - 0.95, lobby, uv_mode="curtain")
    # Structural corner & colonnade piers outside glass
    pw = 1.45
    for sx in (-1, 1):
        for sy in (-1, 1):
            _add_box(bm, uv_layer, col_layer, sx * (w * 0.5 - pw * 0.5), sy * (d * 0.5 - pw * 0.5), 0.45, pw, pw, podium_h - 0.95, wall)
    # Mid-span piers & vertical lobby mullions along X and Y
    if w > 14:
        for sx in (-w * 0.18, w * 0.18):
            _add_box(bm, uv_layer, col_layer, sx, -d * 0.5 + 0.55, 0.45, 0.95, 1.1, podium_h - 0.95, wall)
            _add_box(bm, uv_layer, col_layer, sx, d * 0.5 - 0.55, 0.45, 0.95, 1.1, podium_h - 0.95, wall)
    nx_m = max(3, int(round(w / 3.2)))
    for i in range(1, nx_m):
        mx = -w * 0.5 + (i / nx_m) * w
        _add_box(bm, uv_layer, col_layer, mx, -d * 0.5 + 0.78, 0.45, 0.16, 0.24, podium_h - 0.95, steel)
        _add_box(bm, uv_layer, col_layer, mx, d * 0.5 - 0.78, 0.45, 0.16, 0.24, podium_h - 0.95, steel)
    ny_m = max(2, int(round(d / 3.2)))
    for j in range(1, ny_m):
        my = -d * 0.5 + (j / ny_m) * d
        _add_box(bm, uv_layer, col_layer, -w * 0.5 + 0.78, my, 0.45, 0.24, 0.16, podium_h - 0.95, steel)
        _add_box(bm, uv_layer, col_layer, w * 0.5 - 0.78, my, 0.45, 0.24, 0.16, podium_h - 0.95, steel)
    # Podium cornice slab
    _add_box(bm, uv_layer, col_layer, 0, 0, podium_h - 0.55, w + 0.4, d + 0.4, 0.55, dark)
    # Cantilevered front & rear entrance canopies with warm wood soffit
    for sy in (-1, 1):
        _add_box(bm, uv_layer, col_layer, 0, sy * (d * 0.5 + 1.15), 3.65, min(w * 0.48, 8.6), 2.3, 0.24, steel)
        _add_box(bm, uv_layer, col_layer, 0, sy * (d * 0.5 + 1.12), 3.55, min(w * 0.46, 8.2), 2.15, 0.12, wood, ao_mul=0.85)


def _add_curtain_shaft(bm, uv_layer, col_layer, slot, w, d, z0, height, wall_key="WallConcreteDark", fin_key="TrimAluminum", fin_step=3.2, slab_step=6.0):
    """Recessed glass curtain-wall core surrounded by projecting horizontal floor ribs & vertical mullions."""
    glass = slot("GlassCurtain")
    wall = slot(wall_key)
    fin = slot(fin_key)
    inset = 0.38

    _add_box(bm, uv_layer, col_layer, 0, 0, z0, w - inset * 2, d - inset * 2, height, glass, uv_mode="curtain", ao_mul=0.92)

    # Strong corner piers grounding silhouette
    cw = 1.15
    for sx in (-1, 1):
        for sy in (-1, 1):
            _add_box(bm, uv_layer, col_layer, sx * (w * 0.5 - cw * 0.5), sy * (d * 0.5 - cw * 0.5), z0, cw, cw, height, wall)

    # Horizontal floor spandrel bands every slab_step meters
    num_slabs = max(1, int(height // slab_step))
    for k in range(1, num_slabs + 1):
        sz = z0 + k * slab_step
        if sz >= z0 + height - 0.4:
            continue
        _add_box(bm, uv_layer, col_layer, 0, 0, sz - 0.24, w + 0.18, d + 0.18, 0.48, wall)

    # Protruding vertical architectural fins across front/back and sides
    nx = max(2, int((w - cw * 2) // fin_step))
    for i in range(1, nx):
        fx = -w * 0.5 + cw + (i / nx) * (w - cw * 2)
        _add_box(bm, uv_layer, col_layer, fx, -d * 0.5 + inset * 0.5, z0, 0.20, inset + 0.14, height, fin)
        _add_box(bm, uv_layer, col_layer, fx, d * 0.5 - inset * 0.5, z0, 0.20, inset + 0.14, height, fin)

    ny = max(2, int((d - cw * 2) // fin_step))
    for j in range(1, ny):
        fy = -d * 0.5 + cw + (j / ny) * (d - cw * 2)
        _add_box(bm, uv_layer, col_layer, -w * 0.5 + inset * 0.5, fy, z0, inset + 0.14, 0.20, height, fin)
        _add_box(bm, uv_layer, col_layer, w * 0.5 - inset * 0.5, fy, z0, inset + 0.14, 0.20, height, fin)


def _add_punched_facade_tier(bm, uv_layer, col_layer, slot, w, d, z0, stories, story_h, wall_key="WallBrick", sill_key="WallStone"):
    """Solid masonry/concrete facade piers framing recessed office window bays with 3D sills & lintels."""
    wall = slot(wall_key)
    sill = slot(sill_key)
    glass = slot("GlassOffice")
    h = stories * story_h
    inset = 0.34

    _add_box(bm, uv_layer, col_layer, 0, 0, z0, w - inset * 2, d - inset * 2, h, glass, uv_mode="office", ao_mul=0.90)

    # Corner & intermediate structural columns
    nx = max(2, int(round(w / 4.2)))
    for i in range(nx + 1):
        px = -w * 0.5 + (i / nx) * w
        pw = 1.25 if (i == 0 or i == nx) else 0.72
        px = max(-w * 0.5 + pw * 0.5, min(w * 0.5 - pw * 0.5, px))
        _add_box(bm, uv_layer, col_layer, px, -d * 0.5 + 0.26, z0, pw, 0.52, h, wall)
        _add_box(bm, uv_layer, col_layer, px, d * 0.5 - 0.26, z0, pw, 0.52, h, wall)

    ny = max(2, int(round(d / 4.2)))
    for j in range(ny + 1):
        py = -d * 0.5 + (j / ny) * d
        pd = 1.25 if (j == 0 or j == ny) else 0.72
        py = max(-d * 0.5 + pd * 0.5, min(d * 0.5 - pd * 0.5, py))
        _add_box(bm, uv_layer, col_layer, -w * 0.5 + 0.26, py, z0, 0.52, pd, h, wall)
        _add_box(bm, uv_layer, col_layer, w * 0.5 - 0.26, py, z0, 0.52, pd, h, wall)

    # Floor slab spandrels + projecting 3D stone window sills every story
    for s in range(stories + 1):
        sz = z0 + s * story_h
        if s < stories:
            _add_box(bm, uv_layer, col_layer, 0, 0, sz, w, d, 0.92, wall)
            _add_box(bm, uv_layer, col_layer, 0, 0, sz + 0.88, w + 0.22, d + 0.22, 0.16, sill)
        else:
            _add_box(bm, uv_layer, col_layer, 0, 0, sz - 0.45, w + 0.26, d + 0.26, 0.45, sill)


def _add_balcony_row(bm, uv_layer, col_layer, slot, w, y_face, face_sign, z_floor, count=3):
    """Add crisp projecting residential/hotel balconies with steel deck & tinted glass balustrade."""
    slab = slot("WallStone")
    rail = slot("TrimDarkSteel")
    glass = slot("GlassBalcony")
    bal_d = 1.15
    usable_w = w - 3.2
    seg_w = usable_w / count
    cy = y_face + face_sign * (bal_d * 0.5)
    for k in range(count):
        bx = -usable_w * 0.5 + (k + 0.5) * seg_w
        bw = seg_w * 0.80
        _add_box(bm, uv_layer, col_layer, bx, cy, z_floor, bw, bal_d, 0.18, slab)
        front_y = y_face + face_sign * (bal_d - 0.05)
        _add_box(bm, uv_layer, col_layer, bx, front_y, z_floor + 0.18, bw - 0.08, 0.05, 0.88, glass)
        _add_box(bm, uv_layer, col_layer, bx, front_y, z_floor + 1.06, bw, 0.08, 0.06, rail)


def _finalize_and_export(bm, mats_list, name, out_filename, recenter_xy=True, ground_z=True):
    mesh = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()

    for m in mats_list:
        mesh.materials.append(m)

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    bpy.context.view_layer.update()

    xs = [v.co.x for v in mesh.vertices]
    ys = [v.co.y for v in mesh.vertices]
    zs = [v.co.z for v in mesh.vertices]
    minx, maxx = min(xs), max(xs)
    miny, maxy = min(ys), max(ys)
    minz, maxz = min(zs), max(zs)

    # Optionally enforce Z=0 grounding & horizontal centering
    cx = (minx + maxx) * 0.5 if recenter_xy else 0.0
    cy = (miny + maxy) * 0.5 if recenter_xy else 0.0
    dz = -minz if ground_z else 0.0
    if abs(dz) > 1e-4 or abs(cx) > 1e-4 or abs(cy) > 1e-4:
        mesh.transform(Matrix.Translation(Vector((-cx, -cy, dz))))
        mesh.update()

    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    out_path = os.path.join(OUT_MODELS, out_filename)
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_materials="EXPORT",
        export_image_format="AUTO",
        export_texcoords=True,
        export_normals=True,
        export_vertex_color="ACTIVE",
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_animations=False,
        export_draco_mesh_compression_enable=False,
    )
    size_kb = os.path.getsize(out_path) / 1024.0
    print(f"  [CITY GLB] {out_filename:26s} ({size_kb:6.1f} KB | {len(mesh.polygons):5d} polys)")
    return {
        "width": round(maxx - minx, 3),
        "depth": round(maxy - miny, 3),
        "height": round(maxz - minz, 3),
    }


def _build_building_asset(key, builder_fn, category):
    _clear_scene()
    mats = _build_arch_materials()
    slot_list, slot_map = [], {}
    slot = lambda k: _mat_slot(mats, slot_list, slot_map, k)

    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.verify()
    col_layer = bm.loops.layers.color.verify()

    builder_fn(bm, uv_layer, col_layer, slot)
    info = _finalize_and_export(bm, slot_list, key, f"{key}.glb")
    info["category"] = category
    return info


def build_skyscrapers(manifest):
    # 1. Shiodome Glass Tower (23x23m, 86m)
    def b_sky_1(bm, uv, col, slot):
        _add_podium_lobby(bm, uv, col, slot, 24.0, 24.0, 7.5, "WallStone")
        _add_curtain_shaft(bm, uv, col, slot, 21.6, 21.6, 7.5, 28.0, "WallConcreteDark", "TrimAluminum", fin_step=2.6, slab_step=4.0)
        _add_box(bm, uv, col, 0, 0, 35.5, 22.0, 22.0, 2.2, slot("TrimDarkSteel"))  # mechanical louver floor
        _add_curtain_shaft(bm, uv, col, slot, 20.6, 20.6, 37.7, 34.0, "WallConcreteDark", "TrimAluminum", fin_step=2.6, slab_step=4.0)
        # Crown sloped architectural fins
        for h_step in range(5):
            sh = 3.2 - h_step * 0.45
            _add_box(bm, uv, col, 0, -9.8 + h_step * 1.9, 71.7 + h_step * 2.2, 20.4 - h_step * 0.8, 3.6, sh, slot("WallConcreteDark"))
        _add_rooftop_plant(bm, uv, col, slot, 20.6, 20.6, 71.7, has_beacon=True)

    # 2. Shinjuku Stepped Twin-Setback Tower (25x23m, 98m)
    def b_sky_2(bm, uv, col, slot):
        _add_podium_lobby(bm, uv, col, slot, 25.0, 23.0, 8.0, "WallConcrete")
        _add_curtain_shaft(bm, uv, col, slot, 23.6, 21.6, 8.0, 36.0, "WallStone", "TrimDarkSteel", fin_step=3.2, slab_step=4.5)
        _add_box(bm, uv, col, 0, 0, 44.0, 24.0, 22.0, 0.8, slot("WallConcreteDark"))
        _add_curtain_shaft(bm, uv, col, slot, 20.0, 18.6, 44.8, 30.0, "WallStone", "TrimDarkSteel", fin_step=3.0, slab_step=4.5)
        _add_curtain_shaft(bm, uv, col, slot, 16.0, 15.0, 74.8, 22.0, "WallStone", "TrimAluminum", fin_step=2.8, slab_step=4.5)
        _add_rooftop_plant(bm, uv, col, slot, 16.0, 15.0, 96.8, has_beacon=True, has_helipad=True)

    # 3. Roppongi Dark Bronze Exoskeleton Tower (22x22m, 78m)
    def b_sky_3(bm, uv, col, slot):
        _add_podium_lobby(bm, uv, col, slot, 23.0, 23.0, 7.0, "WallConcreteDark")
        _add_curtain_shaft(bm, uv, col, slot, 21.2, 21.2, 7.0, 56.0, "WallConcreteDark", "TrimDarkSteel", fin_step=3.8, slab_step=6.5)
        # Double-height sky crown cutout with projecting vertical steel mullions
        _add_box(bm, uv, col, 0, 0, 63.0, 15.8, 15.8, 11.0, slot("GlassCurtain"), uv_mode="curtain")
        for mx in (-5.2, 0.0, 5.2):
            _add_box(bm, uv, col, mx, -8.0, 63.0, 0.36, 0.36, 11.0, slot("TrimDarkSteel"))
            _add_box(bm, uv, col, mx, 8.0, 63.0, 0.36, 0.36, 11.0, slot("TrimDarkSteel"))
            _add_box(bm, uv, col, -8.0, mx, 63.0, 0.36, 0.36, 11.0, slot("TrimDarkSteel"))
            _add_box(bm, uv, col, 8.0, mx, 63.0, 0.36, 0.36, 11.0, slot("TrimDarkSteel"))
        for sx in (-1, 1):
            for sy in (-1, 1):
                _add_box(bm, uv, col, sx * 9.3, sy * 9.3, 63.0, 2.6, 2.6, 12.2, slot("WallConcreteDark"))
        _add_box(bm, uv, col, 0, 0, 74.0, 21.8, 21.8, 2.6, slot("WallConcreteDark"))
        _add_rooftop_plant(bm, uv, col, slot, 21.4, 21.4, 76.6, has_beacon=True)

    # 4. Bayfront Sky-Garden Modern Tower (24x24m, 68m)
    def b_sky_4(bm, uv, col, slot):
        _add_podium_lobby(bm, uv, col, slot, 24.0, 24.0, 7.2, "WallStone")
        z = 7.2
        for tier in range(3):
            w = 22.0 - tier * 1.4
            _add_curtain_shaft(bm, uv, col, slot, w, w, z, 17.5, "WallConcrete", "TrimAluminum", fin_step=2.8, slab_step=4.4)
            z += 17.5
            # Sky garden recess collar with warm wood soffit underside
            _add_box(bm, uv, col, 0, 0, z, w - 3.6, w - 3.6, 3.2, slot("GlassLobby"), uv_mode="curtain")
            _add_box(bm, uv, col, 0, 0, z + 3.0, w, w, 0.35, slot("WoodSoffit"), ao_mul=0.8)
            z += 3.35
        _add_rooftop_plant(bm, uv, col, slot, 19.2, 19.2, z, has_beacon=True)

    # 5. Tokyo Brick & Granite Corporate High-Rise (24x20m, 58m)
    def b_sky_5(bm, uv, col, slot):
        _add_podium_lobby(bm, uv, col, slot, 24.5, 20.5, 7.5, "WallStone")
        _add_punched_facade_tier(bm, uv, col, slot, 22.8, 19.0, 7.5, 11, 3.8, "WallBrick", "WallStone")
        _add_punched_facade_tier(bm, uv, col, slot, 19.2, 15.8, 49.3, 2, 4.0, "WallConcreteDark", "WallStone")
        _add_rooftop_plant(bm, uv, col, slot, 19.2, 15.8, 57.3, has_beacon=True)

    # 6. Shinjuku Chamfered Exoskeleton Skyscraper (23x23m, 92m)
    def b_sky_6(bm, uv, col, slot):
        _add_podium_lobby(bm, uv, col, slot, 23.0, 23.0, 7.8, "WallConcreteDark")
        glass = slot("GlassCurtain")
        steel = slot("TrimDarkSteel")
        alum = slot("TrimAluminum")
        # Chamfered octagonal curtain glass shaft (2 stacked segments)
        _add_cylinder(bm, uv, col, 0, 0, 7.8, 11.2, 10.8, 44.0, 8, glass, smooth=False, ao_mul=0.95)
        _add_cylinder(bm, uv, col, 0, 0, 51.8, 9.6, 9.2, 32.0, 8, glass, smooth=False, ao_mul=0.98)
        for z_ring in (16.0, 26.0, 36.0, 46.0, 51.8):
            _add_cylinder(bm, uv, col, 0, 0, z_ring, 11.6, 11.6, 0.65, 8, steel, smooth=False)
        for z_ring in (60.0, 70.0, 80.0, 83.8):
            _add_cylinder(bm, uv, col, 0, 0, z_ring, 9.9, 9.9, 0.65, 8, steel, smooth=False)
        # External vertical exoskeleton columns at the 8 octagon vertices
        for k in range(8):
            ang = (k / 8.0) * math.pi * 2.0 + math.pi / 8.0
            rx, ry = math.cos(ang) * 11.0, math.sin(ang) * 11.0
            _add_box(bm, uv, col, rx, ry, 7.8, 0.68, 0.68, 44.0, alum)
            rx2, ry2 = math.cos(ang) * 9.4, math.sin(ang) * 9.4
            _add_box(bm, uv, col, rx2, ry2, 51.8, 0.58, 0.58, 32.5, alum)
        # Illuminated rooftop crown fins + spire
        _add_box(bm, uv, col, 0, 0, 84.4, 13.6, 13.6, 4.0, steel)
        _add_cylinder(bm, uv, col, 0, 0, 88.4, 0.25, 0.08, 9.5, 8, alum, smooth=True)
        _add_box(bm, uv, col, 0, 0, 97.9, 0.42, 0.42, 0.42, slot("BeaconRed"))

    # 7. Roppongi Bronze & Stone Crown Tower (25x21m, 82m)
    def b_sky_7(bm, uv, col, slot):
        _add_podium_lobby(bm, uv, col, slot, 25.0, 21.0, 7.6, "WallStone")
        _add_punched_facade_tier(bm, uv, col, slot, 23.6, 19.6, 7.6, 9, 4.0, "WallStone", "TrimDarkSteel")
        _add_curtain_shaft(bm, uv, col, slot, 20.4, 17.0, 43.6, 26.0, "WallStone", "TrimDarkSteel", fin_step=2.6, slab_step=5.2)
        _add_box(bm, uv, col, 0, 0, 69.6, 21.4, 17.8, 1.4, slot("WallConcreteDark"))
        _add_box(bm, uv, col, 0, 0, 71.0, 14.0, 12.0, 6.2, slot("GlassOffice"), uv_mode="office")
        _add_rooftop_plant(bm, uv, col, slot, 14.0, 12.0, 77.2, has_beacon=True, has_helipad=True)

    for key, fn in [
        ("bld_sky_1", b_sky_1),
        ("bld_sky_2", b_sky_2),
        ("bld_sky_3", b_sky_3),
        ("bld_sky_4", b_sky_4),
        ("bld_sky_5", b_sky_5),
        ("bld_sky_6", b_sky_6),
        ("bld_sky_7", b_sky_7),
    ]:
        manifest["buildings"][key] = _build_building_asset(key, fn, "skyscraper")


def build_commercial_and_coastal(manifest):
    # Commercial 1: Shibuya 6-Story Commercial + Vertical Signage
    def b_com_1(bm, uv, col, slot):
        _add_podium_lobby(bm, uv, col, slot, 18.0, 15.0, 5.2, "WallConcreteDark")
        _add_punched_facade_tier(bm, uv, col, slot, 17.6, 14.6, 5.2, 5, 3.5, "WallConcrete", "WallConcreteDark")
        _add_sign_panel(bm, uv, col, 7.2, -7.85, 6.2, 1.4, 0.35, 11.0, slot("SignageTokyo"), 0.02, 0.76, 0.24, 0.99, "BOTH")
        _add_rooftop_plant(bm, uv, col, slot, 17.6, 14.6, 22.7, has_beacon=False)

    # Commercial 2: Brick Izakaya / Ramen Corner Mid-Rise
    def b_com_2(bm, uv, col, slot):
        _add_podium_lobby(bm, uv, col, slot, 16.5, 16.5, 4.8, "WallBrick")
        _add_punched_facade_tier(bm, uv, col, slot, 16.2, 16.2, 4.8, 4, 3.6, "WallBrick", "WallStone")
        _add_sign_panel(bm, uv, col, -6.5, -8.6, 5.5, 1.4, 0.35, 9.5, slot("SignageTokyo"), 0.26, 0.76, 0.49, 0.99, "BOTH")
        _add_sign_panel(bm, uv, col, 0.0, -8.55, 3.6, 6.2, 0.28, 1.35, slot("SignageTokyo"), 0.26, 0.26, 0.49, 0.49, "-Y")
        _add_rooftop_plant(bm, uv, col, slot, 16.2, 16.2, 19.2, has_beacon=False)

    # Commercial 3: Akihabara Dark Steel Tech & Arcade Building
    def b_com_3(bm, uv, col, slot):
        _add_podium_lobby(bm, uv, col, slot, 18.0, 15.5, 5.4, "WallConcreteDark")
        _add_curtain_shaft(bm, uv, col, slot, 17.4, 14.8, 5.4, 21.0, "WallConcreteDark", "TrimAluminum", fin_step=3.0, slab_step=4.2)
        _add_sign_panel(bm, uv, col, 6.6, -8.0, 6.0, 1.5, 0.35, 12.5, slot("SignageTokyo"), 0.76, 0.76, 0.99, 0.99, "BOTH")
        _add_sign_panel(bm, uv, col, -2.5, -7.85, 5.2, 5.6, 0.30, 1.8, slot("SignageTokyo"), 0.51, 0.26, 0.74, 0.49, "-Y")
        _add_rooftop_plant(bm, uv, col, slot, 17.4, 14.8, 26.4, has_beacon=False)

    # Commercial 4: Tokyo Mart Convini & Apartments
    def b_com_4(bm, uv, col, slot):
        _add_podium_lobby(bm, uv, col, slot, 20.0, 15.0, 4.6, "WallConcrete")
        _add_sign_panel(bm, uv, col, 0.0, -7.9, 3.4, 8.8, 0.32, 1.4, slot("SignageTokyo"), 0.02, 0.26, 0.24, 0.49, "-Y")
        _add_punched_facade_tier(bm, uv, col, slot, 19.2, 14.4, 4.6, 4, 3.4, "WallPlaster", "WallConcrete")
        for s in range(1, 4):
            _add_balcony_row(bm, uv, col, slot, 18.0, -7.2, -1, 4.6 + s * 3.4, count=3)
            _add_balcony_row(bm, uv, col, slot, 18.0, 7.2, 1, 4.6 + s * 3.4, count=3)
        _add_rooftop_plant(bm, uv, col, slot, 19.2, 14.4, 18.2, has_beacon=False)

    # Commercial 5: Avenue L-Stepped Stone Retail Plaza
    def b_com_5(bm, uv, col, slot):
        _add_podium_lobby(bm, uv, col, slot, 22.0, 16.5, 5.6, "WallStone")
        _add_punched_facade_tier(bm, uv, col, slot, 21.4, 15.8, 5.6, 5, 3.6, "WallStone", "WallConcreteDark")
        _add_punched_facade_tier(bm, uv, col, slot, 15.2, 12.6, 23.6, 2, 3.6, "WallConcreteDark", "TrimAluminum")
        _add_sign_panel(bm, uv, col, -8.5, -8.25, 6.2, 1.4, 0.35, 10.5, slot("SignageTokyo"), 0.51, 0.76, 0.74, 0.99, "BOTH")
        _add_rooftop_plant(bm, uv, col, slot, 15.2, 12.6, 30.8, has_beacon=False)

    # Commercial 6: Shibuya/Ginza Rounded Curved-Glass Corner Flagship
    def b_com_6(bm, uv, col, slot):
        _add_podium_lobby(bm, uv, col, slot, 20.5, 20.5, 5.8, "WallConcreteDark")
        glass = slot("GlassCurtain")
        steel = slot("TrimDarkSteel")
        alum = slot("TrimAluminum")
        # Smooth 16-sided curved drum core set cleanly atop podium
        _add_cylinder(bm, uv, col, 0, 0, 5.8, 9.4, 9.4, 18.0, 16, glass, smooth=False, ao_mul=0.92)
        for zr in (5.8, 9.4, 13.0, 16.6, 20.2, 23.8):
            _add_cylinder(bm, uv, col, 0, 0, zr, 9.7, 9.7, 0.42, 16, alum, smooth=False)
        # Illuminated wrap-around corner digital media signage belt
        _add_sign_panel(bm, uv, col, 0.0, -9.75, 6.4, 9.6, 0.35, 3.0, slot("SignageTokyo"), 0.02, 0.51, 0.49, 0.74, "-Y")
        _add_sign_panel(bm, uv, col, -9.75, 0.0, 6.4, 0.35, 9.6, 3.0, slot("SignageTokyo"), 0.51, 0.51, 0.98, 0.74, "-X")
        _add_cylinder(bm, uv, col, 0, 0, 24.2, 7.6, 7.6, 3.8, 16, steel, smooth=False)

    # Commercial 7: Narrow-Bay Zakkyo Mixed-Use with Twin Neon Blade Signs & Terrace
    def b_com_7(bm, uv, col, slot):
        _add_podium_lobby(bm, uv, col, slot, 16.5, 14.5, 4.8, "WallConcrete")
        _add_punched_facade_tier(bm, uv, col, slot, 15.8, 13.8, 4.8, 7, 3.3, "WallConcreteDark", "TrimAluminum")
        _add_sign_panel(bm, uv, col, -6.2, -7.45, 5.4, 1.35, 0.36, 13.5, slot("SignageTokyo"), 0.02, 0.76, 0.24, 0.99, "BOTH")
        _add_sign_panel(bm, uv, col, 6.2, -7.45, 7.2, 1.35, 0.36, 12.0, slot("SignageTokyo"), 0.76, 0.76, 0.99, 0.99, "BOTH")
        _add_sign_panel(bm, uv, col, 0.0, -7.25, 3.5, 7.8, 0.28, 1.45, slot("SignageTokyo"), 0.76, 0.26, 0.99, 0.49, "-Y")
        _add_rooftop_plant(bm, uv, col, slot, 15.8, 13.8, 27.9, has_beacon=False)

    # Coastal 1: Odaiba Seafront Resort Hotel with cascading balconies
    def b_bay_1(bm, uv, col, slot):
        _add_podium_lobby(bm, uv, col, slot, 24.0, 16.0, 6.2, "WallStone")
        _add_punched_facade_tier(bm, uv, col, slot, 22.8, 15.0, 6.2, 7, 3.5, "WallPlaster", "WallStone")
        for s in range(1, 7):
            _add_balcony_row(bm, uv, col, slot, 21.8, -7.5, -1, 6.2 + s * 3.5, count=4)
            _add_balcony_row(bm, uv, col, slot, 21.8, 7.5, 1, 6.2 + s * 3.5, count=4)
        _add_box(bm, uv, col, 0, 0, 30.7, 23.8, 16.2, 0.42, slot("WoodSoffit"), ao_mul=0.82)
        _add_rooftop_plant(bm, uv, col, slot, 22.8, 15.0, 31.12, has_beacon=False)

    # Coastal 2: Modern Bayfront Luxury Condo
    def b_bay_2(bm, uv, col, slot):
        _add_podium_lobby(bm, uv, col, slot, 18.5, 18.5, 5.0, "WallConcreteDark")
        _add_curtain_shaft(bm, uv, col, slot, 17.6, 17.6, 5.0, 21.0, "WallPlaster", "TrimDarkSteel", fin_step=3.5, slab_step=3.5)
        for s in range(1, 6):
            _add_balcony_row(bm, uv, col, slot, 16.6, -8.8, -1, 5.0 + s * 3.5, count=2)
        _add_rooftop_plant(bm, uv, col, slot, 17.6, 17.6, 26.0, has_beacon=False)

    # Coastal 3: Marina Boutique Pavilion
    def b_bay_3(bm, uv, col, slot):
        _add_podium_lobby(bm, uv, col, slot, 20.5, 14.5, 5.2, "WallBrick")
        _add_punched_facade_tier(bm, uv, col, slot, 19.6, 13.8, 5.2, 2, 3.8, "WallStone", "WoodSoffit")
        _add_box(bm, uv, col, 0, 0, 12.8, 21.4, 15.6, 0.36, slot("WoodSoffit"))
        _add_rooftop_plant(bm, uv, col, slot, 19.6, 13.8, 13.16, has_beacon=False)

    # Coastal 4: Odaiba Glass Waterfront Pavilion with Stepped Cantilever Roof
    def b_bay_4(bm, uv, col, slot):
        _add_box(bm, uv, col, 0, 0, 0, 22.0, 15.0, 0.7, slot("WallStone"))
        _add_box(bm, uv, col, 0, 0, 0.7, 19.6, 12.4, 7.2, slot("GlassLobby"), uv_mode="curtain")
        for mx in (-8.0, -4.0, 0.0, 4.0, 8.0):
            _add_box(bm, uv, col, mx, -6.3, 0.7, 0.35, 0.35, 7.6, slot("TrimDarkSteel"))
            _add_box(bm, uv, col, mx, 6.3, 0.7, 0.35, 0.35, 7.6, slot("TrimDarkSteel"))
        _add_box(bm, uv, col, 0, -0.8, 7.9, 25.0, 17.5, 0.55, slot("TrimAluminum"))
        _add_box(bm, uv, col, 0, -0.8, 7.75, 24.4, 16.9, 0.20, slot("WoodSoffit"), ao_mul=0.82)
        _add_box(bm, uv, col, 0, 1.5, 8.45, 14.0, 9.0, 3.8, slot("GlassOffice"), uv_mode="office")

    # Industrial 1: Harbor Corrugated Logistics Terminal
    def b_ind_1(bm, uv, col, slot):
        _add_box(bm, uv, col, 0, 0, 0, 26.0, 18.0, 1.4, slot("WallConcreteDark"))
        _add_box(bm, uv, col, 0, 0, 1.4, 25.4, 17.4, 10.6, slot("WallMetal"))
        # External steel columns & clerestory glass strip
        for ix in (-12.7, -6.3, 0.0, 6.3, 12.7):
            _add_box(bm, uv, col, ix, -8.8, 1.4, 0.65, 0.65, 11.0, slot("TrimDarkSteel"))
            _add_box(bm, uv, col, ix, 8.8, 1.4, 0.65, 0.65, 11.0, slot("TrimDarkSteel"))
        _add_box(bm, uv, col, 0, 0, 9.4, 25.6, 17.6, 1.8, slot("GlassOffice"), uv_mode="office")
        # Sawtooth metal roof ribs + dock doors
        for rx in (-8.5, 0.0, 8.5):
            _add_box(bm, uv, col, rx, 0, 12.0, 7.6, 17.8, 2.4, slot("WallMetal"))
        for dx in (-7.5, -2.5, 2.5, 7.5):
            _add_box(bm, uv, col, dx, -8.85, 0.2, 3.4, 0.4, 4.2, slot("GlassLobby"))
        _add_cylinder(bm, uv, col, 10.5, 6.0, 1.4, 1.3, 1.3, 15.0, 14, slot("TrimAluminum"))

    # Industrial 2: Maritime Power & Depot Facility
    def b_ind_2(bm, uv, col, slot):
        _add_box(bm, uv, col, 0, 0, 0, 22.0, 18.0, 4.2, slot("WallConcrete"))
        _add_box(bm, uv, col, 0, 0, 4.2, 21.2, 17.2, 11.0, slot("WallMetal"))
        _add_box(bm, uv, col, 0, 0, 12.0, 21.5, 17.5, 2.0, slot("GlassOffice"), uv_mode="office")
        _add_rooftop_plant(bm, uv, col, slot, 21.2, 17.2, 15.2, has_beacon=False)
        for sx in (-4.5, 4.5):
            _add_cylinder(bm, uv, col, sx, 4.0, 15.2, 1.2, 1.0, 7.5, 14, slot("TrimDarkSteel"))

    for key, fn, cat in [
        ("bld_com_1", b_com_1, "commercial"),
        ("bld_com_2", b_com_2, "commercial"),
        ("bld_com_3", b_com_3, "commercial"),
        ("bld_com_4", b_com_4, "commercial"),
        ("bld_com_5", b_com_5, "commercial"),
        ("bld_com_6", b_com_6, "commercial"),
        ("bld_com_7", b_com_7, "commercial"),
        ("bld_bay_1", b_bay_1, "coastal"),
        ("bld_bay_2", b_bay_2, "coastal"),
        ("bld_bay_3", b_bay_3, "coastal"),
        ("bld_bay_4", b_bay_4, "coastal"),
        ("bld_ind_1", b_ind_1, "industrial"),
        ("bld_ind_2", b_ind_2, "industrial"),
    ]:
        manifest["buildings"][key] = _build_building_asset(key, fn, cat)


def build_tokyo_landmark_tower(manifest):
    """High-Detail 148m Red-and-White Hyperbolic Lattice Tokyo Tower with FootTown, Dual Decks & Broadcast Spire."""
    def b_tower(bm, uv, col, slot):
        red = slot("TrussRed")
        white = slot("TrussWhite")
        glass_curtain = slot("GlassCurtain")
        glass_lobby = slot("GlassLobby")
        stone = slot("WallStone")
        dark_con = slot("WallConcreteDark")
        steel = slot("TrimDarkSteel")
        alum = slot("TrimAluminum")
        beacon = slot("BeaconRed")
        glow = slot("TowerGlow")

        # Smooth Eiffel/Tokyo hyperbolic half-width envelope r(z)
        def tower_half(z):
            if z <= 24.0:
                t = z / 24.0
                return 16.5 * (1.0 - t) + 11.2 * t - 0.85 * math.sin(t * math.pi)
            if z <= 52.0:
                t = (z - 24.0) / 28.0
                return 11.2 * (1.0 - t) + 7.4 * t - 0.35 * math.sin(t * math.pi)
            if z <= 101.0:
                t = (z - 52.0) / 49.0
                return 7.4 * (1.0 - t) + 3.6 * t - 0.40 * math.sin(t * math.pi)
            t = max(0.0, min(1.0, (z - 101.0) / 23.0))
            return 3.6 * (1.0 - t) + 2.0 * t

        def band_mat(z):
            if z < 20.0:
                return red
            if z < 38.0:
                return white
            if z < 54.0:
                return red
            if z < 82.0:
                return white
            if z < 102.0:
                return red
            if z < 124.0:
                return white
            return red

        # 1. Stepped Plaza Terrace + FootTown 3-Story Base Pavilion (0..12.5m)
        _add_box(bm, uv, col, 0, 0, 0.0, 32.0, 32.0, 0.9, stone, ao_mul=0.92)
        _add_box(bm, uv, col, 0, 0, 0.9, 25.0, 25.0, 0.7, dark_con, ao_mul=0.90)
        # FootTown commercial entrance building inside base archways
        _add_box(bm, uv, col, 0, 0, 1.6, 20.8, 20.8, 10.2, stone, ao_mul=0.90)
        _add_box(bm, uv, col, 0, 0, 2.0, 19.6, 19.6, 4.4, glass_lobby, uv_mode="curtain")
        _add_box(bm, uv, col, 0, 0, 7.2, 19.4, 19.4, 3.6, glass_curtain, uv_mode="office")
        for sx in (-9.6, -4.8, 0.0, 4.8, 9.6):
            _add_box(bm, uv, col, sx, -10.3, 1.6, 0.75, 0.75, 10.2, steel)
            _add_box(bm, uv, col, sx, 10.3, 1.6, 0.75, 0.75, 10.2, steel)
            _add_box(bm, uv, col, -10.3, sx, 1.6, 0.75, 0.75, 10.2, steel)
            _add_box(bm, uv, col, 10.3, sx, 1.6, 0.75, 0.75, 10.2, steel)
        # Entrance canopies + FootTown roof balustrade
        _add_box(bm, uv, col, 0, -11.4, 6.1, 10.5, 2.2, 0.35, alum)
        _add_box(bm, uv, col, 0, 11.4, 6.1, 10.5, 2.2, 0.35, alum)
        _add_box(bm, uv, col, 0, 0, 11.8, 21.4, 21.4, 0.7, dark_con)
        _add_box(bm, uv, col, 0, 0, 12.5, 18.0, 18.0, 0.45, red)

        # Heavy concrete & red corner footings at splayed r=16.5m corners
        r0 = tower_half(0.9)
        for sx in (-1, 1):
            for sy in (-1, 1):
                _add_box(bm, uv, col, sx * r0, sy * r0, 0.9, 4.2, 4.2, 2.6, dark_con)
                _add_box(bm, uv, col, sx * r0, sy * r0, 3.5, 3.1, 3.1, 1.2, red)

        # 2. Central Glazed Elevator & Stairwell Core (12..101m)
        core_segs = [(12.0, 52.0, 3.8, stone), (64.0, 101.0, 2.9, steel)]
        for cz0, cz1, cw, trim_m in core_segs:
            _add_box(bm, uv, col, 0, 0, cz0, cw, cw, cz1 - cz0, glass_lobby, uv_mode="curtain")
            for csx in (-cw * 0.5, cw * 0.5):
                for csy in (-cw * 0.5, cw * 0.5):
                    _add_box(bm, uv, col, csx, csy, cz0, 0.36, 0.36, cz1 - cz0, trim_m)
            for ring_z in range(int(cz0) + 6, int(cz1), 8):
                _add_box(bm, uv, col, 0, 0, ring_z, cw + 0.35, cw + 0.35, 0.36, steel)

        # 3. Four-Chord Open Box-Truss Corner Legs (3.5..52m) & Tapered Upper Legs (64..124m)
        lower_z = [3.5, 9.0, 14.5, 20.0, 25.0, 31.5, 38.0, 45.0, 52.0]
        for idx in range(len(lower_z) - 1):
            za, zb = lower_z[idx], lower_z[idx + 1]
            ra, rb = tower_half(za), tower_half(zb)
            zm = 0.5 * (za + zb)
            m_leg = band_mat(zm)
            chord_off_a = 0.62 * (1.0 - za / 140.0)
            chord_off_b = 0.62 * (1.0 - zb / 140.0)
            for sx in (-1, 1):
                for sy in (-1, 1):
                    # 4 corner chords per main leg + tie collar
                    p0s, p1s = [], []
                    for ox in (-1, 1):
                        for oy in (-1, 1):
                            pa = Vector((sx * ra + ox * chord_off_a, sy * ra + oy * chord_off_a, za))
                            pb = Vector((sx * rb + ox * chord_off_b, sy * rb + oy * chord_off_b, zb))
                            p0s.append(pa)
                            p1s.append(pb)
                            _add_strut(bm, uv, col, pa, pb, 0.20, 0.19, 4, m_leg)
                    # Collar ring ties around the 4 chords at segment top
                    for k in range(4):
                        kn = (k + 1) % 4
                        _add_strut(bm, uv, col, p1s[k], p1s[kn], 0.11, 0.11, 4, m_leg)
                    # Diagonal leg web tie between chords
                    _add_strut(bm, uv, col, p0s[0], p1s[3], 0.09, 0.09, 4, m_leg)
                    _add_strut(bm, uv, col, p0s[1], p1s[2], 0.09, 0.09, 4, m_leg)

        upper_z = [64.0, 70.0, 76.0, 82.0, 88.5, 95.0, 101.0, 109.0, 114.0, 119.0, 124.0]
        for idx in range(len(upper_z) - 1):
            za, zb = upper_z[idx], upper_z[idx + 1]
            if za >= 101.0 and zb <= 109.0:
                continue  # Inside top observation deck volume
            ra, rb = tower_half(za), tower_half(zb)
            m_leg = band_mat(0.5 * (za + zb))
            cr = 0.42 if za < 101.0 else 0.28
            for sx in (-1, 1):
                for sy in (-1, 1):
                    _add_strut(
                        bm, uv, col,
                        Vector((sx * ra, sy * ra, za)),
                        Vector((sx * rb, sy * rb, zb)),
                        cr, cr * 0.94, 4, m_leg
                    )

        # 4. Grand Parabolic Base Arch Skirts (z = 11..24.5m on all 4 faces) + Anchor Girder (z=25m)
        face_signs = [((0, -1), (1, 0)), ((0, 1), (1, 0)), ((-1, 0), (0, 1)), ((1, 0), (0, 1))]
        arch_steps = 8
        for fnorm, ftan in face_signs:
            arch_pts = []
            girder_r = tower_half(25.0)
            for s in range(arch_steps + 1):
                u = s / float(arch_steps) * 2.0 - 1.0  # [-1..1]
                # Arch rises from z=11.0 at sides to z=23.6 at crown
                az = 11.0 + 12.6 * (1.0 - u * u)
                hr = tower_half(az)
                # Slightly inset along tangents so arch meets leg inner faces cleanly
                pos = Vector((
                    fnorm[0] * hr + ftan[0] * (u * hr * 0.92),
                    fnorm[1] * hr + ftan[1] * (u * hr * 0.92),
                    az,
                ))
                arch_pts.append((pos, u))
            for s in range(arch_steps):
                _add_strut(bm, uv, col, arch_pts[s][0], arch_pts[s + 1][0], 0.34, 0.34, 4, white if s in (2, 3, 4, 5) else red)
                if 0 < s < arch_steps:
                    p_arch, u_val = arch_pts[s]
                    p_top = Vector((
                        fnorm[0] * girder_r + ftan[0] * (u_val * girder_r * 0.92),
                        fnorm[1] * girder_r + ftan[1] * (u_val * girder_r * 0.92),
                        25.0,
                    ))
                    _add_strut(bm, uv, col, p_arch, p_top, 0.14, 0.14, 4, white)

        # 5. Dense Horizontal Girders & K/X-Bracing Across All Shaft Bays
        truss_bays = [
            (25.0, 31.5), (31.5, 38.0), (38.0, 45.0), (45.0, 52.0),
            (64.0, 70.0), (70.0, 76.0), (76.0, 82.0), (82.0, 88.5), (88.5, 95.0), (95.0, 101.0),
            (109.0, 114.0), (114.0, 119.0), (119.0, 124.0),
        ]
        # Horizontal girth collar at z=25m plus every bay top
        collar_zs = [25.0] + [b[1] for b in truss_bays]
        for cz in collar_zs:
            rc = tower_half(cz)
            mc = band_mat(cz - 0.5)
            corners = [(-rc, -rc, cz), (rc, -rc, cz), (rc, rc, cz), (-rc, rc, cz)]
            for k in range(4):
                kn = (k + 1) % 4
                _add_strut(bm, uv, col, Vector(corners[k]), Vector(corners[kn]), 0.24 if cz < 55 else 0.18, 0.24 if cz < 55 else 0.18, 4, mc)

        for za, zb in truss_bays:
            ra, rb = tower_half(za), tower_half(zb)
            zm = 0.5 * (za + zb)
            rm = 0.5 * (ra + rb)
            mb = band_mat(zm)
            sr = 0.14 if zm < 55 else (0.11 if zm < 105 else 0.08)
            faces = [
                ((-ra, -ra, za), (ra, -ra, za), (-rb, -rb, zb), (rb, -rb, zb), (0, -rm, zm)),
                ((ra, -ra, za), (ra, ra, za), (rb, rb, zb), (rb, -rb, zb), (rm, 0, zm)),
                ((ra, ra, za), (-ra, ra, za), (rb, rb, zb), (-rb, rb, zb), (0, rm, zm)),
                ((-ra, ra, za), (-ra, -ra, za), (-rb, -rb, zb), (-rb, rb, zb), (-rm, 0, zm)),
            ]
            for bl, br, tl, tr, mid in faces:
                v_bl, v_br, v_tl, v_tr = Vector(bl), Vector(br), Vector(tl), Vector(tr)
                _add_strut(bm, uv, col, v_bl, v_tr, sr, sr, 4, mb)
                _add_strut(bm, uv, col, v_br, v_tl, sr, sr, 4, mb)
                # Secondary vertical K-tie midpoint for dense authentic silhouette
                if zm < 102.0:
                    b_mid = 0.5 * (v_bl + v_br)
                    t_mid = 0.5 * (v_tl + v_tr)
                    _add_strut(bm, uv, col, b_mid, v_tl, sr * 0.72, sr * 0.72, 4, mb)
                    _add_strut(bm, uv, col, b_mid, v_tr, sr * 0.72, sr * 0.72, 4, mb)
                    _add_strut(bm, uv, col, b_mid, t_mid, sr * 0.68, sr * 0.68, 4, mb)

        # 6. Two-Story Main Observatory Deck (z = 52..64m, cantilevered 21.6m octagon)
        # Diagonal steel under-brackets from shaft out to overhanging octagon deck underside
        for k in (1, 3, 5, 7):
            ang = (k / 8.0) * math.pi * 2.0 + math.pi / 8.0
            ca, sa = math.cos(ang), math.sin(ang)
            _add_strut(bm, uv, col, Vector((ca * 8.2, sa * 8.2, 47.2)), Vector((ca * 11.4, sa * 11.4, 52.2)), 0.22, 0.22, 4, red)
        _add_cylinder(bm, uv, col, 0, 0, 52.0, 12.6, 13.4, 1.2, 8, red, smooth=False)
        _add_cylinder(bm, uv, col, 0, 0, 53.2, 13.5, 13.5, 0.35, 8, white, smooth=False)
        # Lower observatory panoramic tier (illuminated)
        _add_cylinder(bm, uv, col, 0, 0, 53.55, 12.4, 12.9, 4.1, 8, glass_lobby, smooth=False)
        # Intermediate spandrel band + glow cornice
        _add_cylinder(bm, uv, col, 0, 0, 57.65, 13.2, 13.2, 0.95, 8, white, smooth=False)
        _add_cylinder(bm, uv, col, 0, 0, 58.2, 13.35, 13.35, 0.22, 8, glow, smooth=False)
        # Upper observatory panoramic tier + perimeter mullions
        _add_cylinder(bm, uv, col, 0, 0, 58.6, 12.4, 12.0, 3.8, 8, glass_curtain, smooth=False)
        for k in range(8):
            ang = (k / 8.0) * math.pi * 2.0 + math.pi / 8.0
            mx, my = math.cos(ang) * 12.15, math.sin(ang) * 12.15
            _add_box(bm, uv, col, mx, my, 53.5, 0.38, 0.38, 8.85, steel)
        # Main deck cantilevered roof & illuminated observation rim
        _add_cylinder(bm, uv, col, 0, 0, 62.4, 13.1, 12.1, 1.6, 8, red, smooth=False)
        _add_cylinder(bm, uv, col, 0, 0, 52.8, 12.9, 12.9, 0.25, 8, glow, smooth=False)

        # 7. Top Observatory Deck (z = 101..109m) + Microwave Dishes
        _add_cylinder(bm, uv, col, 0, 0, 100.8, 4.6, 6.4, 1.2, 8, red, smooth=False)
        _add_cylinder(bm, uv, col, 0, 0, 102.0, 6.5, 6.5, 0.45, 8, white, smooth=False)
        _add_cylinder(bm, uv, col, 0, 0, 102.45, 5.9, 6.2, 4.3, 8, glass_lobby, smooth=False)
        _add_cylinder(bm, uv, col, 0, 0, 106.75, 6.6, 5.4, 2.25, 8, red, smooth=False)
        _add_cylinder(bm, uv, col, 0, 0, 101.9, 6.3, 6.3, 0.22, 8, glow, smooth=False)
        # 4 Balcony relay/broadcast dishes
        for sx, sy in ((0, -6.2), (0, 6.2), (-6.2, 0), (6.2, 0)):
            _add_cylinder(bm, uv, col, sx, sy, 102.6, 0.72, 0.72, 0.65, 10, alum, smooth=True)

        # 8. Tapered Broadcast Lattice Antenna Spire (124..148m)
        _add_box(bm, uv, col, 0, 0, 123.6, 4.2, 4.2, 0.7, white)
        _add_cylinder(bm, uv, col, 0, 0, 124.3, 1.35, 0.95, 7.5, 8, red, smooth=False)
        _add_box(bm, uv, col, 0, 0, 131.8, 2.6, 2.6, 0.5, white)
        _add_cylinder(bm, uv, col, 0, 0, 132.3, 0.85, 0.48, 8.5, 8, white, smooth=True)
        _add_cylinder(bm, uv, col, 0, 0, 140.8, 0.42, 0.14, 6.6, 8, red, smooth=True)
        _add_box(bm, uv, col, 0, 0, 147.4, 0.82, 0.82, 0.82, beacon)
        for k in (1, 3, 5, 7):
            ang = (k / 8.0) * math.pi * 2.0 + math.pi / 8.0
            _add_box(bm, uv, col, math.cos(ang) * 11.4, math.sin(ang) * 11.4, 64.0, 0.52, 0.52, 0.52, beacon)

    manifest["buildings"]["bld_landmark_tower"] = _build_building_asset("bld_landmark_tower", b_tower, "landmark")


def _build_palm_tree(key, height, num_fronds):
    _clear_scene()
    mats = _build_arch_materials()
    slot_list, slot_map = [], {}
    slot = lambda k: _mat_slot(mats, slot_list, slot_map, k)

    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.verify()
    col_layer = bm.loops.layers.color.verify()
    trunk_mat = slot("BarkTrunk")
    leaf_mat = slot("FoliageLeaf")

    # Curved segmented fibrous palm trunk
    segs = 14
    rings = []
    lean_x = 0.65
    for i in range(segs + 1):
        t = i / segs
        z = t * height
        ox = lean_x * (t * t)
        r = (0.34 - 0.16 * t) * (1.0 + 0.06 * math.sin(i * 3.14))
        ring = []
        for s in range(9):
            a = (s / 9.0) * math.pi * 2.0
            ring.append(bm.verts.new((ox + math.cos(a) * r, math.sin(a) * r, z)))
        rings.append(ring)

    for i in range(segs):
        for s in range(9):
            ns = (s + 1) % 9
            f = bm.faces.new([rings[i][s], rings[i][ns], rings[i + 1][ns], rings[i + 1][s]])
            f.material_index = trunk_mat
            f.smooth = True
            for loop in f.loops:
                loop[uv_layer].uv = (s / 9.0, i / segs)
                ao = 0.70 + 0.30 * (i / segs)
                loop[col_layer] = (ao, ao, ao, 1.0)

    crown = Vector((lean_x, 0.0, height))
    rng = random.Random(hash(key) & 0xFFFF)

    # 16+ Arched feathery palm fronds with V-folded serrated leaflets
    for fi in range(num_fronds):
        ring_idx = 0 if fi < num_fronds // 2 else 1
        az = (fi / num_fronds) * math.pi * 2.0 + rng.uniform(-0.12, 0.12)
        pitch0 = 0.55 if ring_idx == 0 else 0.18
        flen = (3.4 if ring_idx == 0 else 4.0) * (height / 11.5)
        dx, dy = math.cos(az), math.sin(az)
        rx, ry = -dy, dx

        # Central rib spine + paired angled leaflet blades
        spine_steps = 8
        pts = []
        for k in range(spine_steps + 1):
            u = k / spine_steps
            dist = u * flen
            dz = dist * pitch0 - (u * u) * flen * 0.62
            pts.append(crown + Vector((dx * dist, dy * dist, dz)))

        for k in range(spine_steps):
            p0, p1 = pts[k], pts[k + 1]
            u = (k + 0.5) / spine_steps
            span = math.sin(u * math.pi) * (0.95 * (height / 11.5)) + 0.12
            droop = -0.18 - u * 0.25
            for side in (-1, 1):
                tip = p0.lerp(p1, 0.65) + Vector((rx * side * span, ry * side * span, droop))
                v0 = bm.verts.new(p0)
                v1 = bm.verts.new(p1)
                v2 = bm.verts.new(tip)
                f = bm.faces.new([v0, v1, v2] if side > 0 else [v1, v0, v2])
                f.material_index = leaf_mat
                f.smooth = False
                for loop in f.loops:
                    loop[uv_layer].uv = (u, 0.5 + 0.5 * side)
                    ao = 0.78 + 0.22 * (1.0 - abs(u - 0.5))
                    loop[col_layer] = (ao, ao, ao, 1.0)

    return _finalize_and_export(bm, slot_list, key, f"{key}.glb")


def _build_zelkova_or_pine(key, target_h, is_pine=False):
    _clear_scene()
    mats = _build_arch_materials()
    slot_list, slot_map = [], {}
    slot = lambda k: _mat_slot(mats, slot_list, slot_map, k)

    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.verify()
    col_layer = bm.loops.layers.color.verify()
    bark = slot("BarkTrunk")
    foliage = slot("FoliagePine" if is_pine else "FoliageLeaf")
    rng = random.Random(8842 if is_pine else 3319)

    if is_pine:
        _add_cylinder(bm, uv_layer, col_layer, 0, 0, 0, 0.28, 0.08, target_h * 0.85, 8, bark, smooth=True)
        # Multi-tiered organic angled needle bough clusters
        tiers = 6
        for t in range(tiers):
            u = t / (tiers - 1)
            cz = target_h * (0.28 + 0.66 * u)
            tier_r = (1.85 - 1.35 * u) * (target_h / 9.0)
            n_bough = 6 if t < 4 else 4
            for b in range(n_bough):
                ang = (b / n_bough) * math.pi * 2.0 + t * 0.65
                bx = math.cos(ang) * tier_r * 0.55
                by = math.sin(ang) * tier_r * 0.55
                bmesh.ops.create_icosphere(
                    bm,
                    subdivisions=1,
                    radius=tier_r * 0.62,
                    matrix=Matrix.Translation((bx, by, cz)) @ Matrix.Scale(0.55, 4, (0, 0, 1)),
                )
        for f in bm.faces:
            if f.material_index == 0 and max(v.co.z for v in f.verts) > target_h * 0.20 and abs(f.normal.z) < 0.99:
                pass
    else:
        # Multi-forked Tokyo Zelkova avenue tree with rich displaced organic canopy clusters
        trunk_h = target_h * 0.56
        _add_cylinder(bm, uv_layer, col_layer, 0, 0, 0, 0.32, 0.14, trunk_h, 8, bark, smooth=True)
        crown_centers = [
            (0.0, 0.0, target_h * 0.78, 1.95),
            (-1.25, 0.85, target_h * 0.66, 1.56),
            (1.30, 0.65, target_h * 0.68, 1.58),
            (0.25, -1.35, target_h * 0.64, 1.52),
            (-0.85, -1.05, target_h * 0.60, 1.38),
            (1.05, -0.85, target_h * 0.72, 1.42),
            (-0.45, 1.45, target_h * 0.72, 1.34),
            (0.65, 1.15, target_h * 0.80, 1.28),
            (-1.55, -0.15, target_h * 0.74, 1.25),
            (1.55, -0.10, target_h * 0.75, 1.26),
            (-0.15, -0.15, target_h * 0.90, 1.32),
            (0.05, 0.25, target_h * 0.54, 1.22),
        ]
        # Connect limbs cleanly outward from trunk collar into crown clusters
        for cx, cy, cz, _ in crown_centers[1:6]:
            _add_cylinder(bm, uv_layer, col_layer, cx * 0.34, cy * 0.34, target_h * 0.44, 0.14, 0.09, target_h * 0.20, 6, bark, smooth=True)

        for cx, cy, cz, rad in crown_centers:
            sc = rad * (target_h / 9.0)
            res = bmesh.ops.create_icosphere(
                bm,
                subdivisions=2,
                radius=sc,
                matrix=Matrix.Translation((cx, cy, cz)) @ Matrix.Scale(0.76, 4, (0, 0, 1)),
            )
            for v in res["verts"]:
                v.co.x += rng.uniform(-0.18, 0.18)
                v.co.y += rng.uniform(-0.18, 0.18)
                v.co.z += rng.uniform(-0.14, 0.14)
                for f in v.link_faces:
                    f.material_index = foliage
                    f.smooth = True

    if is_pine:
        # Tag created icospheres as foliage cleanly
        for f in bm.faces:
            if len(f.verts) == 3:
                f.material_index = foliage
                f.smooth = True

    for f in bm.faces:
        for loop in f.loops:
            loop[uv_layer].uv = (loop.vert.co.x * 0.5, loop.vert.co.z * 0.5)
            z = max(0.0, loop.vert.co.z)
            t = min(1.0, z / target_h)
            ao = 0.65 + 0.35 * t
            loop[col_layer] = (ao, ao, ao, 1.0)

    return _finalize_and_export(bm, slot_list, key, f"{key}.glb")


def _import_polyhaven_gltf(ph_id, out_filename, target_height=None, target_width=None, max_tris=3200, pair_along_x=False):
    """Import a downloaded Poly Haven CC0 glTF asset, normalize scale/grounding, decimate, and export GLB."""
    gltf_path = os.path.join(RAW_PH_DIR, ph_id, f"{ph_id}.gltf")
    if not os.path.exists(gltf_path):
        return None
    _clear_scene()
    bpy.ops.import_scene.gltf(filepath=gltf_path)
    bpy.context.view_layer.update()

    # Remove non-mesh helpers and flatten transforms
    objs = list(bpy.data.objects)
    mesh_objs = [o for o in objs if o.type == "MESH" and len(o.data.vertices) > 0]
    if not mesh_objs:
        return None
    for o in objs:
        if o.type != "MESH":
            continue
        mw = o.matrix_world.copy()
        o.parent = None
        o.matrix_world = mw
        bpy.context.view_layer.objects.active = o
        o.select_set(True)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    bpy.ops.object.select_all(action="DESELECT")

    for o in list(bpy.data.objects):
        if o.type != "MESH":
            bpy.data.objects.remove(o, do_unlink=True)

    mesh_objs = [o for o in bpy.data.objects if o.type == "MESH" and len(o.data.vertices) > 0]
    # Merge meshes sharing identical materials or decimate every mesh >= 6 polys cleanly
    total_tris = sum(max(len(o.data.polygons), len(o.data.loops) // 3) for o in mesh_objs)
    if total_tris > max_tris:
        ratio = max(0.025, min(0.88, max_tris / total_tris))
        for o in mesh_objs:
            if len(o.data.polygons) < 6:
                continue
            mod = o.modifiers.new("PHDec", "DECIMATE")
            mod.decimate_type = "COLLAPSE"
            mod.ratio = ratio
            mod.use_collapse_triangulate = True
            bpy.context.view_layer.objects.active = o
            bpy.ops.object.modifier_apply(modifier=mod.name)
    # Force-verify poly budget if object-splitting prevented sufficient decimation (e.g. foliage cards)
    after_tris = sum(max(len(o.data.polygons), len(o.data.loops) // 3) for o in mesh_objs)
    if after_tris > max_tris * 2.2 and len(mesh_objs) > 1:
        bpy.ops.object.select_all(action="DESELECT")
        for o in mesh_objs:
            o.select_set(True)
        bpy.context.view_layer.objects.active = mesh_objs[0]
        bpy.ops.object.join()
        joined = bpy.context.view_layer.objects.active
        mesh_objs = [joined]
        j_tris = max(len(joined.data.polygons), len(joined.data.loops) // 3)
        if j_tris > max_tris:
            mod = joined.modifiers.new("PHDec2", "DECIMATE")
            mod.decimate_type = "COLLAPSE"
            mod.ratio = max(0.02, max_tris / j_tris)
            mod.use_collapse_triangulate = True
            bpy.ops.object.modifier_apply(modifier=mod.name)

    # Optionally duplicate end-to-end along X (used to match 6.0m perimeter barrier stride without stretching)
    if pair_along_x and mesh_objs:
        xs_raw = []
        for o in mesh_objs:
            for c in o.bound_box:
                v = o.matrix_world @ Vector(c)
                xs_raw.append(v.x)
        w_raw = max(xs_raw) - min(xs_raw)
        if w_raw > 0.2:
            for o in list(mesh_objs):
                dup = o.copy()
                dup.data = o.data.copy()
                dup.location.x += w_raw * 1.02
                bpy.context.scene.collection.objects.link(dup)
            bpy.context.view_layer.update()
            mesh_objs = [o for o in bpy.data.objects if o.type == "MESH" and len(o.data.vertices) > 0]

    # Measure combined bounds and rescale/ground cleanly at Z=0
    pts = []
    for o in mesh_objs:
        for c in o.bound_box:
            pts.append(o.matrix_world @ Vector(c))
    minx = min(p.x for p in pts)
    maxx = max(p.x for p in pts)
    miny = min(p.y for p in pts)
    maxy = max(p.y for p in pts)
    minz = min(p.z for p in pts)
    maxz = max(p.z for p in pts)

    cur_h = max(maxz - minz, 1e-4)
    cur_w = max(maxx - minx, 1e-4)
    scale = 1.0
    if target_height is not None:
        scale = target_height / cur_h
    elif target_width is not None:
        scale = target_width / cur_w

    cx = (minx + maxx) * 0.5
    cy = (miny + maxy) * 0.5
    for o in mesh_objs:
        o.data.transform(Matrix.Translation(Vector((-cx, -cy, -minz))))
        o.data.transform(Matrix.Scale(scale, 4))
        o.data.update()

    # Cap large embedded textures cleanly for fast desktop instancing (<= 256px)
    for img in bpy.data.images:
        if img:
            try:
                if img.size[0] == 0:
                    img.reload()
                w, h = img.size[0], img.size[1]
                if w > 256 or h > 256:
                    img.scale(256, 256)
            except Exception:
                pass

    bpy.ops.object.select_all(action="DESELECT")
    for o in mesh_objs:
        o.select_set(True)
    try:
        bpy.ops.file.pack_all()
    except Exception:
        pass
    out_path = os.path.join(OUT_MODELS, out_filename)
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_materials="EXPORT",
        export_image_format="AUTO",
        export_texcoords=True,
        export_normals=True,
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_animations=False,
        export_draco_mesh_compression_enable=False,
    )
    rw = round((maxx - minx) * scale, 3)
    rd = round((maxy - miny) * scale, 3)
    rh = round((maxz - minz) * scale, 3)
    size_kb = os.path.getsize(out_path) / 1024.0
    print(f"  [PH GLB]   {out_filename:26s} ({size_kb:6.1f} KB | {rw:.2f}x{rd:.2f}x{rh:.2f}m)")
    return {"width": rw, "depth": rd, "height": rh}


def _build_street_props(manifest):
    # 1. Realistic Modern LED Highway & Avenue Streetlamps
    for key, is_double in [("prop_lamp_single", False), ("prop_lamp_double", True)]:
        _clear_scene()
        mats = _build_arch_materials()
        slot_list, slot_map = [], {}
        slot = lambda k: _mat_slot(mats, slot_list, slot_map, k)
        bm = bmesh.new()
        uv = bm.loops.layers.uv.verify()
        col = bm.loops.layers.color.verify()
        pole_m = slot("TrimDarkSteel")
        head_m = slot("TrimAluminum")
        glow_m = slot("LampGlow")

        # Base flange + tapered octagonal mast
        _add_cylinder(bm, uv, col, 0, 0, 0, 0.24, 0.20, 0.55, 8, pole_m, smooth=False)
        _add_cylinder(bm, uv, col, 0, 0, 0.55, 0.14, 0.08, 6.95, 8, pole_m, smooth=False)
        arms = [-1, 1] if is_double else [-1]
        for sd in arms:
            # Curved cantilever arm + luminaire head + glowing LED underside
            _add_box(bm, uv, col, 0, sd * 0.95, 7.38, 0.11, 1.9, 0.11, pole_m)
            _add_box(bm, uv, col, 0, sd * 1.95, 7.34, 0.44, 0.95, 0.14, head_m)
            _add_box(bm, uv, col, 0, sd * 1.95, 7.28, 0.34, 0.78, 0.06, glow_m)
        manifest["props"][key] = _finalize_and_export(bm, slot_list, key, f"{key}.glb")

    # 2. Poly Haven CC0 Concrete Road Barrier (or detailed Jersey barrier fallback)
    ph_barrier = None
    try:
        ph_barrier = _import_polyhaven_gltf("concrete_road_barrier", "prop_barrier.glb", target_width=5.8, max_tris=700, pair_along_x=True)
    except Exception as exc:
        print(f"  [WARN] Poly Haven barrier import fallback: {exc}")
    if ph_barrier:
        manifest["props"]["prop_barrier"] = ph_barrier
    else:
        _clear_scene()
        mats = _build_arch_materials()
        slot_list, slot_map = [], {}
        slot = lambda k: _mat_slot(mats, slot_list, slot_map, k)
        bm = bmesh.new()
        uv = bm.loops.layers.uv.verify()
        col = bm.loops.layers.color.verify()
        b_m = slot("WallConcrete")
        s_m = slot("TrimDarkSteel")
        _add_box(bm, uv, col, 0, 0, 0, 6.0, 0.62, 0.22, b_m)
        _add_box(bm, uv, col, 0, 0, 0.22, 6.0, 0.42, 0.34, b_m)
        _add_box(bm, uv, col, 0, 0, 0.56, 6.0, 0.24, 0.42, b_m)
        _add_box(bm, uv, col, -2.0, 0, 0.96, 0.35, 0.28, 0.05, s_m)
        _add_box(bm, uv, col, 2.0, 0, 0.96, 0.35, 0.28, 0.05, s_m)
        manifest["props"]["prop_barrier"] = _finalize_and_export(bm, slot_list, "prop_barrier", "prop_barrier.glb")

    # 2b. Optional Poly Haven CC0 Fire Hydrant & Plaza Street Lamp
    try:
        ph_hyd = _import_polyhaven_gltf("fire_hydrant", "prop_hydrant.glb", target_height=0.88, max_tris=500)
        if ph_hyd:
            manifest["props"]["prop_hydrant"] = ph_hyd
    except Exception as exc:
        print(f"  [WARN] Poly Haven fire_hydrant skipped: {exc}")
    try:
        ph_plaza_lamp = _import_polyhaven_gltf("street_lamp_01", "prop_lamp_plaza.glb", target_height=4.8, max_tris=700)
        if ph_plaza_lamp:
            manifest["props"]["prop_lamp_plaza"] = ph_plaza_lamp
    except Exception as exc:
        print(f"  [WARN] Poly Haven street_lamp_01 skipped: {exc}")

    # 3. Overhead Japanese Highway Exit Straddle Gantry & Single-Mast Cantilever ETC Entry Gantry
    # Exit gantry (two outer parapet columns straddling C1 deck at +-8.2m)
    _clear_scene()
    mats = _build_arch_materials()
    slot_list, slot_map = [], {}
    slot = lambda k: _mat_slot(mats, slot_list, slot_map, k)
    bm = bmesh.new()
    uv = bm.loops.layers.uv.verify()
    col = bm.loops.layers.color.verify()
    steel = slot("TrimAluminum")
    dark = slot("TrimDarkSteel")
    sign_m = slot("HighwaySignGreen")
    span = 16.4
    h_beam = 6.2
    for sx in (-span * 0.5, span * 0.5):
        _add_cylinder(bm, uv, col, sx, 0, 0, 0.26, 0.24, h_beam + 1.4, 8, steel, smooth=True)
        _add_box(bm, uv, col, sx, 0, 0, 0.85, 0.85, 0.5, dark)
    _add_box(bm, uv, col, 0, 0, h_beam, span + 0.6, 0.32, 0.28, steel)
    _add_box(bm, uv, col, 0, 0, h_beam + 1.1, span + 0.6, 0.32, 0.28, steel)
    for ix in range(-7, 8, 2):
        _add_box(bm, uv, col, ix * 1.05, 0, h_beam + 0.14, 0.16, 0.24, 1.05, dark)
    _add_box(bm, uv, col, 0.0, 0.23, h_beam - 0.35, 7.6, 0.14, 2.35, dark)
    _add_sign_panel(bm, uv, col, 0.0, 0.33, h_beam - 0.25, 7.4, 0.06, 2.15, sign_m, 0.02, 0.52, 0.98, 0.98, "BOTH")
    manifest["props"]["prop_gantry_exit"] = _finalize_and_export(bm, slot_list, "prop_gantry_exit", "prop_gantry_exit.glb")

    # Entry gantry (single heavy cantilever mast at x=-5.15m outer sidewalk reaching across x=0 ramp center)
    _clear_scene()
    mats = _build_arch_materials()
    slot_list, slot_map = [], {}
    slot = lambda k: _mat_slot(mats, slot_list, slot_map, k)
    bm = bmesh.new()
    uv = bm.loops.layers.uv.verify()
    col = bm.loops.layers.color.verify()
    steel = slot("TrimAluminum")
    dark = slot("TrimDarkSteel")
    sign_m = slot("HighwaySignGreen")
    mx = -5.15
    _add_box(bm, uv, col, mx, 0, 0.0, 1.05, 1.05, 0.55, dark)
    _add_cylinder(bm, uv, col, mx, 0, 0.55, 0.28, 0.24, 6.55, 10, steel, smooth=True)
    # Dual-chord steel lattice cantilever arm from outer sidewalk (mx=-5.15) to +3.6m over ramp
    _add_box(bm, uv, col, -0.78, 0, 5.65, 8.95, 0.30, 0.24, steel)
    _add_box(bm, uv, col, -0.78, 0, 6.65, 8.95, 0.30, 0.24, steel)
    for wx in (-4.4, -3.0, -1.6, -0.2, 1.2, 2.6, 3.6):
        _add_box(bm, uv, col, wx, 0, 5.75, 0.14, 0.22, 0.92, dark)
    # Crisp green Japanese ETC highway entrance sign centered over ramp (x=-0.3), facing oncoming drivers (-Y in Blender)
    _add_box(bm, uv, col, -0.3, -0.22, 5.35, 5.8, 0.14, 1.90, dark)
    _add_sign_panel(bm, uv, col, -0.3, -0.31, 5.45, 5.6, 0.06, 1.70, sign_m, 0.02, 0.02, 0.98, 0.48, "BOTH")
    manifest["props"]["prop_gantry_entry"] = _finalize_and_export(
        bm, slot_list, "prop_gantry_entry", "prop_gantry_entry.glb", recenter_xy=False, ground_z=True
    )

    # 4. Japanese Cantilever Traffic Signal Mast (pole at X=-2.2, arm reaching +X over roadway)
    _clear_scene()
    mats = _build_arch_materials()
    slot_list, slot_map = [], {}
    slot = lambda k: _mat_slot(mats, slot_list, slot_map, k)
    bm = bmesh.new()
    uv = bm.loops.layers.uv.verify()
    col = bm.loops.layers.color.verify()
    pole_w = slot("TrussWhite")
    dark_h = slot("TrimDarkSteel")
    s_red = slot("SignalRed")
    s_yel = slot("SignalYellow")
    s_grn = slot("SignalGreen")
    px = -2.2
    _add_cylinder(bm, uv, col, px, 0, 0, 0.24, 0.20, 0.45, 8, dark_h, smooth=False)
    _add_cylinder(bm, uv, col, px, 0, 0.45, 0.15, 0.11, 5.85, 8, pole_w, smooth=False)
    # Horizontal cantilever arm extending +4.6m over travel lanes at z = 5.6m
    _add_box(bm, uv, col, px + 2.3, 0, 5.65, 4.7, 0.14, 0.14, pole_w)
    _add_box(bm, uv, col, px + 1.2, 0, 5.95, 2.4, 0.09, 0.09, pole_w)
    # Main horizontal 3-light signal housing facing -Y (and -/+Y visibility)
    hx = px + 3.25
    _add_box(bm, uv, col, hx, 0, 5.45, 1.55, 0.34, 0.56, dark_h)
    _add_box(bm, uv, col, hx - 0.46, -0.19, 5.58, 0.28, 0.06, 0.28, s_red)
    _add_box(bm, uv, col, hx, -0.19, 5.58, 0.28, 0.06, 0.28, s_yel)
    _add_box(bm, uv, col, hx + 0.46, -0.19, 5.58, 0.28, 0.06, 0.28, s_grn)
    # Secondary pedestrian signal box on mast at z = 2.95m
    _add_box(bm, uv, col, px + 0.24, 0, 2.95, 0.32, 0.30, 0.65, dark_h)
    _add_box(bm, uv, col, px + 0.24, -0.16, 3.04, 0.16, 0.04, 0.16, s_grn)
    _add_box(bm, uv, col, px + 0.24, -0.16, 3.30, 0.16, 0.04, 0.16, s_red)
    manifest["props"]["prop_traffic_signal"] = _finalize_and_export(bm, slot_list, "prop_traffic_signal", "prop_traffic_signal.glb")

    # 5. Japanese White Tubular Pedestrian Guardrail (4.2m segment along X)
    _clear_scene()
    mats = _build_arch_materials()
    slot_list, slot_map = [], {}
    slot = lambda k: _mat_slot(mats, slot_list, slot_map, k)
    bm = bmesh.new()
    uv = bm.loops.layers.uv.verify()
    col = bm.loops.layers.color.verify()
    rail_w = slot("TrussWhite")
    base_d = slot("TrimDarkSteel")
    refl_y = slot("HazardYellow")
    for px_p in (-1.95, 0.0, 1.95):
        _add_cylinder(bm, uv, col, px_p, 0, 0, 0.048, 0.045, 0.86, 8, rail_w, smooth=False)
        _add_box(bm, uv, col, px_p, 0, 0, 0.14, 0.14, 0.04, base_d)
    _add_box(bm, uv, col, 0, 0, 0.78, 4.15, 0.075, 0.075, rail_w)
    _add_box(bm, uv, col, 0, 0, 0.42, 4.10, 0.065, 0.065, rail_w)
    _add_box(bm, uv, col, -1.95, 0, 0.66, 0.10, 0.10, 0.07, refl_y)
    _add_box(bm, uv, col, 1.95, 0, 0.66, 0.10, 0.10, 0.07, refl_y)
    manifest["props"]["prop_guardrail_jp"] = _finalize_and_export(bm, slot_list, "prop_guardrail_jp", "prop_guardrail_jp.glb")

    # 6. Glowing Japanese Street Vending Machines (Blue & Red variants facing -Y)
    for v_key, v_mat_name in [("prop_vending", "VendingBlue"), ("prop_vending_red", "VendingRed")]:
        _clear_scene()
        mats = _build_arch_materials()
        slot_list, slot_map = [], {}
        slot = lambda k: _mat_slot(mats, slot_list, slot_map, k)
        bm = bmesh.new()
        uv = bm.loops.layers.uv.verify()
        col = bm.loops.layers.color.verify()
        v_body = slot(v_mat_name)
        v_dark = slot("TrimDarkSteel")
        v_alum = slot("TrimAluminum")
        v_glow = slot("LampGlow")
        v_sign = slot("SignageTokyo")
        can_mats = [slot("VendingRed"), slot("VendingBlue"), slot("TrashGreen"), slot("HazardYellow")]
        # Outer steel cabinet + side trim
        _add_box(bm, uv, col, 0, 0, 0.06, 1.14, 0.72, 1.82, v_body)
        _add_box(bm, uv, col, -0.50, 0, 0.0, 0.10, 0.62, 0.06, v_dark)
        _add_box(bm, uv, col, 0.50, 0, 0.0, 0.10, 0.62, 0.06, v_dark)
        # Glowing display window backing + 3 horizontal drink shelves with miniature colorful bottles/cans
        _add_box(bm, uv, col, -0.06, -0.365, 0.66, 0.84, 0.03, 0.90, v_glow)
        for si, sz in enumerate((0.72, 1.00, 1.28)):
            _add_box(bm, uv, col, -0.06, -0.38, sz, 0.80, 0.04, 0.025, v_alum)
            for ci in range(6):
                cx = -0.38 + ci * 0.125
                cm = can_mats[(ci + si) % len(can_mats)]
                _add_box(bm, uv, col, cx, -0.39, sz + 0.03, 0.075, 0.045, 0.15, cm)
        # Digital payment/coin bezel + lower pickup flap + illuminated header marquee
        _add_box(bm, uv, col, 0.44, -0.37, 0.72, 0.15, 0.04, 0.62, v_dark)
        _add_box(bm, uv, col, 0.44, -0.395, 1.05, 0.09, 0.02, 0.14, v_glow)
        _add_box(bm, uv, col, -0.03, -0.37, 0.22, 0.88, 0.05, 0.24, v_dark)
        _add_box(bm, uv, col, -0.03, -0.385, 0.26, 0.82, 0.03, 0.16, v_alum)
        _add_sign_panel(bm, uv, col, 0, -0.37, 1.64, 0.98, 0.04, 0.20, v_sign, 0.02, 0.26, 0.24, 0.49, "-Y")
        manifest["props"][v_key] = _finalize_and_export(bm, slot_list, v_key, f"{v_key}.glb")

    # 7. Tokyo Glass & Steel Transit Bus Shelter (4.6m wide, open toward -Y roadway)
    _clear_scene()
    mats = _build_arch_materials()
    slot_list, slot_map = [], {}
    slot = lambda k: _mat_slot(mats, slot_list, slot_map, k)
    bm = bmesh.new()
    uv = bm.loops.layers.uv.verify()
    col = bm.loops.layers.color.verify()
    s_dark = slot("TrimDarkSteel")
    s_alum = slot("TrimAluminum")
    s_wood = slot("WoodSoffit")
    s_glass = slot("BusStopGlass")
    s_ad = slot("SignageTokyo")
    # Back support columns + bench
    for sx in (-2.0, 0.0, 2.0):
        _add_box(bm, uv, col, sx, 0.65, 0, 0.14, 0.14, 2.52, s_dark)
    _add_box(bm, uv, col, -0.45, 0.62, 0.12, 2.8, 0.05, 2.25, s_glass)
    _add_box(bm, uv, col, -0.5, 0.35, 0.46, 2.3, 0.48, 0.08, s_wood)
    # Illuminated vertical route ad lightbox at right end of shelter
    _add_box(bm, uv, col, 1.85, 0.0, 0, 0.26, 1.35, 2.45, s_dark)
    _add_sign_panel(bm, uv, col, 1.69, 0.0, 0.28, 0.05, 1.05, 1.85, s_ad, 0.26, 0.76, 0.49, 0.99, "-X")
    # Cantilevered roof canopy
    _add_box(bm, uv, col, 0, 0.0, 2.48, 4.75, 1.68, 0.14, s_alum)
    _add_box(bm, uv, col, 0, 0.0, 2.44, 4.55, 1.52, 0.06, s_wood)
    manifest["props"]["prop_bus_shelter"] = _finalize_and_export(bm, slot_list, "prop_bus_shelter", "prop_bus_shelter.glb")

    # 8. Pedestrian Bollard (0.18m diameter, 0.88m tall)
    _clear_scene()
    mats = _build_arch_materials()
    slot_list, slot_map = [], {}
    slot = lambda k: _mat_slot(mats, slot_list, slot_map, k)
    bm = bmesh.new()
    uv = bm.loops.layers.uv.verify()
    col = bm.loops.layers.color.verify()
    _add_cylinder(bm, uv, col, 0, 0, 0, 0.095, 0.085, 0.74, 10, slot("TrimDarkSteel"), smooth=True)
    _add_cylinder(bm, uv, col, 0, 0, 0.74, 0.086, 0.086, 0.08, 10, slot("HazardYellow"), smooth=True)
    _add_cylinder(bm, uv, col, 0, 0, 0.82, 0.086, 0.065, 0.06, 10, slot("TrimAluminum"), smooth=True)
    manifest["props"]["prop_bollard"] = _finalize_and_export(bm, slot_list, "prop_bollard", "prop_bollard.glb")

    # 9. Japanese Dual-Bin Recycling & Combustible Street Trash Can (faces -Y)
    _clear_scene()
    mats = _build_arch_materials()
    slot_list, slot_map = [], {}
    slot = lambda k: _mat_slot(mats, slot_list, slot_map, k)
    bm = bmesh.new()
    uv = bm.loops.layers.uv.verify()
    col = bm.loops.layers.color.verify()
    t_alum = slot("TrimAluminum")
    t_dark = slot("TrimDarkSteel")
    t_blue = slot("VendingBlue")
    t_green = slot("TrashGreen")
    for lx in (-0.42, 0.42):
        _add_box(bm, uv, col, lx, -0.18, 0.0, 0.06, 0.06, 0.12, t_dark)
        _add_box(bm, uv, col, lx, 0.18, 0.0, 0.06, 0.06, 0.12, t_dark)
    _add_box(bm, uv, col, -0.25, 0.0, 0.10, 0.48, 0.48, 0.66, t_blue)
    _add_box(bm, uv, col, 0.25, 0.0, 0.10, 0.48, 0.48, 0.66, t_green)
    _add_box(bm, uv, col, 0.0, 0.0, 0.76, 1.06, 0.54, 0.20, t_alum)
    _add_box(bm, uv, col, -0.25, -0.25, 0.66, 0.28, 0.04, 0.12, t_dark)
    _add_box(bm, uv, col, 0.25, -0.25, 0.66, 0.28, 0.04, 0.12, t_dark)
    manifest["props"]["prop_trash_bin"] = _finalize_and_export(bm, slot_list, "prop_trash_bin", "prop_trash_bin.glb")

    # 10. Modern Tokyo Sidewalk & Park Timber/Steel Bench (faces -Y)
    _clear_scene()
    mats = _build_arch_materials()
    slot_list, slot_map = [], {}
    slot = lambda k: _mat_slot(mats, slot_list, slot_map, k)
    bm = bmesh.new()
    uv = bm.loops.layers.uv.verify()
    col = bm.loops.layers.color.verify()
    b_dark = slot("TrimDarkSteel")
    b_wood = slot("WoodSoffit")
    for lx in (-0.82, 0.0, 0.82):
        _add_box(bm, uv, col, lx, -0.20, 0.0, 0.08, 0.08, 0.44, b_dark)
        _add_box(bm, uv, col, lx, 0.22, 0.0, 0.08, 0.08, 0.82, b_dark)
        _add_box(bm, uv, col, lx, 0.01, 0.42, 0.08, 0.50, 0.06, b_dark)
    for lx in (-0.94, 0.94):
        _add_box(bm, uv, col, lx, -0.02, 0.60, 0.06, 0.44, 0.05, b_dark)
    for sy in (-0.21, -0.09, 0.03, 0.15):
        _add_box(bm, uv, col, 0.0, sy, 0.45, 1.94, 0.09, 0.04, b_wood)
    for sz in (0.56, 0.68, 0.80):
        _add_box(bm, uv, col, 0.0, 0.21, sz, 1.94, 0.04, 0.08, b_wood)
    manifest["props"]["prop_bench"] = _finalize_and_export(bm, slot_list, "prop_bench", "prop_bench.glb")

    # 11. Iconic Red Japanese Street Postbox (faces -Y)
    _clear_scene()
    mats = _build_arch_materials()
    slot_list, slot_map = [], {}
    slot = lambda k: _mat_slot(mats, slot_list, slot_map, k)
    bm = bmesh.new()
    uv = bm.loops.layers.uv.verify()
    col = bm.loops.layers.color.verify()
    p_red = slot("PostboxRed")
    p_dark = slot("TrimDarkSteel")
    p_alum = slot("TrimAluminum")
    p_white = slot("TrussWhite")
    _add_box(bm, uv, col, 0.0, 0.0, 0.0, 0.36, 0.36, 0.06, p_dark)
    _add_cylinder(bm, uv, col, 0.0, 0.0, 0.06, 0.11, 0.10, 0.58, 10, p_dark, smooth=True)
    _add_box(bm, uv, col, 0.0, 0.0, 0.64, 0.52, 0.48, 0.68, p_red)
    _add_box(bm, uv, col, 0.0, 0.0, 1.32, 0.54, 0.50, 0.06, p_red)
    _add_box(bm, uv, col, 0.0, -0.245, 1.24, 0.48, 0.02, 0.05, p_white)
    _add_box(bm, uv, col, -0.13, -0.25, 1.12, 0.18, 0.04, 0.05, p_alum)
    _add_box(bm, uv, col, 0.13, -0.25, 1.12, 0.18, 0.04, 0.05, p_alum)
    manifest["props"]["prop_postbox"] = _finalize_and_export(bm, slot_list, "prop_postbox", "prop_postbox.glb")

    # 12. Architectural Stone Hedge Planter Box (2.4m x 0.95m) with Botanical Foliage Sprigs
    _clear_scene()
    mats = _build_arch_materials()
    slot_list, slot_map = [], {}
    slot = lambda k: _mat_slot(mats, slot_list, slot_map, k)
    bm = bmesh.new()
    uv = bm.loops.layers.uv.verify()
    col = bm.loops.layers.color.verify()
    pl_stone = slot("WallStone")
    pl_dark = slot("WallConcreteDark")
    pl_soil = slot("BarkTrunk")
    planter_tex = os.path.join(TEX_DIR, "foliage_zelkova_sprig.png")
    if os.path.exists(planter_tex):
        pl_fol_mat = build_detailed_trees._make_foliage_mask_material("PlanterFoliageLeaf", planter_tex, alpha_cutoff=0.40)
        pl_leaf = len(slot_list)
        slot_list.append(pl_fol_mat)
    else:
        pl_leaf = slot("FoliageLeaf")
    _add_box(bm, uv, col, 0.0, 0.0, 0.0, 2.40, 0.95, 0.46, pl_stone)
    _add_box(bm, uv, col, 0.0, 0.0, 0.46, 2.46, 1.00, 0.08, pl_dark)
    _add_box(bm, uv, col, 0.0, 0.0, 0.46, 2.18, 0.72, 0.14, pl_soil)
    if os.path.exists(planter_tex):
        p_rng = random.Random(5012)
        c_center = Vector((0.0, 0.0, 0.74))
        for k in range(14):
            hx = -0.88 + (k / 13.0) * 1.76 + p_rng.uniform(-0.06, 0.06)
            hy = p_rng.uniform(-0.20, 0.20)
            hz = p_rng.uniform(0.66, 0.78)
            build_detailed_trees._add_curved_foliage_cluster(
                bm, uv, col, Vector((hx, hy, hz)), p_rng.uniform(0.28, 0.38), pl_leaf, p_rng, c_center, 1.15
            )
    else:
        for f in bm.faces:
            for lp in f.loops:
                lp[uv].uv = (lp.vert.co.x * 0.4, lp.vert.co.z * 0.4)
                lp[col] = (0.9, 0.9, 0.9, 1.0)
    manifest["props"]["prop_planter"] = _finalize_and_export(bm, slot_list, "prop_planter", "prop_planter.glb")

    # 13. Tokyo Steel Bicycle Parking Rack with 2 Commuter Bicycles
    _clear_scene()
    mats = _build_arch_materials()
    slot_list, slot_map = [], {}
    slot = lambda k: _mat_slot(mats, slot_list, slot_map, k)
    bm = bmesh.new()
    uv = bm.loops.layers.uv.verify()
    col = bm.loops.layers.color.verify()
    rk_alum = slot("TrimAluminum")
    rk_dark = slot("TrimDarkSteel")
    rk_blue = slot("VendingBlue")
    rk_red = slot("VendingRed")
    _add_box(bm, uv, col, 0.0, 0.0, 0.0, 2.45, 0.55, 0.04, rk_alum)
    for rx in (-0.95, 0.0, 0.95):
        _add_strut(bm, uv, col, Vector((rx, -0.24, 0.04)), Vector((rx, -0.24, 0.66)), 0.03, 0.03, 6, rk_alum)
        _add_strut(bm, uv, col, Vector((rx, 0.24, 0.04)), Vector((rx, 0.24, 0.66)), 0.03, 0.03, 6, rk_alum)
        _add_strut(bm, uv, col, Vector((rx, -0.24, 0.66)), Vector((rx, 0.24, 0.66)), 0.03, 0.03, 6, rk_alum)
    for bx, bmat in ((-0.52, rk_blue), (0.52, rk_red)):
        # Front & rear bike wheels (octagonal thin cylinders turned sideways along X)
        for wy in (-0.42, 0.42):
            _add_strut(bm, uv, col, Vector((bx - 0.03, wy, 0.30)), Vector((bx + 0.03, wy, 0.30)), 0.27, 0.27, 8, rk_dark, cap=True)
        _add_strut(bm, uv, col, Vector((bx, -0.42, 0.30)), Vector((bx, -0.24, 0.78)), 0.024, 0.024, 4, bmat)
        _add_strut(bm, uv, col, Vector((bx, 0.42, 0.30)), Vector((bx, 0.14, 0.68)), 0.024, 0.024, 4, bmat)
        _add_strut(bm, uv, col, Vector((bx, -0.26, 0.66)), Vector((bx, 0.16, 0.60)), 0.024, 0.024, 4, bmat)
        _add_strut(bm, uv, col, Vector((bx, -0.24, 0.78)), Vector((bx, 0.0, 0.34)), 0.022, 0.022, 4, bmat)
        _add_box(bm, uv, col, bx, -0.26, 0.86, 0.44, 0.04, 0.04, rk_alum)
        _add_box(bm, uv, col, bx, 0.15, 0.74, 0.12, 0.22, 0.06, rk_dark)
        _add_box(bm, uv, col, bx, -0.42, 0.66, 0.24, 0.18, 0.16, rk_alum)
    manifest["props"]["prop_bike_rack"] = _finalize_and_export(bm, slot_list, "prop_bike_rack", "prop_bike_rack.glb")

    # 14. Roadside Electrical Transformer Cabinet (1.15m x 0.68m x 1.48m)
    _clear_scene()
    mats = _build_arch_materials()
    slot_list, slot_map = [], {}
    slot = lambda k: _mat_slot(mats, slot_list, slot_map, k)
    bm = bmesh.new()
    uv = bm.loops.layers.uv.verify()
    col = bm.loops.layers.color.verify()
    u_con = slot("WallConcrete")
    u_alum = slot("WallMetal")
    u_dark = slot("TrimDarkSteel")
    u_yel = slot("HazardYellow")
    _add_box(bm, uv, col, 0.0, 0.0, 0.0, 1.24, 0.76, 0.16, u_con)
    _add_box(bm, uv, col, 0.0, 0.0, 0.16, 1.14, 0.66, 1.26, u_alum)
    _add_box(bm, uv, col, 0.0, 0.0, 1.42, 1.18, 0.70, 0.08, u_dark)
    _add_box(bm, uv, col, 0.0, -0.335, 0.22, 0.03, 0.02, 1.14, u_dark)
    _add_box(bm, uv, col, -0.32, -0.335, 1.05, 0.24, 0.02, 0.24, u_dark)
    _add_box(bm, uv, col, 0.30, -0.335, 0.92, 0.18, 0.02, 0.14, u_yel)
    manifest["props"]["prop_utility_box"] = _finalize_and_export(bm, slot_list, "prop_utility_box", "prop_utility_box.glb")

    # 15. Detailed 64m Rainbow Bridge Twin-Pylon Suspension Tower (cables rest cleanly in saddles at z=60.5m)
    _clear_scene()
    mats = _build_arch_materials()
    slot_list, slot_map = [], {}
    slot = lambda k: _mat_slot(mats, slot_list, slot_map, k)
    bm = bmesh.new()
    uv = bm.loops.layers.uv.verify()
    col = bm.loops.layers.color.verify()
    tw = slot("TrussWhite")
    tm = slot("WallMetal")
    cd = slot("WallConcreteDark")
    cl = slot("WallConcrete")
    sd = slot("TrimDarkSteel")
    al = slot("TrimAluminum")
    tg = slot("TowerGlow")
    bc = slot("BeaconRed")

    for sx in (-10.6, 10.6):
        # Stepped marine concrete caisson pier extending below water (-2.0..14.6m)
        _add_box(bm, uv, col, sx, 0, -2.0, 5.2, 6.2, 3.6, cd)
        _add_box(bm, uv, col, sx, 0, 1.6, 4.3, 5.2, 11.4, cl)
        _add_box(bm, uv, col, sx, 0, 13.0, 4.7, 5.6, 1.6, cd)
        # Fluted tapered steel box pylon shaft (14.6..61.8m)
        _add_box(bm, uv, col, sx, 0, 14.6, 2.35, 2.85, 24.0, tw)
        _add_box(bm, uv, col, sx, 0, 38.6, 2.05, 2.45, 22.8, tw)
        # Recessed vertical architectural panel flutes + subtle amber uplight strips
        _add_box(bm, uv, col, sx, -1.38, 15.2, 1.05, 0.22, 44.5, tm)
        _add_box(bm, uv, col, sx, 1.38, 15.2, 1.05, 0.22, 44.5, tm)
        _add_box(bm, uv, col, sx + (1.14 if sx > 0 else -1.14), 0, 16.0, 0.14, 0.28, 43.0, tg)
        # Horizontal bolted diaphragm collar bands
        for cz in (21.5, 29.0, 38.6, 46.5, 55.0):
            cw = 2.55 if cz < 38.6 else 2.25
            cd_y = 3.05 if cz < 38.6 else 2.65
            _add_box(bm, uv, col, sx, 0, cz, cw, cd_y, 0.55, sd)
        # Crown cast-steel main cable saddle (exact center at z=60.5m) + beacon mast
        _add_box(bm, uv, col, sx, 0, 60.0, 2.35, 3.1, 1.5, sd)
        _add_box(bm, uv, col, sx, 0, 61.5, 1.75, 2.1, 1.6, al)
        _add_cylinder(bm, uv, col, sx, 0, 63.1, 0.14, 0.08, 2.6, 8, tw, smooth=True)
        _add_box(bm, uv, col, sx, 0, 65.7, 0.45, 0.45, 0.45, bc)

    # Lower under-deck portal girder & haunches (z = 10.6..12.4m, clears 13.8m bridge soffit cleanly)
    _add_box(bm, uv, col, 0, 0, 10.8, 17.5, 2.2, 1.6, cl)
    for sx_s in (-1, 1):
        _add_strut(bm, uv, col, Vector((sx_s * 9.0, 0, 6.2)), Vector((sx_s * 4.5, 0, 11.2)), 0.35, 0.35, 4, cd)

    # 3 Upper Steel Cross-Portal Girders with Diagonal X-Bracing Trusses
    for p_bot, p_top in ((27.0, 30.8), (42.5, 46.0), (55.2, 58.6)):
        _add_box(bm, uv, col, 0, 0, p_bot, 19.6, 1.7, 0.55, tw)
        _add_box(bm, uv, col, 0, 0, p_top - 0.55, 19.6, 1.7, 0.55, tw)
        _add_box(bm, uv, col, 0, 0, p_top - 0.18, 19.2, 0.30, 0.18, tg)
        # 4 X-truss portal bays
        bays = [-9.4, -4.7, 0.0, 4.7, 9.4]
        for bi in range(4):
            x0b, x1b = bays[bi], bays[bi + 1]
            _add_strut(bm, uv, col, Vector((x0b, 0, p_bot + 0.3)), Vector((x1b, 0, p_top - 0.3)), 0.18, 0.18, 4, tw)
            _add_strut(bm, uv, col, Vector((x1b, 0, p_bot + 0.3)), Vector((x0b, 0, p_top - 0.3)), 0.18, 0.18, 4, tw)
            if bi in (1, 2):
                _add_strut(bm, uv, col, Vector((x0b, 0, p_bot + 0.3)), Vector((x0b, 0, p_top - 0.3)), 0.22, 0.22, 4, sd)
    manifest["props"]["prop_bridge_tower"] = _finalize_and_export(
        bm, slot_list, "prop_bridge_tower", "prop_bridge_tower.glb", recenter_xy=False, ground_z=False
    )

    # 16. Odaiba Giant Ferris Wheel A-Frame Truss Base + Illuminated Boarding Pavilion (hub axle at z=38.0m)
    _clear_scene()
    mats = _build_arch_materials()
    slot_list, slot_map = [], {}
    slot = lambda k: _mat_slot(mats, slot_list, slot_map, k)
    bm = bmesh.new()
    uv = bm.loops.layers.uv.verify()
    col = bm.loops.layers.color.verify()
    ftw = slot("TrussWhite")
    fdk = slot("TrimDarkSteel")
    fal = slot("TrimAluminum")
    fcl = slot("WallConcrete")
    fst = slot("WallStone")
    fgl = slot("GlassLobby")
    fwd = slot("WoodSoffit")
    ftg = slot("TowerGlow")

    # Marine concrete caisson & plaza terrace (-3.5..0.85m, seats squarely in ocean water)
    _add_cylinder(bm, uv, col, 0, 0, -3.5, 21.0, 20.0, 3.6, 12, fcl, smooth=False)
    _add_cylinder(bm, uv, col, 0, 0, 0.1, 19.5, 19.5, 0.75, 12, fst, smooth=False)
    # Boarding station glass & timber pavilion under wheel
    _add_box(bm, uv, col, 0, 0, 0.85, 16.0, 9.2, 4.6, fgl, uv_mode="curtain")
    _add_box(bm, uv, col, 0, 0, 5.45, 18.0, 10.6, 0.55, fal)
    _add_box(bm, uv, col, 0, 0, 5.30, 17.4, 10.0, 0.20, fwd)
    # Stepped boarding stairs & side piers
    _add_box(bm, uv, col, 0, -5.6, 0.85, 8.5, 2.2, 0.45, fcl)
    _add_box(bm, uv, col, 0, 5.6, 0.85, 8.5, 2.2, 0.45, fcl)
    for sx in (-1, 1):
        for sy in (-4.8, 4.8):
            _add_box(bm, uv, col, sx * 15.2, sy, 0.85, 3.4, 2.4, 1.4, fcl)

    # Splayed open steel lattice A-frame support towers up to z=38.0m axle bearings
    hub_z = 38.0
    for sy in (-4.8, 4.8):
        # Twin splayed lattice legs (base x=+-15.2, z=2.0 -> axle x=0, y=sy, z=hub_z)
        _add_box(bm, uv, col, 0, sy, hub_z - 1.1, 3.2, 1.6, 2.2, fdk)
        _add_strut(bm, uv, col, Vector((0, -4.9, hub_z)), Vector((0, 4.9, hub_z)), 0.72, 0.72, 12, fal, cap=True)
        for sx in (-1, 1):
            p_base_a = Vector((sx * 15.2 - 0.55, sy, 2.0))
            p_base_b = Vector((sx * 15.2 + 0.55, sy, 2.0))
            p_top_a = Vector((sx * 0.65 - 0.32, sy, hub_z - 0.4))
            p_top_b = Vector((sx * 0.65 + 0.32, sy, hub_z - 0.4))
            _add_strut(bm, uv, col, p_base_a, p_top_a, 0.36, 0.28, 6, ftw)
            _add_strut(bm, uv, col, p_base_b, p_top_b, 0.36, 0.28, 6, ftw)
            # 6 K-lacing truss rungs between leg chords
            for k in range(6):
                t0, t1 = k / 6.0, (k + 1) / 6.0
                la = p_base_a.lerp(p_top_a, t0)
                lb = p_base_b.lerp(p_top_b, t0)
                la2 = p_base_a.lerp(p_top_a, t1)
                lb2 = p_base_b.lerp(p_top_b, t1)
                _add_strut(bm, uv, col, la, lb2, 0.14, 0.14, 4, ftw)
                _add_strut(bm, uv, col, lb, la2, 0.14, 0.14, 4, ftw)
                _add_strut(bm, uv, col, la2, lb2, 0.14, 0.14, 4, fdk)
        # Cross tie beams spanning between left/right legs of the A-frame
        for frac in (0.35, 0.68):
            x_tie = 15.2 * (1.0 - frac) + 0.65 * frac
            z_tie = 2.0 * (1.0 - frac) + (hub_z - 0.4) * frac
            _add_strut(bm, uv, col, Vector((-x_tie, sy, z_tie)), Vector((x_tie, sy, z_tie)), 0.22, 0.22, 4, ftw)
    # Transverse tie bracing connecting front & rear A-frame planes at axle height and z=16m
    for z_br, x_br in ((18.0, 8.8), (28.0, 4.4)):
        for sx in (-1, 1):
            _add_strut(bm, uv, col, Vector((sx * x_br, -4.8, z_br)), Vector((sx * x_br, 4.8, z_br)), 0.20, 0.20, 4, fdk)
    manifest["props"]["prop_ferris_base"] = _finalize_and_export(
        bm, slot_list, "prop_ferris_base", "prop_ferris_base.glb", recenter_xy=False, ground_z=False
    )

    # 17. 58m-Diameter 3D Space-Frame Ferris Wheel Rotor (centered strictly at (0,0,0) in X-Z plane)
    _clear_scene()
    mats = _build_arch_materials()
    slot_list, slot_map = [], {}
    slot = lambda k: _mat_slot(mats, slot_list, slot_map, k)
    bm = bmesh.new()
    uv = bm.loops.layers.uv.verify()
    col = bm.loops.layers.color.verify()
    rw = slot("TrussWhite")
    ral = slot("TrimAluminum")
    rdk = slot("TrimDarkSteel")
    rglow = slot("TowerGlow")
    rneon = slot("SignageTokyo")

    # Central hub drum + illuminated Odaiba medallion
    _add_strut(bm, uv, col, Vector((0, -2.5, 0)), Vector((0, 2.5, 0)), 1.9, 1.9, 16, rdk, cap=True)
    _add_strut(bm, uv, col, Vector((0, -2.7, 0)), Vector((0, 2.7, 0)), 1.15, 1.15, 16, rglow, cap=True)

    r_out, r_in, r_mid = 29.0, 26.2, 14.5
    n_seg = 24
    for i in range(n_seg):
        a0 = (i / n_seg) * math.pi * 2.0
        a1 = ((i + 1) / n_seg) * math.pi * 2.0
        am = 0.5 * (a0 + a1)
        ca0, sa0 = math.cos(a0), math.sin(a0)
        ca1, sa1 = math.cos(a1), math.sin(a1)
        cam, sam = math.cos(am), math.sin(am)

        # Twin plane outer & inner structural hoop rings + middle bracing ring
        for sy_o, sy_i in ((-1.75, -1.35), (1.75, 1.35)):
            p_o0 = Vector((ca0 * r_out, sy_o, sa0 * r_out))
            p_o1 = Vector((ca1 * r_out, sy_o, sa1 * r_out))
            p_i0 = Vector((ca0 * r_in, sy_i, sa0 * r_in))
            p_i1 = Vector((ca1 * r_in, sy_i, sa1 * r_in))
            _add_strut(bm, uv, col, p_o0, p_o1, 0.22, 0.22, 4, rw)
            _add_strut(bm, uv, col, p_i0, p_i1, 0.20, 0.20, 4, ral)
            _add_strut(bm, uv, col, Vector((ca0 * r_mid, sy_i * 0.7, sa0 * r_mid)), Vector((ca1 * r_mid, sy_i * 0.7, sa1 * r_mid)), 0.14, 0.14, 4, rw)
            # Radial & diagonal rim truss web struts
            _add_strut(bm, uv, col, p_i0, p_o0, 0.13, 0.13, 4, rw)
            _add_strut(bm, uv, col, p_i0, p_o1, 0.11, 0.11, 4, ral)
            # Subtle perimeter rim illumination nodes
            _add_strut(bm, uv, col, Vector((cam * r_out, sy_o, sam * r_out)), Vector((cam * (r_out - 0.5), sy_o, sam * (r_out - 0.5))), 0.16, 0.16, 4, rglow if i % 2 == 0 else rneon)
            # Twin tension spokes radiating from hub out to inner truss ring
            _add_strut(bm, uv, col, Vector((ca0 * 1.8, sy_i * 0.85, sa0 * 1.8)), p_i0, 0.09, 0.09, 4, rw)

        # Lateral crossbars spanning Y between front & back wheel planes at gondola axles & inner chord
        _add_strut(bm, uv, col, Vector((ca0 * r_out, -1.75, sa0 * r_out)), Vector((ca0 * r_out, 1.75, sa0 * r_out)), 0.15, 0.15, 4, rdk)
        _add_strut(bm, uv, col, Vector((ca0 * r_in, -1.35, sa0 * r_in)), Vector((ca0 * r_in, 1.35, sa0 * r_in)), 0.12, 0.12, 4, ral)
    manifest["props"]["prop_ferris_wheel"] = _finalize_and_export(
        bm, slot_list, "prop_ferris_wheel", "prop_ferris_wheel.glb", recenter_xy=False, ground_z=False
    )

    # 18. Panoramic Glass Ferris Wheel Passenger Gondola (top hanger pivot strictly at (0,0,0), hangs to z=-3.0m)
    _clear_scene()
    mats = _build_arch_materials()
    slot_list, slot_map = [], {}
    slot = lambda k: _mat_slot(mats, slot_list, slot_map, k)
    bm = bmesh.new()
    uv = bm.loops.layers.uv.verify()
    col = bm.loops.layers.color.verify()
    gw = slot("TrussWhite")
    gbl = slot("VendingBlue")
    gdk = slot("TrimDarkSteel")
    ggl = slot("GlassLobby")
    _add_box(bm, uv, col, 0, 0, -0.45, 0.20, 0.90, 0.55, gdk)
    _add_strut(bm, uv, col, Vector((0, 0, -0.25)), Vector((0, 0, -0.95)), 0.07, 0.07, 4, gdk)
    # Cabin roof cap & ventilation dome
    _add_box(bm, uv, col, 0, 0, -1.08, 1.75, 1.55, 0.22, gbl)
    _add_box(bm, uv, col, 0, 0, -0.92, 0.95, 0.85, 0.14, gw)
    # Panoramic illuminated glass cabin + dark structural corner posts + lower hull
    _add_box(bm, uv, col, 0, 0, -2.35, 1.82, 1.62, 1.28, ggl, uv_mode="curtain")
    for cxp in (-0.90, 0.90):
        for cyp in (-0.80, 0.80):
            _add_box(bm, uv, col, cxp, cyp, -2.36, 0.10, 0.10, 1.30, gdk)
    _add_box(bm, uv, col, 0, 0, -2.98, 1.86, 1.66, 0.65, gw)
    _add_box(bm, uv, col, 0, 0, -3.12, 1.50, 1.30, 0.16, gdk)
    manifest["props"]["prop_ferris_gondola"] = _finalize_and_export(
        bm, slot_list, "prop_ferris_gondola", "prop_ferris_gondola.glb", recenter_xy=False, ground_z=False
    )

    # 19. Japanese Shuto Expressway Tunnel Portal (bore extends +Y in Blender -> -Z out of city in Three.js)
    _clear_scene()
    mats = _build_arch_materials()
    slot_list, slot_map = [], {}
    slot = lambda k: _mat_slot(mats, slot_list, slot_map, k)
    bm = bmesh.new()
    uv = bm.loops.layers.uv.verify()
    col = bm.loops.layers.color.verify()
    tp_con = slot("WallConcrete")
    tp_dk = slot("WallConcreteDark")
    tp_st = slot("WallStone")
    tp_sd = slot("TrimDarkSteel")
    tp_al = slot("TrimAluminum")
    tp_void = slot("TunnelVoid")
    tp_glow = slot("TowerGlow")
    tp_sign = slot("HighwaySignGreen")
    tp_yel = slot("HazardYellow")
    tp_red = slot("BeaconRed")

    # Portal headwall piers framing 25.2m clear avenue opening (x in [-12.6, +12.6], headroom z=6.8m)
    for sx in (-1, 1):
        # Inner concrete safety curb inside tunnel bore (x in [12.6, 13.7])
        _add_box(bm, uv, col, sx * 13.15, 10.6, 0.0, 1.1, 22.0, 0.65, tp_con)
        # Main architectural fluted portal pier (x in [12.6, 17.6], height 9.8m)
        _add_box(bm, uv, col, sx * 15.1, 0.8, 0.0, 5.0, 2.2, 9.8, tp_con)
        # Bold projecting front concrete rib + dark expansion cornice
        _add_box(bm, uv, col, sx * 15.1, -0.45, 0.0, 4.4, 0.6, 9.5, tp_st)
        _add_box(bm, uv, col, sx * 15.1, -0.52, 0.0, 1.6, 0.25, 1.4, tp_dk)
        # Sloped terraced retaining wing-walls tapering from 8.6m -> 3.85m out to x=+-22.6m (meets prop_sound_wall!)
        for wi, (wx, ww, wh) in enumerate(((18.85, 2.5, 7.2), (21.35, 2.5, 5.2), (22.6, 0.8, 3.9))):
            _add_box(bm, uv, col, sx * wx, 0.8 + wi * 0.15, 0.0, ww, 1.6, wh, tp_con)
            _add_box(bm, uv, col, sx * wx, 0.8 + wi * 0.15, wh, ww + 0.12, 1.72, 0.28, tp_dk)
        # Inner tunnel concrete side wall running 22m deep into hillside
        _add_box(bm, uv, col, sx * 14.0, 11.4, 0.0, 2.8, 21.2, 7.2, tp_dk, ao_mul=0.72)
        # Reflective amber/red safety portal chevron markers on inner throat edges
        for bz in (1.1, 2.2, 3.3, 4.4):
            _add_box(bm, uv, col, sx * 12.82, -0.56, bz, 0.36, 0.08, 0.52, tp_yel if int(bz * 10) % 2 == 1 else tp_red)

    # Overhead precast lintel beam & coffered tunnel portal crown (z = 6.8..10.4m)
    _add_box(bm, uv, col, 0.0, 0.8, 6.8, 35.2, 2.2, 3.4, tp_con)
    _add_box(bm, uv, col, 0.0, -0.45, 7.0, 31.2, 0.65, 2.6, tp_st)
    _add_box(bm, uv, col, 0.0, 0.35, 10.2, 35.6, 2.6, 0.48, tp_dk)
    # Angled concrete chamfer ribs at upper tunnel throat corners
    for sx in (-1, 1):
        _add_strut(bm, uv, col, Vector((sx * 12.6, -0.25, 5.2)), Vector((sx * 10.6, -0.25, 6.8)), 0.45, 0.45, 4, tp_dk)
    # Recessed dark tunnel ceiling + 22m deep blackened end bulkhead so zero sky leaks through
    _add_box(bm, uv, col, 0.0, 11.4, 6.8, 28.0, 21.2, 0.65, tp_void, ao_mul=0.6)
    _add_box(bm, uv, col, 0.0, 21.7, 0.0, 28.0, 0.8, 7.2, tp_void, ao_mul=0.5)
    # Dual-tube overhead jet fans + receding warm sodium tunnel wall-washer strips along bore
    for ty in (2.8, 7.8, 12.8, 17.8):
        for sx in (-5.2, 5.2):
            _add_box(bm, uv, col, sx, ty, 6.62, 0.32, 3.2, 0.14, tp_glow)
        for sx in (-11.9, 11.9):
            _add_box(bm, uv, col, sx, ty, 4.4, 0.12, 2.6, 0.24, tp_glow)
    for fx in (-4.4, 4.4):
        _add_strut(bm, uv, col, Vector((fx, 4.5, 6.0)), Vector((fx, 7.2, 6.0)), 0.42, 0.42, 10, tp_al, cap=True)
    # Overhead illuminated green Japanese Shuto tunnel entrance sign facing oncoming drivers (-Y)
    _add_box(bm, uv, col, 0.0, -0.82, 7.35, 10.8, 0.22, 2.15, tp_sd)
    _add_sign_panel(bm, uv, col, 0.0, -0.95, 7.42, 10.4, 0.06, 1.98, tp_sign, 0.02, 0.02, 0.98, 0.48, "-Y")
    # Discrete slim overhead lane-closure amber guidance beacons below sign frame
    for lx in (-7.2, -2.4, 2.4, 7.2):
        _add_box(bm, uv, col, lx, -0.78, 6.95, 0.42, 0.16, 0.22, tp_yel)
    manifest["props"]["prop_tunnel_portal"] = _finalize_and_export(
        bm, slot_list, "prop_tunnel_portal", "prop_tunnel_portal.glb", recenter_xy=False, ground_z=False
    )

    # 20. Modern Tokyo Highway Acoustic Sound Wall (12.0m module along X, glass city face toward -Y)
    _clear_scene()
    mats = _build_arch_materials()
    slot_list, slot_map = [], {}
    slot = lambda k: _mat_slot(mats, slot_list, slot_map, k)
    bm = bmesh.new()
    uv = bm.loops.layers.uv.verify()
    col = bm.loops.layers.color.verify()
    sw_con = slot("WallConcrete")
    sw_dk = slot("WallConcreteDark")
    sw_sd = slot("TrimDarkSteel")
    sw_al = slot("TrimAluminum")
    sw_gl = slot("BusStopGlass")
    sw_yel = slot("HazardYellow")

    # Lower concrete Jersey retaining plinth + chamfered drainage ledge (12.0m wide)
    _add_box(bm, uv, col, 0.0, 0.0, 0.0, 12.0, 0.86, 1.15, sw_con)
    _add_box(bm, uv, col, 0.0, -0.45, 0.0, 12.0, 0.14, 0.35, sw_dk)
    _add_box(bm, uv, col, 0.0, 0.0, 1.15, 12.0, 0.92, 0.14, sw_dk)
    # Regular steel H-column mullions + safety reflector tab
    for px in (-5.85, -2.92, 0.0, 2.92, 5.85):
        _add_box(bm, uv, col, px, 0.0, 1.25, 0.22, 0.32, 2.65, sw_sd)
        _add_box(bm, uv, col, px, -0.44, 0.72, 0.16, 0.05, 0.12, sw_yel)
    # Translucent laminated acoustic polycarbonate/glass barrier bays
    for gx in (-4.38, -1.46, 1.46, 4.38):
        _add_box(bm, uv, col, gx, 0.0, 1.29, 2.68, 0.08, 2.15, sw_gl)
        _add_box(bm, uv, col, gx, 0.0, 2.34, 2.68, 0.11, 0.08, sw_al)
    # Top aluminum acoustic diffraction louver hood curved slightly toward roadway
    _add_box(bm, uv, col, 0.0, -0.05, 3.44, 12.0, 0.34, 0.24, sw_al)
    _add_box(bm, uv, col, 0.0, -0.18, 3.68, 12.0, 0.42, 0.16, sw_sd)
    manifest["props"]["prop_sound_wall"] = _finalize_and_export(
        bm, slot_list, "prop_sound_wall", "prop_sound_wall.glb", recenter_xy=False, ground_z=False
    )


def build_all_city_assets(manifest):
    print("\n=== Building Detailed Multi-Material Tokyo Buildings & Landmark ===")
    build_skyscrapers(manifest)
    build_commercial_and_coastal(manifest)
    build_tokyo_landmark_tower(manifest)

    print("\n=== Building High-Precision Poly Haven Photogrammetry & Botanical Trees ===")
    build_detailed_trees.build_all_high_precision_trees(manifest)

    print("\n=== Building Highway Streetlamps, Barriers, Signals & Tokyo Street Furniture ===")
    _build_street_props(manifest)
