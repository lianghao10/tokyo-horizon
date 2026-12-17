"""
Blender 5.3.1 Asset Normalization, Wheel-Hub Rigging, Grounding & Manifest Pipeline
for Tokyo Horizon (Ground-Up Rebuild).

Processes real artist-sculpted open-source GLBs from raw_assets/ into clean,
uncompressed, metric-scaled, Z=0-grounded GLBs under public/assets/models/:
  - 3 Hero Supercars: hero_ferrari.glb, hero_concept.glb, hero_gt.glb
  - 6 Traffic Vehicles: traffic_sedan/taxi/sports/suv/van/truck.glb
  - 28+ Real Architectural Buildings (skyscrapers, mid-rises, waterfront, industrial)
  - Trees & Street Props (palms, oaks, pines, curved streetlights, barriers, awnings)
  - public/assets/assets_manifest.json (exact dimensions, wheelbases, hub positions)
  - Visual inspection renders in scratch/preview_cars.png & scratch/preview_city_assets.png
"""

import json
import math
import os
import re
import shutil
import sys
import bpy
import bmesh
from mathutils import Euler, Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_detailed_city

ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
RAW_DIR = os.path.join(ROOT_DIR, "raw_assets")
CARS_RAW = os.path.join(RAW_DIR, "cars")
KENNEY_RAW = os.path.join(RAW_DIR, "kenney")
OUT_MODELS = os.path.join(ROOT_DIR, "public", "assets", "models")
MANIFEST_PATH = os.path.join(ROOT_DIR, "public", "assets", "assets_manifest.json")
SCRATCH_DIR = os.path.join(
    os.path.expanduser("~"),
    ".gemini",
    "antigravity",
    "brain",
    "75a956bc-6959-4605-bb39-b9b6af16e559",
    "scratch",
)
os.makedirs(OUT_MODELS, exist_ok=True)
os.makedirs(SCRATCH_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    if not bpy.context.scene.collection:
        col = bpy.data.collections.new("Collection")
        bpy.context.scene.collection.children.link(col)


def bake_world_transforms_and_unparent():
    """Flatten hierarchy transforms directly into mesh object matrix_world and unparent."""
    bpy.context.view_layer.update()
    mesh_objs = [o for o in bpy.data.objects if o.type == "MESH"]
    for o in mesh_objs:
        mw = o.matrix_world.copy()
        o.parent = None
        o.matrix_world = mw
    # Remove leftover empties/lights/cameras
    for o in list(bpy.data.objects):
        if o.type != "MESH":
            bpy.data.objects.remove(o, do_unlink=True)
    bpy.context.view_layer.update()


def apply_transform_to_all_meshes(rot_euler=(0.0, 0.0, 0.0), scale=1.0, offset=(0.0, 0.0, 0.0)):
    """Bake rotation, uniform scale, and translation directly into mesh vertex positions."""
    rot_m = Euler(rot_euler, "XYZ").to_matrix().to_4x4()
    scale_m = Matrix.Scale(scale, 4)
    trans_m = Matrix.Translation(Vector(offset))
    xform = trans_m @ scale_m @ rot_m

    for o in bpy.data.objects:
        if o.type != "MESH" or not o.data:
            continue
        if o.data.users > 1:
            o.data = o.data.copy()
        mw = xform @ o.matrix_world
        o.data.transform(mw)
        o.matrix_world = Matrix.Identity(4)
        o.data.update()
    bpy.context.view_layer.update()


def get_mesh_world_bbox(obj):
    pts = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
    xs = [p.x for p in pts]
    ys = [p.y for p in pts]
    zs = [p.z for p in pts]
    return min(xs), max(xs), min(ys), max(ys), min(zs), max(zs)


def get_scene_bbox(objs=None):
    if objs is None:
        objs = [o for o in bpy.data.objects if o.type == "MESH"]
    minx = miny = minz = 1e9
    maxx = maxy = maxz = -1e9
    for o in objs:
        x0, x1, y0, y1, z0, z1 = get_mesh_world_bbox(o)
        minx, maxx = min(minx, x0), max(maxx, x1)
        miny, maxy = min(miny, y0), max(maxy, y1)
        minz, maxz = min(minz, z0), max(maxz, z1)
    return minx, maxx, miny, maxy, minz, maxz


def get_bsdf(mat):
    if not mat or not mat.node_tree:
        return None
    return next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)


def set_bsdf_input(bsdf, name, val):
    if bsdf and name in bsdf.inputs:
        bsdf.inputs[name].default_value = val


def make_clean_material(name, base_color=(0.5, 0.5, 0.5, 1.0), metallic=0.0, roughness=0.5,
                        coat=0.0, alpha=1.0, emission=None, emission_strength=0.0):
    existing = bpy.data.materials.get(name)
    if existing:
        return existing
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = get_bsdf(mat)
    rgba = base_color if len(base_color) == 4 else (*base_color, 1.0)
    set_bsdf_input(bsdf, "Base Color", rgba)
    set_bsdf_input(bsdf, "Metallic", float(metallic))
    set_bsdf_input(bsdf, "Roughness", float(roughness))
    set_bsdf_input(bsdf, "Coat Weight", float(coat))
    set_bsdf_input(bsdf, "Coat Roughness", 0.05)
    set_bsdf_input(bsdf, "Alpha", float(alpha))
    if emission is not None and emission_strength > 0:
        ec = emission if len(emission) == 4 else (*emission, 1.0)
        set_bsdf_input(bsdf, "Emission Color", ec)
        set_bsdf_input(bsdf, "Emission Strength", float(emission_strength))
    if alpha < 0.99 and hasattr(mat, "blend_method"):
        mat.blend_method = "BLEND"
    return mat


def join_mesh_objects(objs, target_name, parent=None, pivot_world=Vector((0, 0, 0))):
    """Join a list of mesh objects into one mesh whose vertices sit relative to pivot_world."""
    if not objs:
        empty_mesh = bpy.data.meshes.new(target_name)
        obj = bpy.data.objects.new(target_name, empty_mesh)
        bpy.context.scene.collection.objects.link(obj)
        obj.parent = parent
        return obj

    # Ensure each mesh has unique data before transforming vertices
    has_custom = any(getattr(o.data, "has_custom_normals", False) for o in objs)
    for o in objs:
        if o.data.users > 1:
            o.data = o.data.copy()
        inv_pivot = Matrix.Translation(-pivot_world)
        o.data.transform(inv_pivot @ o.matrix_world)
        o.matrix_world = Matrix.Translation(pivot_world)
        o.data.update()
        # Preserve artist normals across multi-mesh join when mixing custom & standard meshes
        if has_custom and not o.data.has_custom_normals:
            me = o.data
            cn = [tuple(l.normal) for l in me.corner_normals]
            if len(cn) == len(me.loops):
                me.normals_split_custom_set(cn)

    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    joined = bpy.context.view_layer.objects.active
    joined.name = target_name
    joined.data.name = target_name
    if parent is not None:
        # Place at local (0,0,0) under parent if parent is already at pivot_world
        joined.parent = parent
        joined.location = Vector((0, 0, 0))
    return joined


def select_hierarchy(root):
    bpy.ops.object.select_all(action="DESELECT")
    stack = [root]
    while stack:
        o = stack.pop()
        o.select_set(True)
        for ch in o.children:
            stack.append(ch)


def export_clean_glb(filename, root, use_draco=True):
    out_path = os.path.join(OUT_MODELS, filename)
    select_hierarchy(root)
    # Export uncompressed or lossless-grade Draco-compressed GLB
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_materials="EXPORT",
        export_image_format="AUTO",
        export_texcoords=True,
        export_normals=True,
        export_vertex_color="ACTIVE" if any(
            o.type == "MESH" and o.data.color_attributes for o in bpy.data.objects
        ) else "NONE",
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_animations=False,
        export_draco_mesh_compression_enable=bool(use_draco),
        export_draco_mesh_compression_level=6,
        export_draco_position_quantization=14,
        export_draco_normal_quantization=10,
        export_draco_texcoord_quantization=12,
        export_draco_color_quantization=10,
    )
    size_kb = os.path.getsize(out_path) / 1024.0
    print(f"  [EXPORT] {filename:28s} ({size_kb:7.1f} KB)")
    return out_path


def straighten_wheel_vertices_xy(objs, extra_rotate_objs=None):
    """Align a wheel assembly's thin axle axis in XY to the X-axis (removes baked steering angle)."""
    if not objs:
        return
    # Compute PCA strictly on symmetric tire/rim meshes
    pca_objs = [
        o for o in objs
        if any(
            k in (
                o.name + " " + " ".join(m.name for m in (o.data.materials or []) if m)
            ).lower()
            for k in ("tiretread", "tireside", "tire", "tyre", "rim")
        )
    ]
    if not pca_objs:
        pca_objs = objs
    pts = []
    for o in pca_objs:
        mw = o.matrix_world
        for v in o.data.vertices:
            p = mw @ v.co
            pts.append((p.x, p.y))
    if not pts:
        return
    px0, px1, py0, py1, _, _ = get_scene_bbox(pca_objs)
    cx_box = (px0 + px1) * 0.5
    cy_box = (py0 + py1) * 0.5
    mx = sum(p[0] for p in pts) / len(pts)
    my = sum(p[1] for p in pts) / len(pts)
    cxx = sum((p[0] - mx) ** 2 for p in pts)
    cyy = sum((p[1] - my) ** 2 for p in pts)
    cxy = sum((p[0] - mx) * (p[1] - my) for p in pts)
    # Eigenvector of SMALLEST eigenvalue of 2x2 covariance matrix is the thin axle axis
    trace = cxx + cyy
    det = cxx * cyy - cxy * cxy
    disc = math.sqrt(max(0.0, trace * trace * 0.25 - det))
    lam_min = trace * 0.5 - disc
    if abs(cxy) > 1e-8:
        vx, vy = lam_min - cyy, cxy
    elif cxx <= cyy:
        vx, vy = 1.0, 0.0
    else:
        vx, vy = 0.0, 1.0
    ang = math.atan2(vy, vx)
    # Wrap to [-pi/2, pi/2] so we never flip wheel inside-out
    while ang > math.pi * 0.5:
        ang -= math.pi
    while ang < -math.pi * 0.5:
        ang += math.pi
    if abs(ang) < math.radians(1.0):
        return
    pivot = Vector((cx_box, cy_box, 0.0))
    rot_m = Matrix.Translation(pivot) @ Euler((0.0, 0.0, -ang), "XYZ").to_matrix().to_4x4() @ Matrix.Translation(-pivot)
    rotate_targets = list(objs) + [o for o in (extra_rotate_objs or []) if o not in objs]
    for o in rotate_targets:
        if o.data.users > 1:
            o.data = o.data.copy()
        o.data.transform(rot_m @ o.matrix_world)
        o.matrix_world = Matrix.Identity(4)
        o.data.update()
    bpy.context.view_layer.update()
    print(f"  [FIX] Un-steered wheel assembly by {math.degrees(-ang):.1f} deg")


def strip_ferrari_wheel_inner_cap(wheel_objs):
    """Remove flat X-facing cover disc faces inside r < 0.245 on Ferrari wheel barrel meshes."""
    for o in wheel_objs:
        if not o.name.lower().startswith("wheel"):
            continue
        bx0, bx1, by0, by1, bz0, bz1 = get_mesh_world_bbox(o)
        cy = (by0 + by1) * 0.5
        cz = (bz0 + bz1) * 0.5
        bm = bmesh.new()
        bm.from_mesh(o.data)
        to_del = []
        mw = o.matrix_world
        for face in bm.faces:
            c = mw @ face.calc_center_median()
            n = (mw.to_3x3() @ face.normal).normalized()
            r = math.hypot(c.y - cy, c.z - cz)
            if r < 0.245 and abs(n.x) > 0.6:
                to_del.append(face)
        if to_del:
            bmesh.ops.delete(bm, geom=to_del, context="FACES")
            bm.to_mesh(o.data)
            o.data.update()
            print(f"  [FIX] Stripped {len(to_del)} inner cap faces from {o.name}")
        bm.free()


def standardize_hero_car(car_key, raw_path, out_filename, target_length, rot_z_deg,
                         paint_mat_patterns, glass_mat_patterns, head_mat_patterns,
                         tail_mat_patterns, drop_obj_patterns=None, wheel_classifier=None,
                         unsteer_front=False, strip_ferrari_caps=False):
    """
    Import a real open-source supercar GLB, orient to +Y forward, scale to metric target_length,
    seat bottom of tires at Z=0.0, rig exact centered wheel pivots under Hub_FL/FR/RL/RR,
    and export standardized GLB.
    """
    print(f"\n=== Processing Hero Car: {car_key} ===")
    clear_scene()
    bpy.ops.import_scene.gltf(filepath=raw_path)
    bake_world_transforms_and_unparent()

    # Drop unwanted helper objects (like shadow planes or duplicate rim sets)
    if drop_obj_patterns:
        for o in list(bpy.data.objects):
            low = o.name.lower()
            if any(pat in low for pat in drop_obj_patterns):
                bpy.data.objects.remove(o, do_unlink=True)

    # Rotate so car faces +Y in Blender
    apply_transform_to_all_meshes(rot_euler=(0.0, 0.0, math.radians(rot_z_deg)), scale=1.0)

    # Measure current dimensions & scale to exact metric length along Y
    x0, x1, y0, y1, z0, z1 = get_scene_bbox()
    cur_len = max(y1 - y0, 1e-4)
    scale = target_length / cur_len
    cx = (x0 + x1) * 0.5
    cy = (y0 + y1) * 0.5
    apply_transform_to_all_meshes(scale=scale, offset=(-cx * scale, -cy * scale, 0.0))

    # Classify wheel vs caliper vs chassis meshes
    buckets = {"FL": [], "FR": [], "RL": [], "RR": [], "CAL": [], "CHASSIS": []}
    for o in list(bpy.data.objects):
        if o.type != "MESH":
            continue
        bx0, bx1, by0, by1, bz0, bz1 = get_mesh_world_bbox(o)
        ocx = (bx0 + bx1) * 0.5
        ocy = (by0 + by1) * 0.5
        role = wheel_classifier(o, ocx, ocy)
        buckets[role].append(o)

    if unsteer_front:
        cal_fl, cal_fr = [], []
        for cal in buckets["CAL"]:
            bx0, bx1, by0, by1, _, _ = get_mesh_world_bbox(cal)
            ccx, ccy = (bx0 + bx1) * 0.5, (by0 + by1) * 0.5
            if ccy > 0:
                if ccx < 0:
                    cal_fl.append(cal)
                else:
                    cal_fr.append(cal)
        straighten_wheel_vertices_xy(buckets["FL"], cal_fl)
        straighten_wheel_vertices_xy(buckets["FR"], cal_fr)

        def _tire_cy(w_objs):
            t_objs = [
                o for o in w_objs
                if any(
                    k in (o.name + " " + " ".join(m.name for m in (o.data.materials or []) if m)).lower()
                    for k in ("tiretread", "tireside", "tire", "tyre")
                )
            ] or w_objs
            _, _, ty0, ty1, _, _ = get_scene_bbox(t_objs)
            return (ty0 + ty1) * 0.5

        if buckets["FL"] and buckets["FR"]:
            cy_fl = _tire_cy(buckets["FL"])
            cy_fr = _tire_cy(buckets["FR"])
            if abs(cy_fl - cy_fr) > 0.01:
                dy = 0.5 * (cy_fr - cy_fl)
                for o in buckets["FL"] + cal_fl:
                    if o.data.users > 1:
                        o.data = o.data.copy()
                    o.data.transform(Matrix.Translation((0.0, dy, 0.0)) @ o.matrix_world)
                    o.matrix_world = Matrix.Identity(4)
                    o.data.update()
                for o in buckets["FR"] + cal_fr:
                    if o.data.users > 1:
                        o.data = o.data.copy()
                    o.data.transform(Matrix.Translation((0.0, -dy, 0.0)) @ o.matrix_world)
                    o.matrix_world = Matrix.Identity(4)
                    o.data.update()
                bpy.context.view_layer.update()
                print(f"  [FIX] Symmetrized front axle Y across FL/FR by +-{abs(dy):.4f}m")

    if strip_ferrari_caps:
        strip_ferrari_wheel_inner_cap(buckets["FL"] + buckets["FR"] + buckets["RL"] + buckets["RR"])
        alloy_mat = make_clean_material("AlloyRim", (0.82, 0.85, 0.90, 1.0), metallic=0.92, roughness=0.18)
        barrel_mat = make_clean_material("WheelBarrelDark", (0.09, 0.10, 0.12, 1.0), metallic=0.45, roughness=0.48)
        rotor_mat = make_clean_material("BrakeRotorSteel", (0.28, 0.30, 0.34, 1.0), metallic=0.82, roughness=0.34)
        for k in ("FL", "FR", "RL", "RR"):
            for wo in buckets[k]:
                low_w = wo.name.lower()
                if low_w in ("rim_fl", "rim_fr", "rim_rl", "rim_rr"):
                    wo.data.materials.clear()
                    wo.data.materials.append(alloy_mat)
                elif low_w.startswith("wheel"):
                    wo.data.materials.clear()
                    wo.data.materials.append(barrel_mat)
        for cal in buckets["CAL"]:
            cal.data.materials.clear()
            cal.data.materials.append(rotor_mat)

    # Seat bottom of the 4 tire/wheel assemblies strictly at Z = 0.0
    wheel_objs = buckets["FL"] + buckets["FR"] + buckets["RL"] + buckets["RR"]
    if not wheel_objs:
        raise RuntimeError(f"{car_key}: failed to classify wheel objects!")
    _, _, _, _, wz0, _ = get_scene_bbox(wheel_objs)
    apply_transform_to_all_meshes(offset=(0.0, 0.0, -wz0))

    # Re-center Y midpoint of wheelbase strictly from tire mesh(es) when present
    hub_info = {}
    corner_centers = {}
    radii = []
    for k in ("FL", "FR", "RL", "RR"):
        tire_objs = [
            o for o in buckets[k]
            if any(
                tok in (o.name + " " + " ".join(m.name for m in (o.data.materials or []) if m)).lower()
                for tok in ("tiretread", "tireside", "tire", "tyre")
            )
        ] or buckets[k]
        wx0, wx1, wy0, wy1, wz0, wz1 = get_scene_bbox(tire_objs)
        center = Vector(((wx0 + wx1) * 0.5, (wy0 + wy1) * 0.5, (wz0 + wz1) * 0.5))
        r = (wz1 - wz0) * 0.5
        corner_centers[k] = center
        radii.append(r)

    avg_r = sum(radii) / len(radii)
    wheelbase = ((corner_centers["FL"].y + corner_centers["FR"].y) * 0.5) - (
        (corner_centers["RL"].y + corner_centers["RR"].y) * 0.5
    )
    track_half = (
        abs(corner_centers["FL"].x)
        + abs(corner_centers["FR"].x)
        + abs(corner_centers["RL"].x)
        + abs(corner_centers["RR"].x)
    ) * 0.25

    # Standardize material names while preserving artist geometry & UVs
    # Clean unused materials first
    for mat in list(bpy.data.materials):
        low = mat.name.lower()
        bsdf = get_bsdf(mat)
        if any(p in low for p in paint_mat_patterns):
            mat.name = "CarPaint"
            # Disconnect noisy normal/roughness maps on CarPaint so runtime metallic clearcoat is smooth
            if mat.node_tree and bsdf:
                for inp_name in ("Normal", "Roughness", "Metallic"):
                    if inp_name in bsdf.inputs:
                        for lk in list(bsdf.inputs[inp_name].links):
                            mat.node_tree.links.remove(lk)
            set_bsdf_input(bsdf, "Metallic", 0.78)
            set_bsdf_input(bsdf, "Roughness", 0.16)
            set_bsdf_input(bsdf, "Coat Weight", 1.0)
            set_bsdf_input(bsdf, "Coat Roughness", 0.04)
        elif "paint 2" in low:
            # Clean satin dark carbon trim on CarConcept hood/roof without grainy normal maps
            if mat.node_tree and bsdf:
                for inp_name in ("Normal", "Roughness", "Metallic"):
                    if inp_name in bsdf.inputs:
                        for lk in list(bsdf.inputs[inp_name].links):
                            mat.node_tree.links.remove(lk)
            set_bsdf_input(bsdf, "Base Color", (0.07, 0.08, 0.10, 1.0))
            set_bsdf_input(bsdf, "Metallic", 0.42)
            set_bsdf_input(bsdf, "Roughness", 0.26)
            set_bsdf_input(bsdf, "Coat Weight", 0.55)
            set_bsdf_input(bsdf, "Coat Roughness", 0.08)
        elif any(p in low for p in glass_mat_patterns):
            if "GlassTint" not in bpy.data.materials:
                mat.name = "GlassTint"
            set_bsdf_input(bsdf, "Base Color", (0.04, 0.06, 0.09, 1.0))
            set_bsdf_input(bsdf, "Metallic", 0.15)
            set_bsdf_input(bsdf, "Roughness", 0.05)
            set_bsdf_input(bsdf, "Alpha", 0.72)
            if hasattr(mat, "blend_method"):
                mat.blend_method = "BLEND"
        elif any(p in low for p in head_mat_patterns):
            if "HeadlightLED" not in bpy.data.materials:
                mat.name = "HeadlightLED"
            set_bsdf_input(bsdf, "Emission Color", (0.94, 0.97, 1.0, 1.0))
            set_bsdf_input(bsdf, "Emission Strength", 2.4)
        elif any(p in low for p in tail_mat_patterns):
            if "TaillightLED" not in bpy.data.materials:
                mat.name = "TaillightLED"
            set_bsdf_input(bsdf, "Base Color", (0.75, 0.04, 0.05, 1.0))
            set_bsdf_input(bsdf, "Emission Color", (1.0, 0.08, 0.08, 1.0))
            set_bsdf_input(bsdf, "Emission Strength", 2.2)

    # Build standardized hierarchy: CarRoot -> Chassis, Hub_FL..RR -> Wheel_FL..RR
    car_root = bpy.data.objects.new("CarRoot", None)
    bpy.context.scene.collection.objects.link(car_root)

    # Also keep stationary calipers near hubs if present
    cal_by_corner = {"FL": [], "FR": [], "RL": [], "RR": []}
    for cal in buckets["CAL"]:
        bx0, bx1, by0, by1, _, _ = get_mesh_world_bbox(cal)
        cc = Vector(((bx0 + bx1) * 0.5, (by0 + by1) * 0.5, 0))
        best_k = min(("FL", "FR", "RL", "RR"), key=lambda k: (cc.x - corner_centers[k].x) ** 2 + (cc.y - corner_centers[k].y) ** 2)
        cal_by_corner[best_k].append(cal)

    chassis_obj = join_mesh_objects(buckets["CHASSIS"], "Chassis", parent=car_root, pivot_world=Vector((0, 0, 0)))

    for k in ("FL", "FR", "RL", "RR"):
        c = corner_centers[k]
        hub = bpy.data.objects.new(f"Hub_{k}", None)
        bpy.context.scene.collection.objects.link(hub)
        hub.parent = car_root
        hub.location = c

        if cal_by_corner[k]:
            cal_obj = join_mesh_objects(cal_by_corner[k], f"Caliper_{k}", parent=hub, pivot_world=c)
            cal_obj.location = Vector((0, 0, 0))

        wheel_obj = join_mesh_objects(buckets[k], f"Wheel_{k}", parent=hub, pivot_world=c)
        wheel_obj.location = Vector((0, 0, 0))

        # Record glTF Y-up coordinates: glTF (x, y, z) = Blender (x, z, -y)
        hub_info[k.lower()] = {
            "x": round(c.x, 4),
            "y": round(c.z, 4),
            "z": round(-c.y, 4),
        }

    bpy.context.view_layer.update()
    fx0, fx1, fy0, fy1, fz0, fz1 = get_scene_bbox()
    export_clean_glb(out_filename, car_root)

    return {
        "width": round(fx1 - fx0, 3),
        "length": round(fy1 - fy0, 3),
        "height": round(fz1 - fz0, 3),
        "wheelRadius": round(avg_r, 4),
        "wheelbase": round(abs(wheelbase), 4),
        "trackHalf": round(track_half, 4),
        "hubs": hub_info,
    }


def build_all_hero_cars():
    specs = {}

    # 1. Ferrari 458 Italia (already faces +Y in Blender)
    # Keep real 5-spoke rim_fl/fr/rl/rr; never match 'trim' substring!
    def classify_ferrari(o, cx, cy):
        low = o.name.lower()
        is_wheel_part = (
            low in ("rim_fl", "rim_fr", "rim_rl", "rim_rr")
            or (low.startswith(("tire", "wheel", "nuts", "centre")) and "steering" not in low)
        )
        if is_wheel_part:
            if cx < 0 and cy > 0:
                return "FL"
            if cx >= 0 and cy > 0:
                return "FR"
            if cx < 0 and cy <= 0:
                return "RL"
            return "RR"
        if low.startswith("brake") and low != "brakes":
            return "CAL"
        return "CHASSIS"

    specs["hero_ferrari"] = standardize_hero_car(
        "hero_ferrari",
        os.path.join(CARS_RAW, "ferrari.glb"),
        "hero_ferrari.glb",
        target_length=4.53,
        rot_z_deg=0.0,
        paint_mat_patterns=["body_color"],
        glass_mat_patterns=["glass_gray"],
        head_mat_patterns=["projector_glass"],
        tail_mat_patterns=["taillight_glass"],
        drop_obj_patterns=None,
        wheel_classifier=classify_ferrari,
        strip_ferrari_caps=True,
    )

    # 2. Khronos CarConcept (faces -Y in Blender -> rotate 180 deg around Z)
    def classify_concept(o, cx, cy):
        low = o.name.lower()
        if "brakepad" in low:
            return "CAL"
        is_wheel_part = (
            low.startswith("mesh_89")
            or low.startswith("mesh_91")
            or low.startswith("mesh_93")
            or low.startswith("mesh_95")
            or ("wheelfront" in low)
            or ("wheelrear" in low)
        )
        if is_wheel_part:
            if cx < 0 and cy > 0:
                return "FL"
            if cx >= 0 and cy > 0:
                return "FR"
            if cx < 0 and cy <= 0:
                return "RL"
            return "RR"
        return "CHASSIS"

    specs["hero_concept"] = standardize_hero_car(
        "hero_concept",
        os.path.join(CARS_RAW, "CarConcept.glb"),
        "hero_concept.glb",
        target_length=4.62,
        rot_z_deg=180.0,
        paint_mat_patterns=["paint 1 carmine"],
        glass_mat_patterns=["glass"],
        head_mat_patterns=["headlight"],
        tail_mat_patterns=["brakelight"],
        drop_obj_patterns=None,
        wheel_classifier=classify_concept,
        unsteer_front=True,
    )

    # 3. Lamborghini Aventador (faces -X in Blender -> rotate -90 deg around Z)
    def classify_aventador(o, cx, cy):
        low = o.name.lower()
        if "caliper" in low:
            return "CAL"
        if any(tok in low for tok in ("tyre", "rim_t0a", "wheelhub", "discrotor")):
            if cx < 0 and cy > 0:
                return "FL"
            if cx >= 0 and cy > 0:
                return "FR"
            if cx < 0 and cy <= 0:
                return "RL"
            return "RR"
        return "CHASSIS"

    specs["hero_gt"] = standardize_hero_car(
        "hero_gt",
        os.path.join(CARS_RAW, "hero_gt_raw.glb"),
        "hero_gt.glb",
        target_length=4.78,
        rot_z_deg=-90.0,
        paint_mat_patterns=["mt_body"],
        glass_mat_patterns=["mt_windscreens", "mt_glass_translucent"],
        head_mat_patterns=["mt_light_emissive"],
        tail_mat_patterns=["mt_reflector_bl"],
        drop_obj_patterns=["shadow_plane", "rim_t0b"],
        wheel_classifier=classify_aventador,
    )

    return specs


def add_ground_ao_vertex_color(mesh_objs, ao_height=3.2, min_ao=0.72):
    """Bake subtle vertical ground-contact ambient occlusion into COLOR_0."""
    for obj in mesh_objs:
        mesh = obj.data
        bm = bmesh.new()
        bm.from_mesh(mesh)
        col_layer = bm.loops.layers.color.verify()
        for face in bm.faces:
            for loop in face.loops:
                z = max(0.0, loop.vert.co.z)
                t = min(1.0, z / ao_height)
                ao = min_ao + (1.0 - min_ao) * (t * t * (3.0 - 2.0 * t))
                loop[col_layer] = (ao, ao, ao, 1.0)
        bm.to_mesh(mesh)
        bm.free()
        mesh.update()


def process_kenney_static_asset(raw_rel, out_filename, target_height=None, uniform_scale=None,
                                rot_z_deg=0.0, bake_ao=True, roughness_override=0.74):
    raw_path = os.path.join(KENNEY_RAW, raw_rel)
    if not os.path.exists(raw_path):
        print(f"  [SKIP] Missing {raw_rel}")
        return None
    clear_scene()
    bpy.ops.import_scene.gltf(filepath=raw_path)
    bake_world_transforms_and_unparent()

    if rot_z_deg != 0.0:
        apply_transform_to_all_meshes(rot_euler=(0.0, 0.0, math.radians(rot_z_deg)))

    x0, x1, y0, y1, z0, z1 = get_scene_bbox()
    h = max(z1 - z0, 1e-4)
    scale = (target_height / h) if target_height is not None else (uniform_scale or 1.0)
    cx = (x0 + x1) * 0.5
    cy = (y0 + y1) * 0.5
    apply_transform_to_all_meshes(scale=scale, offset=(-cx * scale, -cy * scale, -z0 * scale))

    # Material tuning: clean cohesive PBR without loud emissive or plastic glare
    for mat in bpy.data.materials:
        bsdf = get_bsdf(mat)
        if bsdf:
            set_bsdf_input(bsdf, "Roughness", roughness_override)
            set_bsdf_input(bsdf, "Metallic", 0.08)
            set_bsdf_input(bsdf, "Emission Strength", 0.0)

    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    if bake_ao:
        add_ground_ao_vertex_color(meshes, ao_height=3.4, min_ao=0.74)

    root = bpy.data.objects.new("AssetRoot", None)
    bpy.context.scene.collection.objects.link(root)
    joined = join_mesh_objects(meshes, os.path.splitext(out_filename)[0], parent=root)

    fx0, fx1, fy0, fy1, fz0, fz1 = get_scene_bbox([joined])
    export_clean_glb(out_filename, root)
    return {
        "width": round(fx1 - fx0, 3),
        "depth": round(fy1 - fy0, 3),
        "height": round(fz1 - fz0, 3),
    }


TRAFFIC_RAW = os.path.join(RAW_DIR, "traffic_cars")


def _count_scene_tris(objs):
    total = 0
    for o in objs:
        if o.type != "MESH" or not o.data:
            continue
        for p in o.data.polygons:
            total += max(1, len(p.vertices) - 2)
    return total


def _resize_large_images(max_dim=512):
    for img in list(bpy.data.images):
        try:
            w, h = img.size[0], img.size[1]
            if w > max_dim or h > max_dim:
                scale = max_dim / max(w, h)
                nw = max(64, int(round(w * scale)))
                nh = max(64, int(round(h * scale)))
                img.scale(nw, nh)
        except Exception:
            pass


def process_highpoly_traffic_car(raw_filename, out_key, target_length, force_rot_z_deg=None):
    raw_path = os.path.join(TRAFFIC_RAW, raw_filename)
    if not os.path.exists(raw_path):
        print(f"  [SKIP] Missing traffic raw GLB: {raw_filename}")
        return None

    print(f"\n=== Normalizing High-Poly Traffic Car: {out_key} <- {raw_filename} ===")
    clear_scene()
    bpy.ops.import_scene.gltf(filepath=raw_path)
    bake_world_transforms_and_unparent()

    meshes = [o for o in bpy.data.objects if o.type == "MESH" and len(o.data.vertices) > 0]
    if not meshes:
        return None

    # 1. Remove only genuine external studio backdrop spheres/floors (never delete real car body, interior, aero or P918 parts)
    x0, x1, y0, y1, z0, z1 = get_scene_bbox(meshes)
    scene_h = max(z1 - z0, 1e-4)
    spans = sorted([max(b[1] - b[0], b[3] - b[2], b[5] - b[4]) for b in (get_mesh_world_bbox(o) for o in meshes)])
    med_span = spans[len(spans) // 2]
    floor_tokens = ("shadow", "stage", "backdrop", "pedestal", "plinth", "turntable", "icosphere", "skydome", "env_sphere", "lightprobe")
    body_tokens = (
        "body", "bumper", "glass", "light", "hood", "fender", "roof", "wheel",
        "tire", "tyre", "carpaint", "ext", "p918", "chassis", "interior", "frame",
        "seat", "dash", "door", "trunk", "engine", "kit", "mirror", "spoiler",
        "diffuser", "wing", "grill", "caliper", "object_",
    )
    for o in list(meshes):
        low = o.name.lower()
        bx0, bx1, by0, by1, bz0, bz1 = get_mesh_world_bbox(o)
        bh = bz1 - bz0
        bspan = max(bx1 - bx0, by1 - by0, bz1 - bz0)
        is_protected = any(bt in low for bt in body_tokens)
        is_probe_token = any(tok in low for tok in floor_tokens) and not is_protected
        is_enclosing_probe = (len(o.data.polygons) <= 200) and (bspan > max(med_span * 12.0, 0.5)) and not is_protected
        is_giant_floor = (bh < scene_h * 0.04) and (bz1 < z0 + scene_h * 0.06) and (len(o.data.polygons) <= 64) and not is_protected and (bspan > max(med_span * 6.0, 0.5))
        if is_probe_token or is_enclosing_probe or is_giant_floor:
            bpy.data.objects.remove(o, do_unlink=True)

    meshes = [o for o in bpy.data.objects if o.type == "MESH" and len(o.data.vertices) > 0]
    if not meshes:
        return None

    # 2. Align longest dimension to Y (front-back length), upright Z, then resolve +Y vs -Y front
    x0, x1, y0, y1, z0, z1 = get_scene_bbox(meshes)
    if (z1 - z0) > max(x1 - x0, y1 - y0):
        # Some exports store car length along Z and up/down along -Y/+Y
        apply_transform_to_all_meshes(rot_euler=(-math.pi * 0.5, 0.0, 0.0))
        x0, x1, y0, y1, z0, z1 = get_scene_bbox(meshes)
        # Ensure wheels sit at bottom (-Z) rather than roof (-Z) by checking wheel mesh Z centers
        w_zs = []
        for o in meshes:
            low = o.name.lower()
            if any(k in low for k in ("wheel", "tire", "tyre", "rim")):
                _, _, _, _, wz0, wz1 = get_mesh_world_bbox(o)
                w_zs.append((wz0 + wz1) * 0.5)
        if w_zs and (sum(w_zs) / len(w_zs)) > (z0 + z1) * 0.5:
            apply_transform_to_all_meshes(rot_euler=(0.0, math.pi, 0.0))
            x0, x1, y0, y1, z0, z1 = get_scene_bbox(meshes)

    rot_deg = 0.0
    if force_rot_z_deg is not None:
        rot_deg = force_rot_z_deg
    else:
        if (x1 - x0) > (y1 - y0):
            rot_deg = 90.0
            apply_transform_to_all_meshes(rot_euler=(0.0, 0.0, math.radians(90.0)))
            x0, x1, y0, y1, z0, z1 = get_scene_bbox(meshes)

        # Heuristic: compare headlight/windshield vs taillight centroid OR hood-vs-cabin height
        head_ys, tail_ys = [], []
        for o in meshes:
            low = o.name.lower()
            mat_names = " ".join((m.name.lower() if m else "") for m in o.data.materials)
            _, _, oy0, oy1, _, _ = get_mesh_world_bbox(o)
            ocy = (oy0 + oy1) * 0.5
            if any(k in low or k in mat_names for k in ("headlight", "headlamp", "front_light", "windshield", "windscreen", "grill")):
                head_ys.append(ocy)
            if any(k in low or k in mat_names for k in ("taillight", "tail_light", "rear_light", "brakelight", "exhaust", "spoiler")):
                tail_ys.append(ocy)

        flip_180 = False
        if head_ys and tail_ys:
            if (sum(head_ys) / len(head_ys)) < (sum(tail_ys) / len(tail_ys)):
                flip_180 = True
        else:
            # Check top height at +Y end vs -Y end (front hood is lower than rear trunk/hatch)
            cur_len = max(y1 - y0, 1e-4)
            z_pos_end = []
            z_neg_end = []
            y_hi_cut = y1 - 0.24 * cur_len
            y_lo_cut = y0 + 0.24 * cur_len
            for o in meshes:
                mw = o.matrix_world
                step = max(1, len(o.data.vertices) // 600)
                for vi in range(0, len(o.data.vertices), step):
                    p = mw @ o.data.vertices[vi].co
                    if p.y >= y_hi_cut:
                        z_pos_end.append(p.z)
                    elif p.y <= y_lo_cut:
                        z_neg_end.append(p.z)
            if z_pos_end and z_neg_end:
                z_pos_end.sort()
                z_neg_end.sort()
                top_pos = z_pos_end[int(len(z_pos_end) * 0.92)]
                top_neg = z_neg_end[int(len(z_neg_end) * 0.92)]
                if top_pos > top_neg + (z1 - z0) * 0.04:
                    flip_180 = True

        if flip_180:
            apply_transform_to_all_meshes(rot_euler=(0.0, 0.0, math.pi))
        rot_deg = None

    if rot_deg is not None and abs(rot_deg) > 1e-3:
        apply_transform_to_all_meshes(rot_euler=(0.0, 0.0, math.radians(rot_deg)))

    # 3. Scale strictly to realistic target_length along Y, center XY=0, seat tires at Z=0
    x0, x1, y0, y1, z0, z1 = get_scene_bbox(meshes)
    cur_len = max(y1 - y0, 1e-4)
    scale = target_length / cur_len
    cx = (x0 + x1) * 0.5
    cy = (y0 + y1) * 0.5
    apply_transform_to_all_meshes(scale=scale, offset=(-cx * scale, -cy * scale, -z0 * scale))

    # 4. Preserve original intact geometry & custom normals (NO destructive decimation!) and cap textures cleanly at 1024px
    raw_tris = _count_scene_tris(meshes)
    final_tris = raw_tris
    _resize_large_images(1024)

    # 5. Identify Wheel vs Body meshes with strict circular-tire anchor discovery & cylinder containment
    fx0, fx1, fy0, fy1, fz0, fz1 = get_scene_bbox(meshes)
    car_w = fx1 - fx0
    car_h = fz1 - fz0

    exclude_wheel_tokens = (
        "trim", "steer", "caliper", "calliper", "kaqian", "pad", "knuckle",
        "susp", "shock", "strut", "spring", "wishbone", "arm",
        "trunk", "spare", "window", "door", "fender", "arch", "wheelhouse",
        "mirror", "light", "lamp", "exhaust", "bumper", "body", "interior",
        "seat", "dash", "roof", "hood", "glass", "plate", "skirt",
        "sill", "mudflap", "spoiler", "wing", "grill", "chassis",
        "frame", "floor", "under",
    )
    wheel_name_re = re.compile(r"(?:^|[^a-z])(wheel|tire|tyre|rim|alloy)(?:$|[^a-z0-9])")

    def split_camel_lower(name_str):
        s = re.sub(r"([a-z])([A-Z])", r"\1 \2", name_str or "")
        return s.lower()

    def is_excluded_wheel_name(obj_obj):
        s = split_camel_lower(obj_obj.name)
        mat_s = " ".join(split_camel_lower(m.name) for m in (obj_obj.data.materials or []) if m)
        comb = f"{s} {mat_s}"
        if any(tok in comb for tok in ("calliper", "caliper", "kaqian", "pad")):
            return True
        if "brake" in comb and not any(d in comb for d in ("disc", "disk", "rotor")):
            return True
        return any(tok in comb for tok in exclude_wheel_tokens)

    # Split multi-corner merged wheel/tire meshes into at most 4 quadrant objects (fast, intact tread + spokes!)
    expanded_meshes = []
    for o in list(meshes):
        bx0, bx1, by0, by1, bz0, bz1 = get_mesh_world_bbox(o)
        spans_lr = bx0 < -car_w * 0.22 and bx1 > car_w * 0.22
        spans_fb = by0 < -target_length * 0.18 and by1 > target_length * 0.18
        cname = split_camel_lower(o.name)
        mat_names = " ".join(split_camel_lower(m.name) for m in (o.data.materials or []) if m)
        comb_wheel = f"{cname} {mat_names}"
        is_named_wheel = (bool(wheel_name_re.search(comb_wheel)) or any(t in comb_wheel for t in ("wheel", "tire", "tyre", "rim"))) and not is_excluded_wheel_name(o)
        if (spans_lr or spans_fb) and is_named_wheel and bz0 <= 0.22 and bz1 <= car_h * 0.72:
            mw = o.matrix_world
            quad_faces = {"FL": [], "FR": [], "RL": [], "RR": []}
            verts = o.data.vertices
            for p in o.data.polygons:
                if not p.vertices:
                    continue
                c_pt = Vector((0.0, 0.0, 0.0))
                for vi in p.vertices:
                    c_pt += verts[vi].co
                c_pt = mw @ (c_pt / len(p.vertices))
                qk = ("F" if c_pt.y >= 0.0 else "R") + ("L" if c_pt.x < 0.0 else "R")
                quad_faces[qk].append(p.index)
            non_empty = [qk for qk, idxs in quad_faces.items() if idxs]
            if len(non_empty) > 1:
                parts = []
                for qk in non_empty:
                    keep_set = set(quad_faces[qk])
                    o_q = o.copy()
                    o_q.data = o.data.copy()
                    o_q.name = f"{o.name}_{qk}"
                    bpy.context.scene.collection.objects.link(o_q)
                    bm_q = bmesh.new()
                    bm_q.from_mesh(o_q.data)
                    bm_q.faces.ensure_lookup_table()
                    del_f = [f for f in bm_q.faces if f.index not in keep_set]
                    if del_f:
                        bmesh.ops.delete(bm_q, geom=del_f, context="FACES")
                    bm_q.to_mesh(o_q.data)
                    bm_q.free()
                    o_q.data.update()
                    parts.append(o_q)
                bpy.data.objects.remove(o, do_unlink=True)
                expanded_meshes.extend(parts)
                print(f"  [SPLIT] {out_key}: split multi-wheel {cname} into {len(parts)} quadrants")
            else:
                expanded_meshes.append(o)
        else:
            expanded_meshes.append(o)
    meshes = [o for o in expanded_meshes if o.name in bpy.data.objects and len(o.data.vertices) > 0]
    bpy.context.view_layer.update()

    # Pass 1: Anchor discovery (circular, ground-touching outer tire shell in each quadrant)
    quad_corners = ("FL", "FR", "RL", "RR")
    anchors = {}
    anchor_objs = set()
    for qk in quad_corners:
        best_score = -1.0
        best_entry = None
        for o in meshes:
            if is_excluded_wheel_name(o):
                continue
            bx0, bx1, by0, by1, bz0, bz1 = get_mesh_world_bbox(o)
            dx, dy, dz = bx1 - bx0, by1 - by0, bz1 - bz0
            ocx, ocy, ocz = (bx0 + bx1) * 0.5, (by0 + by1) * 0.5, (bz0 + bz1) * 0.5
            in_quad = (
                (qk == "FL" and ocx < 0 and ocy >= 0) or
                (qk == "FR" and ocx >= 0 and ocy >= 0) or
                (qk == "RL" and ocx < 0 and ocy < 0) or
                (qk == "RR" and ocx >= 0 and ocy < 0)
            )
            if not in_quad:
                continue
            if not (
                bz0 <= 0.16
                and bz1 <= car_h * 0.65
                and 0.005 <= dx <= 0.48
                and 0.50 <= dy <= 0.96
                and 0.50 <= dz <= 0.96
                and abs(dy - dz) <= 0.10
                and abs(ocx) >= car_w * 0.26
                and abs(ocy) >= target_length * 0.18
            ):
                continue
            # Prefer wider tire barrel or largest outer diameter + named wheel bonus
            cname = split_camel_lower(o.name)
            name_bonus = 0.05 if wheel_name_re.search(cname) else 0.0
            score = dz + min(dx, 0.35) * 0.25 + name_bonus
            if score > best_score:
                best_score = score
                best_entry = (o, ocx, ocy, ocz, 0.5 * max(dy, dz), dx)
        if best_entry:
            anchors[qk] = best_entry
            anchor_objs.add(best_entry[0])

    # Pass 2: Strict cylinder containment attachment into corner wheel buckets
    wheel_buckets = {qk: [] for qk in quad_corners}
    for qk, entry in anchors.items():
        wheel_buckets[qk].append(entry[0])
    body_meshes = []

    for o in meshes:
        if o in anchor_objs:
            continue
        if is_excluded_wheel_name(o):
            body_meshes.append(o)
            continue
        bx0, bx1, by0, by1, bz0, bz1 = get_mesh_world_bbox(o)
        ocx = (bx0 + bx1) * 0.5
        ocy = (by0 + by1) * 0.5
        matched_qk = None
        for qk, (_, ax, ay, az, ar, adx) in anchors.items():
            lat_pad = max(adx * 0.72, 0.36)
            if (
                bx0 >= ax - lat_pad
                and bx1 <= ax + lat_pad
                and abs(ocx) >= car_w * 0.24
                and by0 >= ay - ar * 1.12
                and by1 <= ay + ar * 1.12
                and bz0 >= max(-0.02, az - ar * 1.12)
                and bz1 <= az + ar * 1.12
            ):
                matched_qk = qk
                break
        if matched_qk:
            wheel_buckets[matched_qk].append(o)
        else:
            body_meshes.append(o)

    # Tag primary paint/glass/light materials cleanly without breaking textured badges/interiors
    best_paint_mat = None
    best_paint_faces = -1
    for o in body_meshes:
        for p in o.data.polygons:
            if not o.data.materials or p.material_index >= len(o.data.materials):
                continue
            mat = o.data.materials[p.material_index]
            if not mat:
                continue
            mlow = mat.name.lower()
            bsdf = get_bsdf(mat)
            if any(k in mlow for k in ("glass", "window", "windscreen", "windshield")):
                mat.name = "TrafficGlass"
                set_bsdf_input(bsdf, "Roughness", 0.06)
                set_bsdf_input(bsdf, "Alpha", 0.72)
                if hasattr(mat, "blend_method"):
                    mat.blend_method = "BLEND"
                continue
            if any(k in mlow for k in ("headlight", "headlamp", "front_light", "drl")):
                mat.name = "HeadlightLED"
                continue
            if any(k in mlow for k in ("taillight", "tail_light", "brakelight", "rear_light", "meshestail", "redlight")):
                mat.name = "TaillightLED"
                continue
            if any(k in mlow for k in ("paint", "body", "carpaint", "exterior", "coat", "chassis")):
                if mat.node_tree and bsdf:
                    # Remove noisy orange-peel normal/bump/roughness links on clearcoat paint so surfaces stay glass-smooth
                    for inp_name in ("Normal", "Roughness", "Metallic"):
                        if inp_name in bsdf.inputs:
                            for lk in list(bsdf.inputs[inp_name].links):
                                mat.node_tree.links.remove(lk)
                    set_bsdf_input(bsdf, "Metallic", 0.76)
                    set_bsdf_input(bsdf, "Roughness", 0.16)
                    set_bsdf_input(bsdf, "Coat Weight", 1.0)
                    set_bsdf_input(bsdf, "Coat Roughness", 0.04)
                    if not bsdf.inputs["Base Color"].is_linked:
                        best_paint_mat = mat
                        best_paint_faces = 999999
            elif best_paint_faces < 999999 and mat.node_tree and bsdf and not bsdf.inputs["Base Color"].is_linked:
                if not any(k in mlow for k in ("tire", "rubber", "chrome", "black", "plastic", "trim", "interior", "seat", "dash", "plate")):
                    # Prefer prominent non-grayscale surface material if untagged
                    col = bsdf.inputs["Base Color"].default_value
                    if len(col) >= 3 and (max(col[0], col[1], col[2]) > 0.08):
                        best_paint_mat = mat
                        best_paint_faces += 1

    if best_paint_mat and "Glass" not in best_paint_mat.name:
        best_paint_mat.name = "TrafficPaint"

    # Anti-clay validation gate: reject untextured matte white/grey whole-car clay exports
    all_check_meshes = body_meshes + [o for wlist in wheel_buckets.values() for o in wlist]
    distinct_mats = set()
    total_faces = 0
    clay_white_faces = 0
    for o in all_check_meshes:
        for p in o.data.polygons:
            total_faces += 1
            if not o.data.materials or p.material_index >= len(o.data.materials):
                clay_white_faces += 1
                continue
            m = o.data.materials[p.material_index]
            if not m:
                clay_white_faces += 1
                continue
            distinct_mats.add(m.name)
            bsdf = get_bsdf(m)
            has_tex = False
            if m.node_tree:
                has_tex = any(n.type == "TEX_IMAGE" and n.image is not None for n in m.node_tree.nodes)
            if not has_tex and m.name not in ("TrafficPaint", "TrafficGlass", "HeadlightLED", "TaillightLED"):
                col = bsdf.inputs["Base Color"].default_value if bsdf and "Base Color" in bsdf.inputs else (0.8, 0.8, 0.8, 1.0)
                metal = bsdf.inputs["Metallic"].default_value if bsdf and "Metallic" in bsdf.inputs else 0.0
                r, g, b = col[0], col[1], col[2]
                is_neutral_light = (max(r, g, b) - min(r, g, b) < 0.08) and (r > 0.42) and (metal < 0.45)
                if is_neutral_light:
                    clay_white_faces += 1

    clay_ratio = clay_white_faces / max(total_faces, 1)
    if len(distinct_mats) < 3 or clay_ratio > 0.72:
        raise RuntimeError(f"{out_key}: rejected untextured clay model (mats={len(distinct_mats)}, clay={clay_ratio:.0%})")

    # Pass 3: Exact circular-anchor pivot validation & hard circularity gate (never PCA-twist traffic wheels!)
    validated_wheels = {}
    for wk in quad_corners:
        wlist = wheel_buckets[wk]
        if not wlist or wk not in anchors:
            body_meshes.extend(wlist)
            continue
        ax0, ax1, ay0, ay1, az0, az1 = get_mesh_world_bbox(anchors[wk][0])
        acy, acz = (ay0 + ay1) * 0.5, (az0 + az1) * 0.5
        wx0, wx1, wy0, wy1, wz0, wz1 = get_scene_bbox(wlist)
        wdx, wdy, wdz = wx1 - wx0, wy1 - wy0, wz1 - wz0
        wcx = (wx0 + wx1) * 0.5
        wc = Vector((wcx, acy, acz))
        if (
            0.14 <= wdx <= 0.36
            and 0.50 <= wdy <= 0.96
            and 0.50 <= wdz <= 0.96
            and abs(wdy - wdz) <= 0.035
            and abs(wc.z - wdz * 0.5) <= 0.14
        ):
            validated_wheels[wk] = (wlist, wc, max(wdy, wdz) * 0.5, (wdx, wdy, wdz))
        else:
            print(f"  [WHEEL REJECT] {out_key} {wk}: size=({wdx:.2f},{wdy:.2f},{wdz:.2f}) pos=({wc.x:.2f},{wc.y:.2f},{wc.z:.2f}) -> folded into Body")
            body_meshes.extend(wlist)

    # Center car symmetry around wheel-track midpoint so cars with offset doors/parts don't drift off-center
    if len(validated_wheels) == 4:
        wheel_cx = sum(entry[1].x for entry in validated_wheels.values()) / 4.0
        if abs(wheel_cx) > 0.015:
            shift_v = Vector((-wheel_cx, 0.0, 0.0))
            for o in body_meshes:
                if o.data.users > 1:
                    o.data = o.data.copy()
                o.data.transform(Matrix.Translation(shift_v))
                o.data.update()
            for wk in list(validated_wheels.keys()):
                wlist, wc, arad, wdims = validated_wheels[wk]
                for wo in wlist:
                    if wo.data.users > 1:
                        wo.data = wo.data.copy()
                    wo.data.transform(Matrix.Translation(shift_v))
                    wo.data.update()
                validated_wheels[wk] = (wlist, wc + shift_v, arad, wdims)
            print(f"  [CENTER] {out_key}: shifted {shift_v.x:+.3f}m by wheel symmetry")

    root = bpy.data.objects.new("TrafficRoot", None)
    bpy.context.scene.collection.objects.link(root)
    if not body_meshes:
        body_meshes = meshes
        validated_wheels = {}

    join_mesh_objects(body_meshes, "Body", parent=root, pivot_world=Vector((0, 0, 0)))

    wheel_radius = 0.36
    radii = []
    for wk in quad_corners:
        if wk not in validated_wheels:
            continue
        wlist, wc, arad, wdims = validated_wheels[wk]
        radii.append(arad)
        w_obj = join_mesh_objects(wlist, f"Wheel_{wk}", parent=root, pivot_world=wc)
        w_obj.location = wc
        print(f"  [WHEEL OK] {out_key}: {wk} pos=({wc.x:.2f},{wc.y:.2f},{wc.z:.2f}) size=({wdims[0]:.2f}x{wdims[1]:.2f}x{wdims[2]:.2f}m)")
    if radii:
        wheel_radius = sum(radii) / len(radii)

    fx0, fx1, fy0, fy1, fz0, fz1 = get_scene_bbox()
    fw, fl, fh = fx1 - fx0, fy1 - fy0, fz1 - fz0
    if not (1.5 <= fw <= 2.65 and 4.0 <= fl <= 5.6 and 0.9 <= fh <= 2.55):
        raise RuntimeError(f"{out_key}: unrealistic dimensions ({fw:.2f}x{fl:.2f}x{fh:.2f}m)")
    out_filename = f"{out_key}.glb"
    export_clean_glb(out_filename, root)
    print(f"  [TRAFFIC] {out_key}: tris {raw_tris} -> {final_tris}, size=({fw:.2f}x{fl:.2f}x{fh:.2f}m)")
    return {
        "width": round(fw, 3),
        "length": round(fl, 3),
        "height": round(fh, 3),
        "wheelRadius": round(wheel_radius, 3),
    }


def _repack_mesh_materials(mesh_obj, remap_fn):
    """Collapse polygon material assignments via remap_fn and purge unused material slots cleanly."""
    me = mesh_obj.data
    if not me or len(me.polygons) == 0:
        return
    orig_mats = list(me.materials)
    new_mats = []
    mat_idx_map = {}
    new_indices = [0] * len(me.polygons)

    for i, p in enumerate(me.polygons):
        src_mat = orig_mats[p.material_index] if p.material_index < len(orig_mats) else None
        dst_mat = remap_fn(src_mat)
        dst_key = dst_mat.name if dst_mat else "__NONE__"
        if dst_key not in mat_idx_map:
            mat_idx_map[dst_key] = len(new_mats)
            new_mats.append(dst_mat)
        new_indices[i] = mat_idx_map[dst_key]

    # Note: me.materials.clear() resets every polygon's material_index to 0 in Blender RNA,
    # so append new_mats first and assign new_indices AFTER clearing!
    me.materials.clear()
    for m in new_mats:
        me.materials.append(m)
    me.polygons.foreach_set("material_index", new_indices)
    me.update()


def build_traffic_lod_glb(src_key):
    """
    Build a visually complete lightweight AI traffic LOD GLB ({src_key}_lod.glb) from the
    normalized hero-grade traffic GLB while keeping 100% of exterior body geometry lossless,
    preserving Wheel_FL..RR pivots, and simplifying only welded interior/trim tiers.
    """
    src_path = os.path.join(OUT_MODELS, f"{src_key}.glb")
    if not os.path.exists(src_path):
        return None
    out_key = f"{src_key}_lod"
    out_filename = f"{out_key}.glb"

    clear_scene()
    bpy.ops.import_scene.gltf(filepath=src_path)
    bpy.context.view_layer.update()

    # Use dedicated LOD_ names (except canonical TrafficPaint) so we never collide with
    # pre-existing imported materials (e.g. a textured TrafficGlass slot on G63).
    lod_rubber = make_clean_material("LOD_TireRubber", (0.06, 0.065, 0.07, 1.0), metallic=0.05, roughness=0.84)
    lod_alloy = make_clean_material("LOD_WheelAlloy", (0.62, 0.65, 0.70, 1.0), metallic=0.88, roughness=0.24)
    lod_trim_dark = make_clean_material("LOD_TrimDark", (0.07, 0.075, 0.085, 1.0), metallic=0.14, roughness=0.52)
    lod_trim_mid = make_clean_material("LOD_TrimMid", (0.26, 0.28, 0.31, 1.0), metallic=0.18, roughness=0.46)
    lod_trim_light = make_clean_material("LOD_TrimLight", (0.74, 0.76, 0.79, 1.0), metallic=0.12, roughness=0.42)
    lod_metal = make_clean_material("LOD_MetalBright", (0.70, 0.73, 0.78, 1.0), metallic=0.88, roughness=0.22)
    lod_accent_red = make_clean_material("LOD_AccentRed", (0.76, 0.08, 0.08, 1.0), metallic=0.25, roughness=0.34)
    lod_interior_dark = make_clean_material("LOD_InteriorDark", (0.065, 0.07, 0.078, 1.0), metallic=0.04, roughness=0.80)
    lod_interior_metal = make_clean_material("LOD_InteriorMetal", (0.48, 0.50, 0.54, 1.0), metallic=0.72, roughness=0.32)
    lod_wheel_dark = make_clean_material("LOD_WheelDark", (0.10, 0.11, 0.13, 1.0), metallic=0.80, roughness=0.26)
    lod_glass = make_clean_material("LOD_TrafficGlass", (0.03, 0.04, 0.06, 1.0), metallic=0.18, roughness=0.06, coat=0.9, alpha=0.86)
    lod_taillight_lens = make_clean_material("LOD_TaillightLens", (0.72, 0.04, 0.04, 1.0), metallic=0.15, roughness=0.08, coat=0.9, alpha=0.82)

    interior_hidden_tokens = (
        "interior", "seat", "dash", "carpet", "steering", "console", "pedal",
        "speaker", "stitch", "leather", "cloth", "fabric", "seatbelt", "headrest",
        "cabin", "int_door", "int_roof", "int_sw", "int_trunk", "int_bottom",
        "int_frame", "int_console", "door_r_texture", "door_f_texture", "sw_texture",
        "engine", "exhaust", "chaassis", "chassis", "break_disk", "movsteer",
        "details_int", "details_chassis",
    )

    def _mat_has_tex(mat):
        bsdf = get_bsdf(mat)
        if not bsdf:
            return False
        return any(
            k in bsdf.inputs and bsdf.inputs[k].is_linked
            for k in ("Base Color", "Emission Color")
        )

    def _mat_base_info(mat):
        bsdf = get_bsdf(mat)
        if not bsdf:
            return 0.2, 0.2, 0.2, 0.2, 0.0, 0.1
        col = bsdf.inputs["Base Color"].default_value if "Base Color" in bsdf.inputs else (0.2, 0.2, 0.2, 1.0)
        r, g, b = float(col[0]), float(col[1]), float(col[2])
        metal = float(bsdf.inputs["Metallic"].default_value) if "Metallic" in bsdf.inputs else 0.0
        luma = 0.2126 * r + 0.7152 * g + 0.0722 * b
        chroma = max(r, g, b) - min(r, g, b)
        return r, g, b, float(luma), float(chroma), metal

    def _is_really_emissive(mat):
        bsdf = get_bsdf(mat)
        if not bsdf:
            return False
        em_str = float(bsdf.inputs["Emission Strength"].default_value) if "Emission Strength" in bsdf.inputs else 0.0
        em_col = bsdf.inputs["Emission Color"].default_value if "Emission Color" in bsdf.inputs else (0.0, 0.0, 0.0, 1.0)
        has_em_tex = bool("Emission Color" in bsdf.inputs and bsdf.inputs["Emission Color"].is_linked)
        return em_str > 0.2 and (has_em_tex or max(em_col[0], em_col[1], em_col[2]) > 0.08)

    def _map_wheel_mat(m):
        if m is None:
            return lod_rubber
        if _mat_has_tex(m):
            return m
        mlow = (m.name or "").lower()
        if any(k in mlow for k in ("tire", "tyre", "rubber")):
            return lod_rubber
        _, _, _, luma, _, metal = _mat_base_info(m)
        if any(k in mlow for k in ("brake", "disk", "disc")):
            return lod_wheel_dark
        if any(k in mlow for k in ("rim", "alloy", "alum", "chrome", "hub", "silver", "wheel")) or metal >= 0.45:
            return lod_alloy if luma > 0.36 else lod_wheel_dark
        return lod_rubber

    def _make_body_classifier(mesh_obj):
        me = mesh_obj.data
        orig_mats = list(me.materials)
        slot_tris = [0] * len(orig_mats)
        for p in me.polygons:
            if 0 <= p.material_index < len(orig_mats):
                slot_tris[p.material_index] += max(1, len(p.vertices) - 2)
        tris_by_name = {}
        canonical_paint = None
        canonical_head = None
        canonical_tail = None
        for idx, m in enumerate(orig_mats):
            if not m:
                continue
            tris_by_name[m.name] = tris_by_name.get(m.name, 0) + slot_tris[idx]
            if canonical_paint is None and (m.name == "TrafficPaint" or m.name.startswith("TrafficPaint.")):
                canonical_paint = m
            if canonical_head is None and (m.name == "HeadlightLED" or m.name.startswith("HeadlightLED.")):
                canonical_head = m
            if canonical_tail is None and (m.name == "TaillightLED" or m.name.startswith("TaillightLED.")):
                canonical_tail = m

        def _classify_body_mat(m):
            if m is None:
                return lod_trim_dark, 2
            mname = m.name or ""
            mlow = mname.lower()

            is_paint_slot = mname == "TrafficPaint" or mname.startswith("TrafficPaint.")
            is_glass_slot = mname.startswith("TrafficGlass")
            is_head_slot = mname == "HeadlightLED" or mname.startswith("HeadlightLED.")
            is_tail_slot = mname == "TaillightLED" or mname.startswith("TaillightLED.")
            is_led_slot = is_head_slot or is_tail_slot

            # Tier 3: Interior & hidden underbody (keeps all geometry present for closed/open-top silhouettes)
            if not is_paint_slot and not is_glass_slot and not is_led_slot:
                if any(tok in mlow for tok in interior_hidden_tokens) or mlow == "disk" or mlow.endswith("_disk"):
                    if "exhaust" in mlow or "disk" in mlow:
                        return lod_interior_metal, 3
                    return lod_interior_dark, 3

            r, g, b, luma, chroma, metal = _mat_base_info(m)
            has_tex = _mat_has_tex(m)
            cur_slot_tris = tris_by_name.get(mname, 0)

            # Route brake calipers & reflectors directly into Tier 2 trim even if saturated
            if not has_tex and ("caliper" in mlow or "calliper" in mlow or re.search(r"(?:^|[^a-z])(brake|reflector)(?:$|[^a-z])", mlow)):
                return lod_accent_red, 2

            # Tier 1: Hero exterior (100% lossless geometry, zero decimation)
            if is_paint_slot:
                return (canonical_paint or m), 1
            if is_glass_slot:
                if r > 0.45 and g < 0.25 and b < 0.25:
                    return lod_taillight_lens, 1
                return lod_glass, 1
            if is_head_slot:
                return (canonical_head or m), 1
            if is_tail_slot:
                return (canonical_tail or m), 1
            if _is_really_emissive(m) or any(
                k in mlow for k in (
                    "lights", "light_l", "lighta", "lightemissive", "car_l",
                    "taillight", "headlight", "headlamp", "jmi_light", "meshesled", "mesheslight",
                )
            ):
                return m, 1
            if "paint" in mlow and "black" not in mlow and "mat" not in mlow:
                return m, 1
            if has_tex and (
                cur_slot_tris >= 250
                or any(k in mlow for k in ("badge", "logo", "plate", "livery", "body", "coloured", "carbon", "details_mat", "details_ext"))
            ):
                return m, 1
            if not has_tex and any(k in mlow for k in ("chrome", "alum", "silver", "steel", "mirror", "rim")):
                return lod_metal, 2
            if not has_tex and chroma > 0.14:
                return m, 1

            # Tier 2: Exterior trim & hardware
            if metal >= 0.55 and luma > 0.28:
                return lod_metal, 2
            if luma > 0.62 and metal < 0.35:
                return lod_trim_light, 2
            if 0.20 < luma <= 0.62 and metal < 0.45:
                return lod_trim_mid, 2
            return lod_trim_dark, 2

        return _classify_body_mat

    def _repack_body_with_tiers(mesh_obj, classify_fn):
        me = mesh_obj.data
        orig_mats = list(me.materials)
        new_mats = []
        mat_idx_map = {}
        new_indices = [0] * len(me.polygons)
        tier_tris = {1: 0, 2: 0, 3: 0}
        tier_mat_names = {1: set(), 2: set(), 3: set()}

        for i, p in enumerate(me.polygons):
            src_mat = orig_mats[p.material_index] if p.material_index < len(orig_mats) else None
            dst_mat, tier = classify_fn(src_mat)
            dst_key = dst_mat.name if dst_mat else "__NONE__"
            if dst_key not in mat_idx_map:
                mat_idx_map[dst_key] = len(new_mats)
                new_mats.append(dst_mat)
            new_indices[i] = mat_idx_map[dst_key]
            tier_tris[tier] += max(1, len(p.vertices) - 2)
            if dst_mat:
                tier_mat_names[tier].add(dst_mat.name)

        me.materials.clear()
        for m in new_mats:
            me.materials.append(m)
        me.polygons.foreach_set("material_index", new_indices)
        me.update()
        return tier_mat_names, tier_tris

    def _separate_and_decimate(body_obj, target_mat_names, suffix, weld_dist, target_tris, min_ratio):
        if not target_mat_names:
            return None
        slot_set = {
            i for i, m in enumerate(body_obj.data.materials)
            if m and m.name in target_mat_names
        }
        if not slot_set:
            return None
        selected_count = sum(1 for p in body_obj.data.polygons if p.material_index in slot_set)
        total_count = len(body_obj.data.polygons)
        if selected_count == 0 or selected_count >= total_count:
            return None

        bpy.ops.object.select_all(action="DESELECT")
        body_obj.select_set(True)
        bpy.context.view_layer.objects.active = body_obj
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_mode(type="FACE")
        bpy.ops.mesh.select_all(action="DESELECT")
        for slot_idx in sorted(slot_set):
            body_obj.active_material_index = slot_idx
            bpy.ops.object.material_slot_select()
        before_objs = set(bpy.data.objects)
        bpy.ops.mesh.separate(type="SELECTED")
        bpy.ops.object.mode_set(mode="OBJECT")

        created = [o for o in bpy.data.objects if o not in before_objs and o.type == "MESH"]
        if not created:
            return None
        new_obj = created[0]
        new_obj.name = f"{body_obj.name}_{suffix}"

        bpy.ops.object.select_all(action="DESELECT")
        new_obj.select_set(True)
        bpy.context.view_layer.objects.active = new_obj
        bpy.ops.object.material_slot_remove_unused()

        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.mesh.remove_doubles(threshold=weld_dist)
        bpy.ops.object.mode_set(mode="OBJECT")

        cur_part_tris = sum(max(1, len(p.vertices) - 2) for p in new_obj.data.polygons)
        if cur_part_tris > int(target_tris * 1.05):
            ratio = max(min_ratio, min(0.95, float(target_tris) / float(cur_part_tris)))
            mod = new_obj.modifiers.new("LodDec", "DECIMATE")
            mod.decimate_type = "COLLAPSE"
            mod.ratio = ratio
            mod.delimit = {"MATERIAL"}
            bpy.ops.object.modifier_apply(modifier=mod.name)
        bpy.ops.object.shade_smooth()
        return new_obj

    meshes = [o for o in bpy.data.objects if o.type == "MESH" and o.data]
    orig_tris = _count_scene_tris(meshes)

    if orig_tris <= 100000:
        for obj in meshes:
            is_wheel = (obj.name or "").startswith("Wheel_")
            if is_wheel:
                _repack_mesh_materials(obj, _map_wheel_mat)
            else:
                classify_fn = _make_body_classifier(obj)
                _repack_mesh_materials(obj, lambda m: classify_fn(m)[0])
    else:
        for obj in list(meshes):
            oname = obj.name or ""
            is_wheel = oname.startswith("Wheel_")
            if is_wheel:
                _repack_mesh_materials(obj, _map_wheel_mat)
                cur_tris = sum(max(1, len(p.vertices) - 2) for p in obj.data.polygons)
                if cur_tris > 6500:
                    bpy.ops.object.select_all(action="DESELECT")
                    obj.select_set(True)
                    bpy.context.view_layer.objects.active = obj
                    bpy.ops.object.mode_set(mode="EDIT")
                    bpy.ops.mesh.select_all(action="SELECT")
                    bpy.ops.mesh.remove_doubles(threshold=0.0004)
                    bpy.ops.object.mode_set(mode="OBJECT")
                    ratio = max(0.18, min(0.95, 5000.0 / float(cur_tris)))
                    mod = obj.modifiers.new("LodWheelDec", "DECIMATE")
                    mod.decimate_type = "COLLAPSE"
                    mod.ratio = ratio
                    mod.delimit = {"MATERIAL", "UV"}
                    bpy.ops.object.modifier_apply(modifier=mod.name)
            else:
                classify_fn = _make_body_classifier(obj)
                tier_mat_names, tier_tris = _repack_body_with_tiers(obj, classify_fn)
                separated = False
                if tier_tris[3] > 18000:
                    if _separate_and_decimate(obj, tier_mat_names[3], "Interior", 0.0010, 16000, 0.14):
                        separated = True
                if tier_tris[2] > 32000:
                    if _separate_and_decimate(obj, tier_mat_names[2], "Trim", 0.0005, 28000, 0.45):
                        separated = True
                if separated:
                    bpy.ops.object.select_all(action="DESELECT")
                    obj.select_set(True)
                    bpy.context.view_layer.objects.active = obj
                    bpy.ops.object.material_slot_remove_unused()

    meshes = [o for o in bpy.data.objects if o.type == "MESH" and o.data]
    final_tris = _count_scene_tris(meshes)
    final_prims = sum(max(1, len({p.material_index for p in o.data.polygons})) for o in meshes)
    roots = [o for o in bpy.data.objects if o.parent is None]
    root = roots[0] if roots else bpy.data.objects[0]
    out_path = os.path.join(OUT_MODELS, out_filename)
    select_hierarchy(root)
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_materials="EXPORT",
        export_image_format="AUTO",
        export_texcoords=True,
        export_normals=True,
        export_vertex_color="NONE",
        use_selection=True,
        export_yup=True,
        export_apply=False,
        export_animations=False,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        export_draco_position_quantization=14,
        export_draco_normal_quantization=10,
        export_draco_texcoord_quantization=12,
    )
    size_kb = os.path.getsize(out_path) / 1024.0
    print(f"  [TRAFFIC LOD] {out_filename:26s} tris {orig_tris:7d} -> {final_tris:6d}  prims={final_prims:2d} ({size_kb:6.1f} KB)")
    return {"source": src_key, "tris": int(final_tris), "prims": int(final_prims)}


def render_preview_sheet(glb_entries, out_png, cam_dist_mul=1.9, title="", y_sign=1.0):
    """Render a multi-item studio inspection sheet in Blender (Workbench/EEVEE)."""
    clear_scene()
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE_NEXT" if "BLENDER_EEVEE_NEXT" in [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items] else "BLENDER_EEVEE"
    scene.render.resolution_x = 1600
    scene.render.resolution_y = 640
    scene.render.filepath = out_png
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.exposure = -0.3

    # Warm sunset studio lighting
    world = bpy.data.worlds.new("PreviewWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.14, 0.17, 0.24, 1.0)
        bg.inputs["Strength"].default_value = 0.8

    sun_data = bpy.data.lights.new("Sun", type="SUN")
    sun_data.energy = 3.2
    sun_data.color = (1.0, 0.85, 0.7)
    sun = bpy.data.objects.new("Sun", sun_data)
    scene.collection.objects.link(sun)
    sun.rotation_euler = (math.radians(52), math.radians(15), math.radians(-35))

    # Ground plane
    bpy.ops.mesh.primitive_plane_add(size=400, location=(0, 0, 0))
    gnd = bpy.context.active_object
    gnd_mat = make_clean_material("PreviewGround", (0.12, 0.13, 0.16, 1.0), roughness=0.55)
    gnd.data.materials.append(gnd_mat)

    # Import models side by side
    cursor_x = 0.0
    centers = []
    max_h = 1.0
    for idx, (fname, spacing) in enumerate(glb_entries):
        fpath = os.path.join(OUT_MODELS, fname)
        if not os.path.exists(fpath):
            continue
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=fpath)
        added = [o for o in bpy.data.objects if o not in before]
        # Shift root objects along X
        roots = [o for o in added if o.parent not in added]
        for r in roots:
            r.location.x += cursor_x
        bpy.context.view_layer.update()
        meshes = [o for o in added if o.type == "MESH"]
        if meshes:
            x0, x1, y0, y1, z0, z1 = get_scene_bbox(meshes)
            max_h = max(max_h, z1)
            centers.append(((x0 + x1) * 0.5, (y0 + y1) * 0.5, (z0 + z1) * 0.5))
        cursor_x += spacing

    if not centers:
        return

    mid_x = sum(c[0] for c in centers) / len(centers)
    mid_z = max_h * 0.42
    span = max(cursor_x, 8.0)

    cam_data = bpy.data.cameras.new("PreviewCam")
    cam_data.lens = 45
    cam_data.clip_end = 1000
    cam = bpy.data.objects.new("PreviewCam", cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam

    cam_pos = Vector((mid_x + span * 0.18 * y_sign, y_sign * span * cam_dist_mul, max_h * 0.72 + span * 0.16))
    target = Vector((mid_x, 0.0, mid_z))
    cam.location = cam_pos
    direction = target - cam_pos
    cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()

    bpy.ops.render.render(write_still=True)
    print(f"  [RENDER] Preview saved -> {out_png}")


def main():
    lod_only = "--traffic-lod-only" in sys.argv
    if lod_only and os.path.exists(MANIFEST_PATH):
        with open(MANIFEST_PATH, "r", encoding="utf-8") as f:
            manifest = json.load(f)
        manifest["trafficLod"] = {}
        print("\n=== Building Lightweight AI Traffic LOD GLBs (Hero Models Preserved Lossless) ===")
        for src_key in list(manifest.get("traffic", {}).keys()):
            lod_info = build_traffic_lod_glb(src_key)
            if lod_info:
                manifest["trafficLod"][f"{src_key}_lod"] = lod_info
        with open(MANIFEST_PATH, "w", encoding="utf-8") as f:
            json.dump(manifest, f, indent=2)
        print(f"\nUpdated trafficLod entries -> {MANIFEST_PATH}")
        lod_preview_list = [(f"{k}_lod.glb", 3.4) for k in manifest.get("traffic", {}).keys()]
        if lod_preview_list:
            render_preview_sheet(
                lod_preview_list,
                os.path.join(SCRATCH_DIR, "preview_traffic_lod_front.png"),
                cam_dist_mul=1.08,
                title="AI Traffic LOD Front",
                y_sign=1.0,
            )
            render_preview_sheet(
                lod_preview_list,
                os.path.join(SCRATCH_DIR, "preview_traffic_lod_rear.png"),
                cam_dist_mul=1.08,
                title="AI Traffic LOD Rear",
                y_sign=-1.0,
            )
        return

    # Clean old hand-coded GLB files so nothing stale remains
    for f in os.listdir(OUT_MODELS):
        if f.endswith(".glb"):
            os.remove(os.path.join(OUT_MODELS, f))

    manifest = {
        "heroCars": {},
        "traffic": {},
        "trafficLod": {},
        "buildings": {},
        "trees": {},
        "props": {},
    }

    # 1. Hero Supercars
    manifest["heroCars"] = build_all_hero_cars()

    # 2. High-Poly Real Sculpted Traffic Vehicles (100% intact undecimated GLBs, zero clay/defective placeholders)
    print("\n=== Processing High-Poly Traffic Vehicles ===")
    traffic_specs = [
        ("traffic_su7", "tcar_4_2024_xiaomi_su7_max.glb", 4.96, None),
        ("traffic_su7_ultra", "tcar_10_2025_xiaomi_su7_ultra.glb", 5.02, None),
        ("traffic_yu7", "tcar_9_2025_xiaomi_yu7.glb", 4.98, None),
        ("traffic_porsche", "tcar_7_porsche.glb", 4.55, None),
        ("traffic_m4", "tcar_11_bmw_m4_competition_m_package.glb", 4.79, None),
        ("traffic_g63", "tcar_5_2025_mercedes-benz_g-class_amg_g_63.glb", 4.86, None),
        ("traffic_wrangler", "tcar_8_2023_jeep_wrangler_rubicon_392_20th_.glb", 4.78, None),
        ("traffic_sedan", "tcar_6_sedan-mainstream.glb", 4.66, None),
    ]
    for out_key, fname, tlen, rot_override in traffic_specs:
        if len(manifest["traffic"]) >= 8:
            break
        raw_p = os.path.join(RAW_DIR, "traffic_cars", fname)
        if not os.path.exists(raw_p):
            continue
        try:
            info = process_highpoly_traffic_car(fname, out_key, tlen, rot_override)
            if info:
                manifest["traffic"][out_key] = info
        except Exception as exc:
            print(f"  [WARN] Skipped traffic car {fname}: {exc}")

    # 2b. Build Lightweight AI Traffic LOD Companions (player-selected cars stay 100% lossless!)
    print("\n=== Building Lightweight AI Traffic LOD GLBs ===")
    for src_key in list(manifest["traffic"].keys()):
        lod_info = build_traffic_lod_glb(src_key)
        if lod_info:
            manifest["trafficLod"][f"{src_key}_lod"] = lod_info

    # 3-5. Detailed Multi-Material Tokyo Buildings, Landmark Tower, Sculpted Trees & Props
    build_detailed_city.build_all_city_assets(manifest)

    with open(MANIFEST_PATH, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)
    print(f"\nSaved asset manifest -> {MANIFEST_PATH}")

    # 6. Render Visual Inspection Sheets
    render_preview_sheet(
        [("hero_ferrari.glb", 3.2), ("hero_concept.glb", 3.2), ("hero_gt.glb", 3.2)],
        os.path.join(SCRATCH_DIR, "preview_cars.png"),
        cam_dist_mul=1.18,
        title="Hero Cars",
    )
    traffic_preview_list = [("hero_ferrari.glb", 3.4)] + [(f"{k}.glb", 3.4) for k in manifest["traffic"].keys()]
    render_preview_sheet(
        traffic_preview_list,
        os.path.join(SCRATCH_DIR, "preview_cars_front_hq.png"),
        cam_dist_mul=1.08,
        title="High-Poly Cars Front HQ",
        y_sign=1.0,
    )
    render_preview_sheet(
        traffic_preview_list,
        os.path.join(SCRATCH_DIR, "preview_cars_rear_hq.png"),
        cam_dist_mul=1.08,
        title="High-Poly Cars Rear HQ",
        y_sign=-1.0,
    )
    render_preview_sheet(
        [
            ("tree_oak.glb", 9.0),
            ("tree_coastal.glb", 9.0),
            ("tree_pine.glb", 9.5),
            ("tree_palm_tall.glb", 9.0),
            ("tree_palm_short.glb", 8.5),
        ],
        os.path.join(SCRATCH_DIR, "preview_trees_hq.png"),
        cam_dist_mul=1.28,
        title="High-Precision Poly Haven & Botanical Trees",
    )
    render_preview_sheet(
        [
            ("bld_sky_6.glb", 28.0),
            ("bld_sky_7.glb", 26.0),
            ("bld_com_6.glb", 20.0),
            ("bld_com_7.glb", 20.0),
            ("bld_bay_4.glb", 18.0),
            ("tree_palm_tall.glb", 12.0),
            ("tree_oak.glb", 11.0),
            ("prop_traffic_signal.glb", 8.5),
            ("prop_bus_shelter.glb", 6.0),
            ("prop_vending.glb", 4.0),
            ("prop_gantry_exit.glb", 18.0),
        ],
        os.path.join(SCRATCH_DIR, "preview_buildings_v2.png"),
        cam_dist_mul=1.22,
        title="Tokyo Detailed Buildings, Foliage & Street Furniture",
    )
    render_preview_sheet(
        [("bld_landmark_tower.glb", 40.0)],
        os.path.join(SCRATCH_DIR, "preview_tower.png"),
        cam_dist_mul=3.2,
        title="Tokyo Tower 148m",
    )
    render_preview_sheet(
        [
            ("prop_bridge_tower.glb", 26.0),
            ("prop_ferris_base.glb", 38.0),
            ("prop_ferris_wheel.glb", 62.0),
            ("prop_ferris_gondola.glb", 6.0),
            ("prop_gantry_entry.glb", 14.0),
            ("prop_tunnel_portal.glb", 32.0),
            ("prop_sound_wall.glb", 12.0),
        ],
        os.path.join(SCRATCH_DIR, "preview_bridge_ferris.png"),
        cam_dist_mul=1.35,
        title="Rainbow Bridge Towers, Ferris Wheel, Tunnel Portal & Sound Wall",
    )
    render_preview_sheet(
        [
            ("prop_planter.glb", 3.6),
            ("prop_bench.glb", 3.0),
            ("prop_vending.glb", 2.0),
            ("prop_vending_red.glb", 2.0),
            ("prop_trash_bin.glb", 2.0),
            ("prop_postbox.glb", 1.6),
            ("prop_bike_rack.glb", 3.4),
            ("prop_utility_box.glb", 2.2),
        ],
        os.path.join(SCRATCH_DIR, "preview_props.png"),
        cam_dist_mul=1.18,
        title="Urban Micro-Props",
    )


if __name__ == "__main__":
    main()
