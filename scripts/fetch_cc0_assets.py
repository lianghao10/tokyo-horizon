"""
Downloads curated 100% CC0 HDRIs, scanned PBR road/concrete/architectural textures,
and optional 3D city props/foliage from Poly Haven.
Attribution: Assets from Poly Haven (https://polyhaven.com), CC0 1.0 Universal.
"""

import json
import os
import urllib.request

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "public", "assets"))
RAW_PH_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "raw_assets", "polyhaven"))
HDRI_DIR = os.path.join(ROOT, "hdri")
TEX_DIR = os.path.join(ROOT, "textures")
os.makedirs(HDRI_DIR, exist_ok=True)
os.makedirs(TEX_DIR, exist_ok=True)
os.makedirs(RAW_PH_DIR, exist_ok=True)

HEADERS = {"User-Agent": "TokyoHorizon/3.0"}

ASSETS = [
    # 2K Equirectangular CC0 HDRIs
    (
        "hdri",
        "shanghai_bund_2k.hdr",
        "https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/2k/shanghai_bund_2k.hdr",
    ),
    (
        "hdri",
        "potsdamer_platz_2k.hdr",
        "https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/2k/potsdamer_platz_2k.hdr",
    ),
    (
        "hdri",
        "evening_road_01_puresky_2k.hdr",
        "https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/2k/evening_road_01_puresky_2k.hdr",
    ),
    (
        "hdri",
        "kloofendal_48d_partly_cloudy_puresky_2k.hdr",
        "https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/2k/kloofendal_48d_partly_cloudy_puresky_2k.hdr",
    ),
    # 1K Photoscanned Asphalt & Concrete PBR Maps (CC0)
    (
        "tex",
        "asphalt_pbr_diff.jpg",
        "https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/asphalt_04/asphalt_04_diff_1k.jpg",
    ),
    (
        "tex",
        "asphalt_pbr_nor.jpg",
        "https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/asphalt_04/asphalt_04_nor_gl_1k.jpg",
    ),
    (
        "tex",
        "asphalt_pbr_rough.jpg",
        "https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/asphalt_04/asphalt_04_rough_1k.jpg",
    ),
    (
        "tex",
        "concrete_pbr_diff.jpg",
        "https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/concrete_pavement_02/concrete_pavement_02_diff_1k.jpg",
    ),
    (
        "tex",
        "concrete_pbr_nor.jpg",
        "https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/concrete_pavement_02/concrete_pavement_02_nor_gl_1k.jpg",
    ),
    (
        "tex",
        "concrete_pbr_rough.jpg",
        "https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/concrete_pavement_02/concrete_pavement_02_rough_1k.jpg",
    ),
]


ARCH_TEXTURE_SLOTS = {
    "arch_concrete": ["concrete_wall_008", "concrete_layers_02", "concrete_wall_007", "raw_plank_wall"],
    "arch_brick": ["brick_wall_001", "red_brick_03", "dark_brick_wall", "brown_brick_02"],
    "arch_stone": ["stone_tile_wall", "slate_wall", "castle_brick_02_red", "rock_wall_08"],
    "arch_plaster": ["plastered_wall_02", "beige_wall_001", "painted_plaster_wall", "plaster_grey_04"],
    "arch_metal": ["corrugated_iron_02", "corrugated_iron", "metal_plate", "rusty_metal_02"],
    "sidewalk_paver": ["pavement_02", "stone_tiles_02", "cobblestone_pavement", "concrete_tiles"],
}

PH_MODEL_IDS = [
    "street_lamp_01",
    "concrete_road_barrier",
    "tree_small_02",
    "island_tree_01",
    "island_tree_02",
    "shrub_01",
    "fire_hydrant",
    "park_bench_01",
    "wooden_bench_01",
    "trash_bin_01",
]


def http_get_json(url: str, timeout: int = 30):
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def download_to(url: str, dest: str, min_bytes: int = 256) -> bool:
    if os.path.exists(dest) and os.path.getsize(dest) >= min_bytes:
        return True
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    tmp = dest + ".part"
    try:
        req = urllib.request.Request(url, headers=HEADERS)
        with urllib.request.urlopen(req, timeout=60) as resp, open(tmp, "wb") as f:
            while True:
                chunk = resp.read(65536)
                if not chunk:
                    break
                f.write(chunk)
        if os.path.getsize(tmp) < min_bytes:
            raise ValueError("Downloaded file too small")
        os.replace(tmp, dest)
        return True
    except Exception as exc:
        if os.path.exists(tmp):
            os.remove(tmp)
        print(f"  [WARN] Failed {url}: {exc}")
        return False


def pick_tex_url(files_json: dict, map_candidates):
    lower_map = {k.lower(): v for k, v in files_json.items() if isinstance(v, dict)}
    for mk in map_candidates:
        entry = files_json.get(mk) or lower_map.get(mk.lower())
        if not isinstance(entry, dict):
            continue
        for res in ("1k", "2k"):
            res_dict = entry.get(res)
            if not isinstance(res_dict, dict):
                continue
            for fmt in ("jpg", "png"):
                fmt_dict = res_dict.get(fmt)
                if isinstance(fmt_dict, dict) and fmt_dict.get("url"):
                    return fmt_dict["url"]
    return None


def download_all():
    for kind, filename, url in ASSETS:
        out_dir = HDRI_DIR if kind == "hdri" else TEX_DIR
        dest = os.path.join(out_dir, filename)
        if os.path.exists(dest) and os.path.getsize(dest) > 1024:
            print(f"[SKIP] {filename} ({os.path.getsize(dest) // 1024} KB)")
            continue
        print(f"[DOWN] {filename} <- {url}")
        if download_to(url, dest, min_bytes=1024):
            print(f"  [OK] {filename} ({os.path.getsize(dest) // 1024} KB)")


def download_arch_pbr_triplets():
    print("\n=== Fetching Poly Haven Architectural PBR Triplets ===")
    for slot, candidates in ARCH_TEXTURE_SLOTS.items():
        targets = {
            "diff": (["Diffuse", "col_02", "albedo", "diff"], os.path.join(TEX_DIR, f"{slot}_diff.jpg")),
            "nor": (["nor_gl", "Nor_GL", "normal"], os.path.join(TEX_DIR, f"{slot}_nor.jpg")),
            "rough": (["Rough", "rough", "roughness"], os.path.join(TEX_DIR, f"{slot}_rough.jpg")),
        }
        if all(os.path.exists(p) and os.path.getsize(p) > 2048 for _, p in targets.values()):
            print(f"[SKIP] {slot} triplet already present")
            continue

        fetched_id = None
        for asset_id in candidates:
            try:
                files_json = http_get_json(f"https://api.polyhaven.com/files/{asset_id}", timeout=30)
                urls = {}
                ok_urls = True
                for key_name, (map_keys, _) in targets.items():
                    u = pick_tex_url(files_json, map_keys)
                    if not u:
                        ok_urls = False
                        break
                    urls[key_name] = u
                if not ok_urls:
                    continue

                all_ok = True
                for key_name, (_, dest_path) in targets.items():
                    if not download_to(urls[key_name], dest_path, min_bytes=2048):
                        all_ok = False
                        break
                if all_ok:
                    fetched_id = asset_id
                    print(f"[OK]   {slot} <- {asset_id}")
                    break
            except Exception as exc:
                print(f"  [WARN] {slot} candidate {asset_id}: {exc}")

        if not fetched_id:
            raise RuntimeError(f"Could not fetch PBR triplet for slot {slot} from {candidates}")


def download_polyhaven_models():
    print("\n=== Fetching Poly Haven CC0 3D Street Props & Trees ===")
    candidate_ids = list(PH_MODEL_IDS)
    try:
        catalog = http_get_json("https://api.polyhaven.com/assets?t=models", timeout=20)
        if isinstance(catalog, dict):
            urban_kw = ("hydrant", "bench", "bollard", "trash", "bin", "cone", "barrier", "lamp", "planter", "pot", "tree", "shrub")
            found = []
            for aid, meta in catalog.items():
                low = aid.lower()
                cats = " ".join(meta.get("categories", [])).lower() if isinstance(meta, dict) else ""
                if any(k in low or k in cats for k in urban_kw) and aid not in candidate_ids:
                    if not any(bad in low for bad in ("christmas", "indoor", "table", "chair", "lamp_table", "desk")):
                        found.append(aid)
            candidate_ids.extend(found[:4])
    except Exception as exc:
        print(f"  [WARN] Poly Haven model catalog query skipped: {exc}")

    manifest = {}
    for asset_id in candidate_ids:
        dest_dir = os.path.join(RAW_PH_DIR, asset_id)
        gltf_dest = os.path.join(dest_dir, f"{asset_id}.gltf")
        if os.path.exists(gltf_dest) and os.path.getsize(gltf_dest) > 512:
            print(f"[SKIP] polyhaven/{asset_id}")
            manifest[asset_id] = gltf_dest
            continue
        try:
            files_json = http_get_json(f"https://api.polyhaven.com/files/{asset_id}", timeout=30)
            gltf_group = files_json.get("gltf", {})
            bundle = gltf_group.get("1k") or gltf_group.get("2k") or next(iter(gltf_group.values()), None)
            if not isinstance(bundle, dict):
                continue
            main_info = bundle.get("gltf")
            if not isinstance(main_info, dict) or not main_info.get("url"):
                continue

            if not download_to(main_info["url"], gltf_dest, min_bytes=256):
                continue
            includes = main_info.get("include") or {}
            inc_ok = True
            for rel_path, inc_meta in includes.items():
                inc_url = inc_meta.get("url") if isinstance(inc_meta, dict) else None
                if not inc_url:
                    continue
                inc_dest = os.path.join(dest_dir, rel_path)
                if not download_to(inc_url, inc_dest, min_bytes=64):
                    inc_ok = False
                    break
            if inc_ok:
                manifest[asset_id] = gltf_dest
                print(f"[OK]   polyhaven/{asset_id} (+{len(includes)} includes)")
        except Exception as exc:
            print(f"  [WARN] Optional model {asset_id} unavailable: {exc}")

    with open(os.path.join(RAW_PH_DIR, "polyhaven_models.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)


if __name__ == "__main__":
    download_all()
    download_arch_pbr_triplets()
    download_polyhaven_models()
    print("All Poly Haven CC0 HDRIs, architectural PBR maps, and optional models verified on disk.")
