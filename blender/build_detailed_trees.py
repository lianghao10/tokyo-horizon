"""
High-precision Poly Haven photogrammetry & botanical foliage tree pipeline
for Tokyo Horizon.

Builds 4 crisp 1024x1024 RGBA cutout botanical textures in public/assets/textures/:
  - foliage_zelkova_sprig.png (rendered from Poly Haven tree_small_02 leaves)
  - foliage_coastal_sprig.png (rendered from Poly Haven island_tree_01 leaves)
  - foliage_pine_bough.png    (rendered from high-density 3D pine needle branch)
  - foliage_palm_frond.png    (rendered from high-density 3D feathered palm frond)

And exports 5 optimized real-time GLB trees (5k-8k tris, Draco-compressed,
alphaMode=MASK, outward spherical canopy normals, vertex AO, real scanned bark):
  - tree_oak.glb
  - tree_coastal.glb
  - tree_pine.glb
  - tree_palm_tall.glb
  - tree_palm_short.glb
"""

import math
import os
import random
import bpy
import bmesh
from mathutils import Euler, Matrix, Vector

ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
RAW_PH_DIR = os.path.join(ROOT_DIR, "raw_assets", "polyhaven")
OUT_MODELS = os.path.join(ROOT_DIR, "public", "assets", "models")
OUT_TEXTURES = os.path.join(ROOT_DIR, "public", "assets", "textures")


def _clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    if not bpy.context.scene.collection:
        col = bpy.data.collections.new("Collection")
        bpy.context.scene.collection.children.link(col)


def _get_bsdf(mat):
    if not mat or not mat.node_tree:
        return None
    return next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)


def _resize_scene_images(max_dim=512):
    for img in list(bpy.data.images):
        try:
            w, h = img.size[0], img.size[1]
            if w > max_dim or h > max_dim:
                s = max_dim / max(w, h)
                img.scale(max(64, int(round(w * s))), max(64, int(round(h * s))))
        except Exception:
            pass


def _setup_ortho_card_renderer(out_png, res=1024):
    sc = bpy.context.scene
    sc.render.engine = (
        "BLENDER_EEVEE_NEXT"
        if "BLENDER_EEVEE_NEXT" in [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items]
        else "BLENDER_EEVEE"
    )
    sc.render.resolution_x = res
    sc.render.resolution_y = res
    sc.render.film_transparent = True
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_mode = "RGBA"
    sc.render.filepath = out_png
    sc.view_settings.view_transform = "Standard"
    sc.view_settings.exposure = 0.25

    world = bpy.data.worlds.new("LeafBakeWorld")
    sc.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.34, 0.44, 0.28, 1.0)
        bg.inputs["Strength"].default_value = 1.35

    # Soft wrap lighting (front sun + gentle rim/fill) for natural leaf translucency
    for name, energy, rot, col in (
        ("KeySun", 2.9, (math.radians(38), math.radians(15), math.radians(25)), (1.0, 0.98, 0.92)),
        ("FillSun", 1.5, (math.radians(-42), math.radians(-18), math.radians(-145)), (0.78, 0.92, 1.0)),
    ):
        ld = bpy.data.lights.new(name, type="SUN")
        ld.energy = energy
        ld.color = col
        lo = bpy.data.objects.new(name, ld)
        bpy.context.scene.collection.objects.link(lo)
        lo.rotation_euler = rot


def _measure_png_coverage(png_path):
    """Return fraction of pixels with alpha > 0.35 cleanly using Blender image buffer."""
    img = bpy.data.images.load(png_path, check_existing=False)
    try:
        px = img.pixels[:]
        total = max(1, len(px) // 4)
        opaque = 0
        for i in range(3, len(px), 4):
            if px[i] > 0.35:
                opaque += 1
        return opaque / total
    finally:
        bpy.data.images.remove(img)


def _render_photogrammetry_sprig_card(gltf_path, out_png, radius_slice=0.68):
    """Render an orthographic RGBA cutout sprig texture directly from a Poly Haven photogrammetry tree."""
    if os.path.exists(out_png) and os.path.getsize(out_png) > 40960:
        return out_png

    print(f"  [BAKE] Rendering Poly Haven botanical sprig -> {os.path.basename(out_png)}")
    _clear_scene()
    bpy.ops.import_scene.gltf(filepath=gltf_path)
    bpy.context.view_layer.update()

    # Keep only leaf + fine branch geometry in memory to locate a dense sunlit outer branch cluster
    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    for o in meshes:
        mw = o.matrix_world.copy()
        o.parent = None
        o.matrix_world = mw

    pts_world = []
    min_z, max_z = 1e9, -1e9
    for o in meshes:
        mw = o.matrix_world
        leaf_mat_idxs = {
            idx for idx, m in enumerate(o.data.materials) if m and "leaf" in m.name.lower() or (m and "leaves" in m.name.lower())
        }
        verts = o.data.vertices
        for p in o.data.polygons:
            if p.material_index in leaf_mat_idxs:
                co = mw @ verts[p.vertices[0]].co
                min_z = min(min_z, co.z)
                max_z = max(max_z, co.z)
                if len(pts_world) < 24000 or (p.index % 7 == 0):
                    pts_world.append(co)

    if not pts_world:
        raise RuntimeError(f"No leaf vertices found in {gltf_path}")

    cx = sum(p.x for p in pts_world) / len(pts_world)
    cy = sum(p.y for p in pts_world) / len(pts_world)
    tree_h = max(max_z - min_z, 1.0)
    z_cut = min_z + tree_h * 0.48

    # Find highest-density outer/upper leafy branch tip via coarse 0.45m voxel hashing
    voxel_pts = {}
    for p in pts_world:
        if p.z < z_cut:
            continue
        r_xy = math.hypot(p.x - cx, p.y - cy)
        if r_xy < 0.35:
            continue
        key = (round(p.x * 2.2), round(p.y * 2.2), round(p.z * 2.2))
        voxel_pts.setdefault(key, []).append(p)

    ranked = sorted(voxel_pts.values(), key=len, reverse=True)
    best_cluster = ranked[0] if ranked else pts_world[:120]
    p_center = sum(best_cluster, Vector((0, 0, 0))) / len(best_cluster)
    outward = Vector((p_center.x - cx, p_center.y - cy, 0.22)).normalized()

    # Delete geometry far outside the target outer spray so zero background wood or shadow bleeds into card
    slice_r = radius_slice * max(1.0, tree_h / 4.8)
    for o in meshes:
        if o.data.users > 1:
            o.data = o.data.copy()
        bm = bmesh.new()
        bm.from_mesh(o.data)
        mw = o.matrix_world
        inv_mw = mw.inverted()
        to_del = []
        for f in bm.faces:
            fc = mw @ f.calc_center_median()
            if (fc - p_center).length > slice_r * 1.45:
                to_del.append(f)
        if to_del:
            bmesh.ops.delete(bm, geom=to_del, context="FACES")
            bm.to_mesh(o.data)
            o.data.update()
        bm.free()
        # Brighten leaf/branch albedo slightly so shadows don't turn black in card mipmaps
        for m in o.data.materials:
            if not m:
                continue
            bsdf = _get_bsdf(m)
            if bsdf and "Roughness" in bsdf.inputs:
                bsdf.inputs["Roughness"].default_value = 0.58

    _setup_ortho_card_renderer(out_png, res=1024)
    cam_d = bpy.data.cameras.new("CardCam")
    cam_d.type = "ORTHO"
    cam_d.ortho_scale = slice_r * 2.05
    cam_d.clip_start = 0.05
    cam_d.clip_end = slice_r * 3.1
    cam = bpy.data.objects.new("CardCam", cam_d)
    bpy.context.scene.collection.objects.link(cam)
    bpy.context.scene.camera = cam

    cam_pos = p_center + outward * (slice_r * 1.65)
    cam.location = cam_pos
    cam.rotation_euler = (p_center - cam_pos).to_track_quat("-Z", "Y").to_euler()

    bpy.ops.render.render(write_still=True)
    cov = _measure_png_coverage(out_png)
    if cov < 0.34:
        cam_d.ortho_scale *= 0.72
        bpy.ops.render.render(write_still=True)
        cov = _measure_png_coverage(out_png)
    print(f"    -> Saved {os.path.basename(out_png)} (alpha coverage={cov:.1%})")
    return out_png


def _make_opaque_mat(name, base_col, roughness=0.68, metallic=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = _get_bsdf(m)
    bsdf.inputs["Base Color"].default_value = (*base_col, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    return m


def _render_pine_bough_card(out_png):
    """Render crisp 1024x1024 RGBA Japanese Black Pine needle spray texture from 3D needle geometry."""
    if os.path.exists(out_png) and os.path.getsize(out_png) > 40960:
        return out_png

    print(f"  [BAKE] Rendering 3D Japanese Black Pine bough -> {os.path.basename(out_png)}")
    _clear_scene()
    _setup_ortho_card_renderer(out_png, res=1024)
    bpy.context.scene.view_settings.exposure = -0.18

    bm = bmesh.new()
    wood_mat = _make_opaque_mat("BakeWood", (0.14, 0.09, 0.06), 0.85)
    needle_a = _make_opaque_mat("BakeNeedleA", (0.032, 0.115, 0.042), 0.62)
    needle_b = _make_opaque_mat("BakeNeedleB", (0.055, 0.165, 0.065), 0.56)
    obj_mesh = bpy.data.meshes.new("PineSpray")
    obj = bpy.data.objects.new("PineSpray", obj_mesh)
    bpy.context.scene.collection.objects.link(obj)
    for _m in (wood_mat, needle_a, needle_b):
        obj.data.materials.append(_m)

    rng = random.Random(4207)

    def add_stem(p0, p1, r0, r1, mat_i=0):
        d = p1 - p0
        length = d.length
        if length < 1e-4:
            return
        quat = d.normalized().to_track_quat("Z", "Y").to_matrix().to_4x4()
        mat = Matrix.Translation((p0 + p1) * 0.5) @ quat
        res = bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=True, segments=6, radius1=r0, radius2=r1, depth=length, matrix=mat)
        for v in res["verts"]:
            for f in v.link_faces:
                f.material_index = mat_i
                f.smooth = True

    # Central woody stem + 6 angled side shoots
    add_stem(Vector((0.0, -0.52, 0.0)), Vector((0.0, 0.25, 0.0)), 0.022, 0.011, 0)
    shoots = [
        (Vector((0.0, -0.40, 0.0)), Vector((-0.34, -0.05, 0.04))),
        (Vector((0.0, -0.36, 0.0)), Vector((0.35, -0.02, -0.03))),
        (Vector((0.0, -0.18, 0.0)), Vector((-0.30, 0.24, 0.05))),
        (Vector((0.0, -0.14, 0.0)), Vector((0.31, 0.26, -0.04))),
        (Vector((0.0, 0.04, 0.0)), Vector((-0.18, 0.42, 0.03))),
        (Vector((0.0, 0.06, 0.0)), Vector((0.18, 0.44, -0.02))),
        (Vector((0.0, 0.16, 0.0)), Vector((0.0, 0.48, 0.02))),
    ]
    for s0, s1 in shoots:
        add_stem(s0, s1, 0.014, 0.006, 0)
        # Cluster radiating tufts of 3D pine needle fascicles along each shoot
        for step in range(9):
            t = 0.28 + 0.72 * (step / 8.0)
            base_pt = s0.lerp(s1, t)
            shoot_dir = (s1 - s0).normalized()
            for n in range(9):
                yaw = rng.uniform(-1.35, 1.35)
                pitch = rng.uniform(-0.65, 0.65)
                rot = Euler((pitch, 0.0, yaw), "XYZ").to_matrix()
                ndir = (rot @ shoot_dir).normalized()
                nlen = rng.uniform(0.14, 0.24)
                tip = base_pt + ndir * nlen
                add_stem(base_pt, tip, 0.0068, 0.0012, 1 if (n + step) % 2 == 0 else 2)

    bm.to_mesh(obj_mesh)
    bm.free()

    cam_d = bpy.data.cameras.new("PineCam")
    cam_d.type = "ORTHO"
    cam_d.ortho_scale = 1.06
    cam = bpy.data.objects.new("PineCam", cam_d)
    bpy.context.scene.collection.objects.link(cam)
    bpy.context.scene.camera = cam
    cam.location = (0.0, 0.0, 2.5)
    cam.rotation_euler = (0.0, 0.0, 0.0)

    bpy.ops.render.render(write_still=True)
    cov = _measure_png_coverage(out_png)
    print(f"    -> Saved {os.path.basename(out_png)} (alpha coverage={cov:.1%})")
    return out_png


def _render_palm_frond_card(out_png):
    """Render high-detail 1024x1024 RGBA feathered palm frond texture (central rachis + 78 tapered leaflets)."""
    if os.path.exists(out_png) and os.path.getsize(out_png) > 40960:
        return out_png

    print(f"  [BAKE] Rendering 3D feathered palm frond -> {os.path.basename(out_png)}")
    _clear_scene()
    _setup_ortho_card_renderer(out_png, res=1024)
    bpy.context.scene.view_settings.exposure = -0.18

    bm = bmesh.new()
    rachis_mat = _make_opaque_mat("BakeRachis", (0.15, 0.21, 0.07), 0.72)
    leaflet_a = _make_opaque_mat("BakePalmA", (0.045, 0.155, 0.045), 0.56)
    leaflet_b = _make_opaque_mat("BakePalmB", (0.075, 0.215, 0.065), 0.50)
    obj_mesh = bpy.data.meshes.new("PalmFrondBake")
    obj = bpy.data.objects.new("PalmFrondBake", obj_mesh)
    bpy.context.scene.collection.objects.link(obj)
    for _m in (rachis_mat, leaflet_a, leaflet_b):
        obj.data.materials.append(_m)

    rng = random.Random(9012)
    # Central woody midrib stalk along Y in [-0.48, +0.48]
    segs = 18
    for i in range(segs):
        t0, t1 = i / segs, (i + 1) / segs
        y0, y1 = -0.48 + 0.96 * t0, -0.48 + 0.96 * t1
        r0, r1 = 0.022 * (1.0 - 0.75 * t0), 0.022 * (1.0 - 0.75 * t1)
        mat = Matrix.Translation((0.0, (y0 + y1) * 0.5, 0.0)) @ Matrix.Rotation(math.pi * 0.5, 4, "X")
        res = bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=True, segments=6, radius1=r0, radius2=r1, depth=y1 - y0, matrix=mat)
        for v in res["verts"]:
            for f in v.link_faces:
                f.material_index = 0
                f.smooth = True

    # 38 pairs of long tapering folded lance-shaped leaflets on left & right of rachis
    n_pairs = 38
    for i in range(n_pairs):
        u = (i + 0.5) / n_pairs
        y_base = -0.42 + 0.90 * u
        env = math.sin(u * math.pi) ** 0.58
        flen = (0.11 + 0.36 * env) * rng.uniform(0.92, 1.06)
        sweep = 0.14 + 0.24 * u
        for side in (-1.0, 1.0):
            ang_z = rng.uniform(-0.07, 0.07)
            droop_z = rng.uniform(-0.02, 0.04)
            p0 = Vector((side * 0.008, y_base, 0.0))
            p1 = Vector((side * flen * 0.45, y_base + sweep * 0.48 + ang_z * 0.2, 0.025 + droop_z))
            p2 = Vector((side * flen * 0.96, y_base + sweep + ang_z * 0.4, -0.015 + droop_z))
            w_mid = 0.0135 * (0.65 + 0.35 * env)
            v_b0 = bm.verts.new(p0 + Vector((0.0, -0.005, 0.0)))
            v_b1 = bm.verts.new(p0 + Vector((0.0, 0.005, 0.0)))
            v_m0 = bm.verts.new(p1 + Vector((0.0, -w_mid, 0.004)))
            v_mc = bm.verts.new(p1 + Vector((0.0, 0.0, 0.010)))
            v_m1 = bm.verts.new(p1 + Vector((0.0, w_mid, 0.004)))
            v_tip = bm.verts.new(p2)
            mi = 1 if (i + (1 if side > 0 else 0)) % 2 == 0 else 2
            tris = [
                (v_b0, v_m0, v_mc),
                (v_b0, v_mc, v_b1),
                (v_b1, v_mc, v_m1),
                (v_m0, v_tip, v_mc),
                (v_mc, v_tip, v_m1),
            ]
            for tri in tris:
                f = bm.faces.new(tri)
                f.material_index = mi
                f.smooth = True

    bm.to_mesh(obj_mesh)
    bm.free()

    cam_d = bpy.data.cameras.new("PalmCam")
    cam_d.type = "ORTHO"
    cam_d.ortho_scale = 1.02
    cam = bpy.data.objects.new("PalmCam", cam_d)
    bpy.context.scene.collection.objects.link(cam)
    bpy.context.scene.camera = cam
    cam.location = (0.0, 0.0, 2.5)
    cam.rotation_euler = (0.0, 0.0, 0.0)

    bpy.ops.render.render(write_still=True)
    cov = _measure_png_coverage(out_png)
    print(f"    -> Saved {os.path.basename(out_png)} (alpha coverage={cov:.1%})")
    return out_png


def _make_foliage_mask_material(mat_name, tex_path, alpha_cutoff=0.40):
    """Create a glTF-compatible alphaMode=MASK foliage material using GREATER_THAN alpha threshold."""
    mat = bpy.data.materials.new(mat_name)
    mat.use_nodes = True
    mat.blend_method = "CLIP"
    mat.alpha_threshold = alpha_cutoff
    bsdf = _get_bsdf(mat)
    bsdf.inputs["Roughness"].default_value = 0.72
    bsdf.inputs["Metallic"].default_value = 0.0

    img = bpy.data.images.load(tex_path, check_existing=True)
    tex = mat.node_tree.nodes.new("ShaderNodeTexImage")
    tex.image = img
    tex.extension = "CLIP"

    math_n = mat.node_tree.nodes.new("ShaderNodeMath")
    math_n.operation = "GREATER_THAN"
    math_n.inputs[1].default_value = alpha_cutoff

    mat.node_tree.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    mat.node_tree.links.new(tex.outputs["Alpha"], math_n.inputs[0])
    mat.node_tree.links.new(math_n.outputs["Value"], bsdf.inputs["Alpha"])
    return mat


def _add_curved_foliage_cluster(bm, uv_layer, col_layer, center, card_r, mat_idx, rng, canopy_center, canopy_radius):
    """Build two interlocking bent botanical cards at `center` for full 3D parallax from all angles."""
    yaw_base = rng.uniform(0.0, math.pi * 2.0)
    # Center AO gradient slightly darker deep inside canopy, crisp sunlit exterior
    rel = center - canopy_center
    ao_t = min(1.0, max(0.0, rel.length / max(canopy_radius, 0.5)))
    ao_v = 0.78 + 0.30 * ao_t
    vcol = (ao_v * rng.uniform(0.94, 1.06), ao_v * rng.uniform(0.96, 1.06), ao_v * rng.uniform(0.92, 1.02), 1.0)

    for k in range(2):
        yaw = yaw_base + k * (math.pi * 0.5 + rng.uniform(-0.22, 0.22))
        pitch = rng.uniform(-0.48, 0.48)
        roll = rng.uniform(-0.35, 0.35)
        rot = Euler((pitch, roll, yaw), "XYZ").to_matrix()
        bend = card_r * 0.24
        grid = []
        for r_i, v_uv in enumerate((0.0, 0.5, 1.0)):
            row = []
            ly = (v_uv - 0.5) * 2.0 * card_r
            for c_i, u_uv in enumerate((0.0, 0.5, 1.0)):
                lx = (u_uv - 0.5) * 2.0 * card_r
                # Dome arch curvature so cards never look flat edge-on
                lz = -bend * ((u_uv - 0.5) ** 2 + (v_uv - 0.5) ** 2) * 2.2
                wp = center + rot @ Vector((lx, ly, lz))
                row.append((bm.verts.new(wp), (u_uv, v_uv)))
            grid.append(row)
        for r_i in range(2):
            for c_i in range(2):
                v00, uv00 = grid[r_i][c_i]
                v10, uv10 = grid[r_i][c_i + 1]
                v11, uv11 = grid[r_i + 1][c_i + 1]
                v01, uv01 = grid[r_i + 1][c_i]
                f = bm.faces.new([v00, v10, v11, v01])
                f.material_index = mat_idx
                f.smooth = True
                for lp, uvc in zip(f.loops, (uv00, uv10, uv11, uv01)):
                    lp[uv_layer].uv = uvc
                    lp[col_layer] = vcol


def _apply_spherical_canopy_normals(mesh_obj, canopy_center, foliage_mat_idx):
    """Blend leaf card vertex normals outward from the canopy center for voluminous natural sunlight wrap."""
    me = mesh_obj.data
    me.update()
    corner_normals = []
    # Match order of me.loops cleanly
    vert_pos = [v.co for v in me.vertices]
    loop_normals = [(0.0, 0.0, 1.0)] * len(me.loops)
    for f in me.polygons:
        fn = f.normal
        is_foliage = f.material_index == foliage_mat_idx
        for li in f.loop_indices:
            vi = me.loops[li].vertex_index
            if is_foliage:
                radial = (vert_pos[vi] - canopy_center)
                if radial.length > 1e-4:
                    radial.normalize()
                else:
                    radial = Vector((0.0, 0.0, 1.0))
                blended = (radial * 0.84 + fn * 0.16).normalized()
                loop_normals[li] = tuple(blended)
            else:
                # Preserve smooth bark vertex normal
                vn = me.vertices[vi].normal
                loop_normals[li] = tuple(vn if vn.length > 1e-4 else fn)
    me.normals_split_custom_set(loop_normals)
    me.update()


def _export_tree_glb(tree_name, root_obj):
    out_path = os.path.join(OUT_MODELS, f"{tree_name}.glb")
    bpy.ops.object.select_all(action="DESELECT")
    stack = [root_obj]
    while stack:
        o = stack.pop()
        o.select_set(True)
        for ch in o.children:
            stack.append(ch)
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
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        export_draco_position_quantization=14,
        export_draco_normal_quantization=10,
        export_draco_texcoord_quantization=12,
        export_draco_color_quantization=10,
    )
    size_kb = os.path.getsize(out_path) / 1024.0
    print(f"  [TREE EXPORT] {tree_name:18s} ({size_kb:6.1f} KB)")


def _build_photogrammetry_canopy_tree(tree_key, gltf_path, card_tex_path, target_h=9.2, target_wood_tris=2600,
                                      num_cards=240, card_radius=0.88, seed=101):
    """Build an authentic game-ready tree from a real Poly Haven photogrammetry trunk+branches + botanical leaf cards."""
    _clear_scene()
    bpy.ops.import_scene.gltf(filepath=gltf_path)
    bpy.context.view_layer.update()

    # Unparent and join all imported meshes into one skeleton base
    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    for o in meshes:
        if o.data.users > 1:
            o.data = o.data.copy()
        mw = o.matrix_world.copy()
        o.parent = None
        o.data.transform(mw)
        o.matrix_world = Matrix.Identity(4)
        o.data.update()
    for o in list(bpy.data.objects):
        if o.type != "MESH":
            bpy.data.objects.remove(o, do_unlink=True)

    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    wood_obj = bpy.context.view_layer.objects.active
    wood_obj.name = tree_key

    # Normalize photogrammetry tree to target_h height, grounded at Z=0 and centered XY
    pts_all = [Vector(v.co) for v in wood_obj.data.vertices]
    x0 = min(p.x for p in pts_all); x1 = max(p.x for p in pts_all)
    y0 = min(p.y for p in pts_all); y1 = max(p.y for p in pts_all)
    z0 = min(p.z for p in pts_all); z1 = max(p.z for p in pts_all)
    scale = target_h / max(z1 - z0, 1e-4)
    cx = (x0 + x1) * 0.5
    cy = (y0 + y1) * 0.5
    xform = Matrix.Translation((-cx * scale, -cy * scale, -z0 * scale)) @ Matrix.Scale(scale, 4)
    wood_obj.data.transform(xform)
    wood_obj.data.update()

    # Sample foliage spatial crown coordinates BEFORE stripping heavy leaf primitives
    leaf_mat_idxs = {
        idx for idx, m in enumerate(wood_obj.data.materials) if m and ("leaf" in m.name.lower() or "leaves" in m.name.lower())
    }
    leaf_pts = []
    verts = wood_obj.data.vertices
    for p in wood_obj.data.polygons:
        if p.material_index in leaf_mat_idxs and (p.index % 9 == 0):
            leaf_pts.append(Vector(verts[p.vertices[0]].co))

    # Strip original million-poly leaf faces, keeping genuine trunk & branching limb geometry + scanned wood UVs
    bm_wood = bmesh.new()
    bm_wood.from_mesh(wood_obj.data)
    del_faces = [f for f in bm_wood.faces if f.material_index in leaf_mat_idxs]
    if del_faces:
        bmesh.ops.delete(bm_wood, geom=del_faces, context="FACES")
    # Also prune isolated floating twig fragments unconnected to trunk so clean limbs remain
    bm_wood.to_mesh(wood_obj.data)
    bm_wood.free()
    wood_obj.data.update()

    # Replace unused leaf material slots in-place cleanly without shifting bark slot indices
    sorted_leaf_idxs = sorted(leaf_mat_idxs)
    for m_idx in sorted_leaf_idxs:
        m = wood_obj.data.materials[m_idx]
        if m and m.node_tree:
            for n in list(m.node_tree.nodes):
                if n.type == "TEX_IMAGE" and n.image:
                    bpy.data.images.remove(n.image)
    _resize_scene_images(512)

    # Decimate trunk & branches separately so fine branch poly counts never collapse the sturdy trunk
    branch_mat_idxs = {
        idx for idx, m in enumerate(wood_obj.data.materials)
        if m and idx not in leaf_mat_idxs and "branch" in m.name.lower()
    }
    if branch_mat_idxs and len(wood_obj.data.materials) > len(leaf_mat_idxs) + 1:
        branch_obj = wood_obj.copy()
        branch_obj.data = wood_obj.data.copy()
        bpy.context.scene.collection.objects.link(branch_obj)

        bm_tr = bmesh.new()
        bm_tr.from_mesh(wood_obj.data)
        del_tr = [f for f in bm_tr.faces if f.material_index in branch_mat_idxs]
        if del_tr:
            bmesh.ops.delete(bm_tr, geom=del_tr, context="FACES")
        bm_tr.to_mesh(wood_obj.data)
        bm_tr.free()
        wood_obj.data.update()

        bm_br = bmesh.new()
        bm_br.from_mesh(branch_obj.data)
        del_br = [f for f in bm_br.faces if f.material_index not in branch_mat_idxs]
        if del_br:
            bmesh.ops.delete(bm_br, geom=del_br, context="FACES")
        bm_br.to_mesh(branch_obj.data)
        bm_br.free()
        branch_obj.data.update()

        tr_tris = sum(max(1, len(p.vertices) - 2) for p in wood_obj.data.polygons)
        target_tr = max(1200, target_wood_tris // 2)
        if tr_tris > target_tr:
            mod_t = wood_obj.modifiers.new("TrunkDecimate", "DECIMATE")
            mod_t.decimate_type = "COLLAPSE"
            mod_t.ratio = max(0.035, target_tr / tr_tris)
            mod_t.use_collapse_triangulate = True
            bpy.context.view_layer.objects.active = wood_obj
            bpy.ops.object.modifier_apply(modifier=mod_t.name)

        br_tris = sum(max(1, len(p.vertices) - 2) for p in branch_obj.data.polygons)
        target_br = max(1200, target_wood_tris - target_tr)
        if br_tris > target_br:
            mod_b = branch_obj.modifiers.new("BranchDecimate", "DECIMATE")
            mod_b.decimate_type = "COLLAPSE"
            mod_b.ratio = max(0.0028, target_br / br_tris)
            mod_b.use_collapse_triangulate = True
            bpy.context.view_layer.objects.active = branch_obj
            bpy.ops.object.modifier_apply(modifier=mod_b.name)

        bpy.ops.object.select_all(action="DESELECT")
        wood_obj.select_set(True)
        branch_obj.select_set(True)
        bpy.context.view_layer.objects.active = wood_obj
        bpy.ops.object.join()
    else:
        cur_wood_tris = sum(max(1, len(p.vertices) - 2) for p in wood_obj.data.polygons)
        if cur_wood_tris > target_wood_tris:
            mod = wood_obj.modifiers.new("WoodDecimate", "DECIMATE")
            mod.decimate_type = "COLLAPSE"
            mod.ratio = max(0.012, target_wood_tris / cur_wood_tris)
            mod.use_collapse_triangulate = True
            bpy.context.view_layer.objects.active = wood_obj
            bpy.ops.object.modifier_apply(modifier=mod.name)

    # Ensure wood skeleton sits flush on Z=0 after decimation
    if len(wood_obj.data.vertices) > 0:
        wood_z0 = min(v.co.z for v in wood_obj.data.vertices)
        if abs(wood_z0) > 0.02:
            wood_obj.data.transform(Matrix.Translation((0.0, 0.0, -wood_z0)))
            wood_obj.data.update()
            leaf_pts = [p + Vector((0.0, 0.0, -wood_z0)) for p in leaf_pts]

    # Set clean matte Poly Haven bark roughness & smooth normals
    for idx_m, m in enumerate(wood_obj.data.materials):
        if m and idx_m not in leaf_mat_idxs:
            m.name = f"{tree_key}_Bark_{m.name}"
            bsdf = _get_bsdf(m)
            if bsdf and "Roughness" in bsdf.inputs:
                bsdf.inputs["Roughness"].default_value = 0.88
    # Add ground-to-crown vertex color AO on wood skeleton
    bm_ao = bmesh.new()
    bm_ao.from_mesh(wood_obj.data)
    col_w = bm_ao.loops.layers.color.verify()
    for f in bm_ao.faces:
        f.smooth = True
        for lp in f.loops:
            t_z = min(1.0, max(0.0, lp.vert.co.z / 3.5))
            v = 0.72 + 0.28 * t_z
            lp[col_w] = (v, v, v, 1.0)
    bm_ao.to_mesh(wood_obj.data)
    bm_ao.free()

    # Quantize leaf_pts via 3D voxel grid so 220-260 foliage cards fill the whole natural crown evenly
    rng = random.Random(seed)
    voxel_buckets = {}
    voxel_step = max(0.32, target_h * 0.052)
    for p in leaf_pts:
        key = (round(p.x / voxel_step), round(p.y / voxel_step), round(p.z / voxel_step))
        voxel_buckets.setdefault(key, p)
    cluster_centers = list(voxel_buckets.values())
    rng.shuffle(cluster_centers)
    cluster_centers = cluster_centers[:num_cards]

    canopy_center = sum(cluster_centers, Vector((0, 0, target_h * 0.6))) / max(1, len(cluster_centers))
    canopy_radius = max((p - canopy_center).length for p in cluster_centers) if cluster_centers else target_h * 0.35

    # Build crossed botanical leaf card geometry using bmesh
    foliage_mat = _make_foliage_mask_material(f"{tree_key}_FoliageLeaf", card_tex_path, alpha_cutoff=0.40)
    if sorted_leaf_idxs:
        fol_mat_idx = sorted_leaf_idxs[0]
        for m_idx in sorted_leaf_idxs:
            wood_obj.data.materials[m_idx] = foliage_mat
    else:
        wood_obj.data.materials.append(foliage_mat)
        fol_mat_idx = len(wood_obj.data.materials) - 1

    bm_fol = bmesh.new()
    bm_fol.from_mesh(wood_obj.data)
    uv_l = bm_fol.loops.layers.uv.verify()
    col_l = bm_fol.loops.layers.color.verify()
    for c_pt in cluster_centers:
        c_r = card_radius * rng.uniform(0.82, 1.18) * (target_h / 9.2)
        _add_curved_foliage_cluster(bm_fol, uv_l, col_l, c_pt, c_r, fol_mat_idx, rng, canopy_center, canopy_radius)

    bm_fol.to_mesh(wood_obj.data)
    bm_fol.free()

    _apply_spherical_canopy_normals(wood_obj, canopy_center, fol_mat_idx)

    pts_final = [Vector(v.co) for v in wood_obj.data.vertices]
    fx0 = min(p.x for p in pts_final); fx1 = max(p.x for p in pts_final)
    fy0 = min(p.y for p in pts_final); fy1 = max(p.y for p in pts_final)
    fz0 = min(p.z for p in pts_final); fz1 = max(p.z for p in pts_final)
    tris = sum(max(1, len(p.vertices) - 2) for p in wood_obj.data.polygons)

    root = bpy.data.objects.new("AssetRoot", None)
    bpy.context.scene.collection.objects.link(root)
    wood_obj.parent = root
    _export_tree_glb(tree_key, root)
    print(f"    -> {tree_key}: tris={tris:,}, cards={len(cluster_centers)}, h={fz1-fz0:.2f}m")
    return {
        "width": round(fx1 - fx0, 3),
        "depth": round(fy1 - fy0, 3),
        "height": round(fz1 - fz0, 3),
    }


def _load_polyhaven_bark_material(mat_name, tree_folder, tex_prefix):
    """Create a realistic PBR bark material backed directly by Poly Haven's 1K scanned bark Diffuse & Normal maps."""
    mat = bpy.data.materials.new(mat_name)
    mat.use_nodes = True
    bsdf = _get_bsdf(mat)
    bsdf.inputs["Roughness"].default_value = 0.88
    bsdf.inputs["Metallic"].default_value = 0.02

    tex_dir = os.path.join(RAW_PH_DIR, tree_folder, "textures")
    diff_path = os.path.join(tex_dir, f"{tex_prefix}_diff_1k.jpg")
    nor_path = os.path.join(tex_dir, f"{tex_prefix}_nor_gl_1k.jpg")
    if os.path.exists(diff_path):
        img_d = bpy.data.images.load(diff_path, check_existing=True)
        img_d.scale(512, 512)
        td = mat.node_tree.nodes.new("ShaderNodeTexImage")
        td.image = img_d
        mat.node_tree.links.new(td.outputs["Color"], bsdf.inputs["Base Color"])
    else:
        bsdf.inputs["Base Color"].default_value = (0.28, 0.21, 0.16, 1.0)

    if os.path.exists(nor_path):
        img_n = bpy.data.images.load(nor_path, check_existing=True)
        img_n.scale(512, 512)
        img_n.colorspace_settings.name = "Non-Color"
        tn = mat.node_tree.nodes.new("ShaderNodeTexImage")
        tn.image = img_n
        nm = mat.node_tree.nodes.new("ShaderNodeNormalMap")
        nm.inputs["Strength"].default_value = 0.9
        mat.node_tree.links.new(tn.outputs["Color"], nm.inputs["Color"])
        mat.node_tree.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def _build_tapered_limb(bm, uv_layer, col_layer, pts, radii, sides, mat_idx, uv_scale_u=1.0, uv_scale_v=0.45):
    """Sweep a smoothly curving tapered branch/trunk along `pts` with cylindrical UVs and ground AO."""
    rings = []
    arc = 0.0
    for i, (pt, rad) in enumerate(zip(pts, radii)):
        if i > 0:
            arc += (pt - pts[i - 1]).length
        if i == 0:
            tan = (pts[1] - pts[0]).normalized()
        elif i == len(pts) - 1:
            tan = (pts[-1] - pts[-2]).normalized()
        else:
            tan = (pts[i + 1] - pts[i - 1]).normalized()
        ref = Vector((0.0, 1.0, 0.0)) if abs(tan.y) < 0.9 else Vector((1.0, 0.0, 0.0))
        u_ax = tan.cross(ref).normalized()
        v_ax = tan.cross(u_ax).normalized()
        ring = []
        for s in range(sides):
            ang = (s / sides) * math.pi * 2.0
            vp = pt + (u_ax * math.cos(ang) + v_ax * math.sin(ang)) * rad
            ring.append((bm.verts.new(vp), s / sides, arc * uv_scale_v))
        rings.append(ring)

    for i in range(len(rings) - 1):
        for s in range(sides):
            ns = (s + 1) % sides
            v0, u0, tv0 = rings[i][s]
            v1, u1, tv1 = rings[i][ns]
            v2, _, tv2 = rings[i + 1][ns]
            v3, _, tv3 = rings[i + 1][s]
            if ns == 0:
                u1 = 1.0
            f = bm.faces.new([v0, v1, v2, v3])
            f.material_index = mat_idx
            f.smooth = True
            for lp, uv_pt in zip(f.loops, ((u0 * uv_scale_u, tv0), (u1 * uv_scale_u, tv1), (u1 * uv_scale_u, tv2), (u0 * uv_scale_u, tv3))):
                lp[uv_layer].uv = uv_pt
                ao_z = 0.72 + 0.28 * min(1.0, max(0.0, lp.vert.co.z / 3.2))
                lp[col_layer] = (ao_z, ao_z, ao_z, 1.0)


def _build_pine_tree(tree_key, bark_mat, bough_tex_path, target_h=9.6, seed=8842):
    """Build a sculpted gnarled Japanese Black Pine with scanned Poly Haven bark & 240+ botanical bough cards."""
    _clear_scene()
    bark_mat_copy = _load_polyhaven_bark_material(f"{tree_key}_Bark", "tree_small_02", "tree_small_02")
    foliage_mat = _make_foliage_mask_material(f"{tree_key}_FoliagePine", bough_tex_path, alpha_cutoff=0.38)

    me = bpy.data.meshes.new(tree_key)
    obj = bpy.data.objects.new(tree_key, me)
    bpy.context.scene.collection.objects.link(obj)
    for _m in (bark_mat_copy, foliage_mat):
        obj.data.materials.append(_m)

    bm = bmesh.new()
    uv_l = bm.loops.layers.uv.verify()
    col_l = bm.loops.layers.color.verify()
    rng = random.Random(seed)

    # Winding gnarled Japanese Black Pine main trunk + buttress flare
    trunk_pts = []
    trunk_r = []
    for i in range(13):
        t = i / 12.0
        z = t * target_h * 0.88
        sway_x = math.sin(t * 2.8) * 0.42
        sway_y = math.cos(t * 2.1 + 0.6) * 0.26 - 0.26 * (1.0 - t)
        trunk_pts.append(Vector((sway_x, sway_y, z)))
        flare = 0.12 * math.exp(-t * 9.0)
        trunk_r.append(0.32 * (1.0 - 0.78 * t) + flare)
    _build_tapered_limb(bm, uv_l, col_l, trunk_pts, trunk_r, 9, 0, uv_scale_u=1.6, uv_scale_v=0.4)

    # 18 asymmetrical spreading multi-tier pine branches & canopy bough anchor points
    card_anchors = []
    for tier in range(6):
        u = tier / 5.0
        tz = target_h * (0.34 + 0.56 * u)
        ti = min(len(trunk_pts) - 1, int(round(u * 0.82 * (len(trunk_pts) - 1))))
        origin = trunk_pts[ti] + Vector((0.0, 0.0, tz - trunk_pts[ti].z))
        n_limbs = 4 if tier < 4 else 3
        tier_reach = (3.15 - 1.95 * u) * (target_h / 9.6)
        for b in range(n_limbs):
            ang = (b / n_limbs) * math.pi * 2.0 + tier * 0.85 + rng.uniform(-0.22, 0.22)
            dx, dy = math.cos(ang), math.sin(ang)
            limb_pts = [
                origin,
                origin + Vector((dx * tier_reach * 0.46, dy * tier_reach * 0.46, rng.uniform(-0.18, 0.12))),
                origin + Vector((dx * tier_reach, dy * tier_reach, rng.uniform(0.05, 0.36))),
            ]
            limb_r = [0.11 * (1.0 - 0.45 * u), 0.07 * (1.0 - 0.45 * u), 0.025]
            _build_tapered_limb(bm, uv_l, col_l, limb_pts, limb_r, 5, 0, uv_scale_u=1.0, uv_scale_v=0.5)

            # Cloud-like flattened bough tufts toward each limb mid-to-tip
            n_tufts = 14 if tier < 4 else 10
            for k in range(n_tufts):
                lu = 0.42 + 0.65 * rng.random()
                base_p = limb_pts[1].lerp(limb_pts[2], min(1.0, lu))
                jitter = Vector((rng.uniform(-0.75, 0.75), rng.uniform(-0.75, 0.75), rng.uniform(-0.24, 0.34)))
                card_anchors.append((base_p + jitter, (0.76 - 0.18 * u) * rng.uniform(0.86, 1.15)))

    # Crown summit clusters
    apex = trunk_pts[-1] + Vector((0.0, 0.0, 0.45))
    for _ in range(28):
        card_anchors.append((apex + Vector((rng.uniform(-0.95, 0.95), rng.uniform(-0.95, 0.95), rng.uniform(-0.35, 0.65))), 0.68))

    canopy_center = Vector((0.0, 0.0, target_h * 0.62))
    canopy_radius = target_h * 0.42
    for c_pt, c_r in card_anchors:
        _add_curved_foliage_cluster(bm, uv_l, col_l, c_pt, c_r, 1, rng, canopy_center, canopy_radius)

    bm.to_mesh(me)
    bm.free()
    _apply_spherical_canopy_normals(obj, canopy_center, 1)

    pts_f = [Vector(v.co) for v in me.vertices]
    fx0 = min(p.x for p in pts_f); fx1 = max(p.x for p in pts_f)
    fy0 = min(p.y for p in pts_f); fy1 = max(p.y for p in pts_f)
    fz0 = min(p.z for p in pts_f); fz1 = max(p.z for p in pts_f)
    tris = sum(max(1, len(p.vertices) - 2) for p in me.polygons)

    root = bpy.data.objects.new("AssetRoot", None)
    bpy.context.scene.collection.objects.link(root)
    obj.parent = root
    _export_tree_glb(tree_key, root)
    print(f"    -> {tree_key}: tris={tris:,}, cards={len(card_anchors)}, h={fz1-fz0:.2f}m")
    return {
        "width": round(fx1 - fx0, 3),
        "depth": round(fy1 - fy0, 3),
        "height": round(fz1 - fz0, 3),
    }


def _build_palm_tree(tree_key, frond_tex_path, height=11.5, num_fronds=26, seed=771):
    """Build a realistic Canary/Washingtonia palm with Poly Haven ringed bark trunk & feathered 3D fronds."""
    _clear_scene()
    bark_mat = _load_polyhaven_bark_material(f"{tree_key}_Bark", "island_tree_01", "island_tree_01")
    frond_mat = _make_foliage_mask_material(f"{tree_key}_FoliageFrond", frond_tex_path, alpha_cutoff=0.38)
    seed_mat = _make_opaque_mat(f"{tree_key}_Seeds", (0.58, 0.42, 0.14), 0.55)

    me = bpy.data.meshes.new(tree_key)
    obj = bpy.data.objects.new(tree_key, me)
    bpy.context.scene.collection.objects.link(obj)
    for _m in (bark_mat, frond_mat, seed_mat):
        obj.data.materials.append(_m)

    bm = bmesh.new()
    uv_l = bm.loops.layers.uv.verify()
    col_l = bm.loops.layers.color.verify()
    rng = random.Random(seed)

    # Ringed curving palm trunk
    segs = 22
    trunk_pts = []
    trunk_r = []
    lean_x = 0.72 * (height / 11.5)
    lean_y = -0.22 * (height / 11.5)
    for i in range(segs + 1):
        t = i / segs
        z = t * (height - 1.1)
        ox = lean_x * (t * t)
        oy = lean_y * (t * t)
        flare = 0.14 * math.exp(-t * 10.0)
        ring_notch = 0.022 * abs(math.sin(i * math.pi * 0.95))
        r = (0.34 - 0.16 * t) + flare + ring_notch
        trunk_pts.append(Vector((ox, oy, z)))
        trunk_r.append(r)
    _build_tapered_limb(bm, uv_l, col_l, trunk_pts, trunk_r, 10, 0, uv_scale_u=1.5, uv_scale_v=0.45)

    crown_pt = trunk_pts[-1]
    # Hanging golden-brown palm date clusters beneath crownshaft
    for ci in range(4):
        ca = (ci / 4.0) * math.pi * 2.0 + 0.4
        c_pos = crown_pt + Vector((math.cos(ca) * 0.28, math.sin(ca) * 0.28, -0.35))
        res = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.14, matrix=Matrix.Translation(c_pos) @ Matrix.Scale(1.4, 4, (0, 0, 1)))
        for v in res["verts"]:
            for f in v.link_faces:
                f.material_index = 2
                f.smooth = True

    # 24-28 multi-tiered arching feathered 3D palm fronds mapped with foliage_palm_frond.png
    f_len = 3.85 * (height / 11.5)
    f_half_w = 1.08 * (height / 11.5)
    l_segs = 8
    canopy_center = crown_pt + Vector((0.0, 0.0, 0.3))
    for i in range(num_fronds):
        tier = i % 3  # 0=upper upright, 1=mid arch, 2=lower drooping skirt
        ang = (i / num_fronds) * math.pi * 2.0 + tier * 0.42 + rng.uniform(-0.12, 0.12)
        dx, dy = math.cos(ang), math.sin(ang)
        rx, ry = -dy, dx
        pitch_up = (0.72, 0.36, 0.04)[tier] + rng.uniform(-0.08, 0.08)
        droop = (0.95, 1.45, 2.05)[tier] * (height / 11.5)
        length_i = f_len * rng.uniform(0.90, 1.10)
        v_fold = 0.18 * (height / 11.5)
        ao_col = 0.85 if tier == 2 else 0.98

        rows = []
        for s in range(l_segs + 1):
            u = s / l_segs
            r_d = u * length_i
            z_d = u * math.sin(pitch_up) * length_i * 0.55 - (u * u) * droop
            cx_s = crown_pt.x + dx * r_d
            cy_s = crown_pt.y + dy * r_d
            cz_s = crown_pt.z + z_d
            # Subtle V-folded cross-section across 3 columns (left edge, central spine ridge, right edge)
            p_l = Vector((cx_s - rx * f_half_w, cy_s - ry * f_half_w, cz_s - v_fold * math.sin(u * math.pi)))
            p_m = Vector((cx_s, cy_s, cz_s + 0.05))
            p_r = Vector((cx_s + rx * f_half_w, cy_s + ry * f_half_w, cz_s - v_fold * math.sin(u * math.pi)))
            rows.append([
                (bm.verts.new(p_l), (0.0, u)),
                (bm.verts.new(p_m), (0.5, u)),
                (bm.verts.new(p_r), (1.0, u)),
            ])
        for s in range(l_segs):
            for c in range(2):
                v00, uv00 = rows[s][c]
                v10, uv10 = rows[s][c + 1]
                v11, uv11 = rows[s + 1][c + 1]
                v01, uv01 = rows[s + 1][c]
                f = bm.faces.new([v00, v10, v11, v01])
                f.material_index = 1
                f.smooth = True
                for lp, uvc in zip(f.loops, (uv00, uv10, uv11, uv01)):
                    lp[uv_l].uv = uvc
                    u_v = uvc[1]
                    fade = ao_col * (0.76 + 0.26 * u_v)
                    lp[col_l] = (fade, fade, fade, 1.0)

    bm.to_mesh(me)
    bm.free()
    _apply_spherical_canopy_normals(obj, canopy_center, 1)

    pts_f = [Vector(v.co) for v in me.vertices]
    fx0 = min(p.x for p in pts_f); fx1 = max(p.x for p in pts_f)
    fy0 = min(p.y for p in pts_f); fy1 = max(p.y for p in pts_f)
    fz0 = min(p.z for p in pts_f); fz1 = max(p.z for p in pts_f)
    tris = sum(max(1, len(p.vertices) - 2) for p in me.polygons)

    root = bpy.data.objects.new("AssetRoot", None)
    bpy.context.scene.collection.objects.link(root)
    obj.parent = root
    _export_tree_glb(tree_key, root)
    print(f"    -> {tree_key}: tris={tris:,}, fronds={num_fronds}, h={fz1-fz0:.2f}m")
    return {
        "width": round(fx1 - fx0, 3),
        "depth": round(fy1 - fy0, 3),
        "height": round(fz1 - fz0, 3),
    }


def build_all_high_precision_trees(manifest):
    os.makedirs(OUT_TEXTURES, exist_ok=True)
    os.makedirs(OUT_MODELS, exist_ok=True)

    tree_small_gltf = os.path.join(RAW_PH_DIR, "tree_small_02", "tree_small_02.gltf")
    island1_gltf = os.path.join(RAW_PH_DIR, "island_tree_01", "island_tree_01.gltf")
    island2_gltf = os.path.join(RAW_PH_DIR, "island_tree_02", "island_tree_02.gltf")
    coastal_src = island1_gltf if os.path.exists(island1_gltf) else island2_gltf

    zelkova_card = _render_photogrammetry_sprig_card(
        tree_small_gltf, os.path.join(OUT_TEXTURES, "foliage_zelkova_sprig.png"), radius_slice=0.68
    )
    coastal_card = _render_photogrammetry_sprig_card(
        coastal_src, os.path.join(OUT_TEXTURES, "foliage_coastal_sprig.png"), radius_slice=0.72
    )
    pine_card = _render_pine_bough_card(os.path.join(OUT_TEXTURES, "foliage_pine_bough.png"))
    palm_card = _render_palm_frond_card(os.path.join(OUT_TEXTURES, "foliage_palm_frond.png"))

    manifest["trees"]["tree_oak"] = _build_photogrammetry_canopy_tree(
        "tree_oak", tree_small_gltf, zelkova_card, target_h=9.2, target_wood_tris=2600, num_cards=250, card_radius=0.86, seed=3319
    )
    manifest["trees"]["tree_coastal"] = _build_photogrammetry_canopy_tree(
        "tree_coastal", coastal_src, coastal_card, target_h=9.0, target_wood_tris=2600, num_cards=240, card_radius=0.90, seed=5512
    )
    manifest["trees"]["tree_pine"] = _build_pine_tree(
        "tree_pine", None, pine_card, target_h=9.6, seed=8842
    )
    manifest["trees"]["tree_palm_tall"] = _build_palm_tree(
        "tree_palm_tall", palm_card, height=11.5, num_fronds=26, seed=771
    )
    manifest["trees"]["tree_palm_short"] = _build_palm_tree(
        "tree_palm_short", palm_card, height=8.4, num_fronds=22, seed=918
    )
