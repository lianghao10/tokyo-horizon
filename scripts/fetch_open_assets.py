"""
Fetch real artist-sculpted open-source / CC0 3D models for Tokyo Horizon:
1. Hero Supercars / Sports Cars (Ferrari 458, Khronos CarConcept, pmndrs/community GT car)
2. Kenney CC0 3D Kits from shorepine/kenney (city-kit-commercial, city-kit-suburban,
   city-kit-industrial, car-kit, city-kit-roads, nature-kit)

Saves raw source assets under raw_assets/ for Blender normalization & rigging.
"""

import json
import os
import struct
import urllib.error
import urllib.parse
import urllib.request

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
RAW_DIR = os.path.join(ROOT, "raw_assets")
CARS_DIR = os.path.join(RAW_DIR, "cars")
TRAFFIC_DIR = os.path.join(RAW_DIR, "traffic_cars")
KENNEY_DIR = os.path.join(RAW_DIR, "kenney")
KAYKIT_DIR = os.path.join(RAW_DIR, "kaykit")

for d in (CARS_DIR, TRAFFIC_DIR, KENNEY_DIR, KAYKIT_DIR):
    os.makedirs(d, exist_ok=True)

HEADERS = {
    "User-Agent": "TokyoHorizon-AssetFetcher/3.0",
    "Accept": "application/vnd.github+json, application/octet-stream, */*",
}


def http_get_bytes(url: str, timeout: int = 60) -> bytes:
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read()


def http_get_json(url: str, timeout: int = 30):
    data = http_get_bytes(url, timeout=timeout)
    return json.loads(data.decode("utf-8"))


def is_valid_glb(path: str, min_bytes: int = 1024) -> bool:
    if not os.path.exists(path) or os.path.getsize(path) < min_bytes:
        return False
    with open(path, "rb") as f:
        header = f.read(4)
    return header == b"glTF"


def download_file(url: str, dest: str, min_bytes: int = 512, check_glb: bool = False) -> bool:
    if os.path.exists(dest) and os.path.getsize(dest) >= min_bytes:
        if not check_glb or is_valid_glb(dest, min_bytes):
            print(f"[SKIP] {os.path.relpath(dest, ROOT)} ({os.path.getsize(dest) // 1024} KB)")
            return True
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    tmp = dest + ".part"
    try:
        req = urllib.request.Request(url, headers=HEADERS)
        with urllib.request.urlopen(req, timeout=90) as resp, open(tmp, "wb") as f:
            while True:
                chunk = resp.read(65536)
                if not chunk:
                    break
                f.write(chunk)
        size = os.path.getsize(tmp)
        if size < min_bytes:
            raise ValueError(f"Downloaded file too small: {size} bytes")
        if check_glb:
            with open(tmp, "rb") as f:
                if f.read(4) != b"glTF":
                    raise ValueError("Invalid GLB magic header")
        os.replace(tmp, dest)
        print(f"[OK]   {os.path.relpath(dest, ROOT)} ({size // 1024} KB)")
        return True
    except Exception as exc:
        if os.path.exists(tmp):
            os.remove(tmp)
        print(f"[WARN] Failed {url}: {exc}")
        return False


def fetch_hero_cars():
    print("\n=== 1. Fetching Real Sculpted Hero Cars ===")
    results = {}

    # Car 1: Ferrari 458 Italia (Three.js official example)
    ferrari_dest = os.path.join(CARS_DIR, "ferrari.glb")
    ok_ferrari = False
    for branch in ("dev", "master"):
        url = f"https://raw.githubusercontent.com/mrdoob/three.js/{branch}/examples/models/gltf/ferrari.glb"
        if download_file(url, ferrari_dest, min_bytes=100_000, check_glb=True):
            ok_ferrari = True
            break
    results["ferrari"] = ok_ferrari

    # Car 2: Khronos CarConcept
    concept_dest = os.path.join(CARS_DIR, "CarConcept.glb")
    ok_concept = download_file(
        "https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/CarConcept/glTF-Binary/CarConcept.glb",
        concept_dest,
        min_bytes=100_000,
        check_glb=True,
    )
    results["concept"] = ok_concept

    # Car 3: Query GitHub API for pmndrs/racing-game OR community sports car GLBs
    gt_dest_existing = os.path.join(CARS_DIR, "hero_gt_raw.glb")
    ok_gt = is_valid_glb(gt_dest_existing, 100_000)
    if ok_gt:
        print(f"[SKIP] {os.path.relpath(gt_dest_existing, ROOT)} ({os.path.getsize(gt_dest_existing) // 1024} KB)")
    gt_info_path = os.path.join(CARS_DIR, "hero_gt_source.json")

    # (a) Try pmndrs/racing-game chassis-draco.glb + wheel-draco.glb
    if not ok_gt:
      try:
        tree_data = http_get_json("https://api.github.com/repos/pmndrs/racing-game/git/trees/main?recursive=1")
        paths = [item["path"] for item in tree_data.get("tree", []) if item.get("type") == "blob"]
        chassis_candidates = [p for p in paths if p.endswith("chassis-draco.glb") or p.endswith("chassis.glb")]
        wheel_candidates = [p for p in paths if p.endswith("wheel-draco.glb") or p.endswith("wheel.glb")]
        if chassis_candidates and wheel_candidates:
            c_path = chassis_candidates[0]
            w_path = wheel_candidates[0]
            c_dest = os.path.join(CARS_DIR, "pmndrs_chassis.glb")
            w_dest = os.path.join(CARS_DIR, "pmndrs_wheel.glb")
            ok_c = download_file(
                f"https://raw.githubusercontent.com/pmndrs/racing-game/main/{urllib.parse.quote(c_path)}",
                c_dest,
                min_bytes=50_000,
                check_glb=True,
            )
            ok_w = download_file(
                f"https://raw.githubusercontent.com/pmndrs/racing-game/main/{urllib.parse.quote(w_path)}",
                w_dest,
                min_bytes=5_000,
                check_glb=True,
            )
            if ok_c and ok_w and os.path.getsize(c_dest) + os.path.getsize(w_dest) > 100_000:
                ok_gt = True
                with open(gt_info_path, "w", encoding="utf-8") as f:
                    json.dump({"kind": "pmndrs_pair", "chassis": "pmndrs_chassis.glb", "wheel": "pmndrs_wheel.glb"}, f, indent=2)
      except Exception as exc:
        print(f"[WARN] pmndrs/racing-game query failed: {exc}")

    # (b) Fallback: moizahmad418/aventador-3d-configurator or other sports car GLB
    if not ok_gt:
        candidate_repos = [
            "moizahmad418/aventador-3d-configurator",
            "sebastianvasquezechavarria1234/car-showcase-3d-three.js",
            "LorenzoDoremi/Configuratore_Lambo",
        ]
        for repo in candidate_repos:
            try:
                repo_meta = http_get_json(f"https://api.github.com/repos/{repo}")
                branch = repo_meta.get("default_branch", "main")
                tree_data = http_get_json(f"https://api.github.com/repos/{repo}/git/trees/{branch}?recursive=1")
                glbs = [
                    item
                    for item in tree_data.get("tree", [])
                    if item.get("type") == "blob" and item.get("path", "").lower().endswith(".glb") and item.get("size", 0) > 100_000
                ]
                if glbs:
                    glbs.sort(key=lambda x: x.get("size", 0), reverse=True)
                    best = glbs[0]["path"]
                    gt_dest = os.path.join(CARS_DIR, "hero_gt_raw.glb")
                    url = f"https://raw.githubusercontent.com/{repo}/{branch}/{urllib.parse.quote(best)}"
                    if download_file(url, gt_dest, min_bytes=100_000, check_glb=True):
                        ok_gt = True
                        with open(gt_info_path, "w", encoding="utf-8") as f:
                            json.dump({"kind": "single_glb", "repo": repo, "file": "hero_gt_raw.glb"}, f, indent=2)
                        break
            except Exception as exc:
                print(f"[WARN] {repo} query failed: {exc}")

    # Also try grabbing aventador / lambo if available as bonus or backup
    if not ok_gt:
        # (c) Try Khronos / Three.js extra sports/vehicle assets or search GitHub
        try:
            search = http_get_json("https://api.github.com/search/repositories?q=threejs+porsche+glb+in:name,description&per_page=5")
            for item in search.get("items", []):
                repo = item["full_name"]
                branch = item.get("default_branch", "main")
                tree_data = http_get_json(f"https://api.github.com/repos/{repo}/git/trees/{branch}?recursive=1")
                glbs = [
                    x for x in tree_data.get("tree", [])
                    if x.get("type") == "blob" and x.get("path", "").lower().endswith(".glb") and x.get("size", 0) > 120_000
                ]
                if glbs:
                    best = glbs[0]["path"]
                    gt_dest = os.path.join(CARS_DIR, "hero_gt_raw.glb")
                    url = f"https://raw.githubusercontent.com/{repo}/{branch}/{urllib.parse.quote(best)}"
                    if download_file(url, gt_dest, min_bytes=100_000, check_glb=True):
                        ok_gt = True
                        with open(gt_info_path, "w", encoding="utf-8") as f:
                            json.dump({"kind": "single_glb", "repo": repo, "file": "hero_gt_raw.glb"}, f, indent=2)
                        break
        except Exception as exc:
            print(f"[WARN] GitHub car search failed: {exc}")

    results["gt"] = ok_gt
    print("Hero cars summary:", results)
    if not all(results.values()):
        raise RuntimeError(f"Missing hero cars: {results}")


def fetch_kenney_kits():
    print("\n=== 2. Fetching Kenney CC0 3D City, Car & Nature Kits from shorepine/kenney ===")
    kits_tsv_dest = os.path.join(KENNEY_DIR, "kits.tsv")
    download_file("https://raw.githubusercontent.com/shorepine/kenney/main/3d/kits.tsv", kits_tsv_dest, min_bytes=50)

    if os.path.exists(kits_tsv_dest):
        with open(kits_tsv_dest, "r", encoding="utf-8") as f:
            print("Available kits preview:\n" + "\n".join(f.read().splitlines()[:60]))

    tree_data = http_get_json("https://api.github.com/repos/shorepine/kenney/git/trees/main?recursive=1", timeout=60)
    if tree_data.get("truncated"):
        print("[WARN] shorepine/kenney root tree truncated; querying 3d subtree directly")
        root_tree = http_get_json("https://api.github.com/repos/shorepine/kenney/git/trees/main", timeout=30)
        d3_sha = next((x["sha"] for x in root_tree.get("tree", []) if x["path"] == "3d"), None)
        if not d3_sha:
            raise RuntimeError("Could not find 3d/ directory in shorepine/kenney")
        sub_tree = http_get_json(f"https://api.github.com/repos/shorepine/kenney/git/trees/{d3_sha}?recursive=1", timeout=60)
        all_paths = [f"3d/{item['path']}" for item in sub_tree.get("tree", []) if item.get("type") == "blob"]
    else:
        all_paths = [item["path"] for item in tree_data.get("tree", []) if item.get("type") == "blob"]

    d3_paths = [p for p in all_paths if p.startswith("3d/")]
    slugs = sorted({p.split("/")[1] for p in d3_paths if len(p.split("/")) >= 3})
    print(f"Discovered {len(slugs)} 3D kit slugs in shorepine/kenney: {slugs}")

    # Match desired kits (support exact or slug variations)
    desired_kits = {
        "commercial": ["city-commercial", "city-kit-commercial"],
        "suburban": ["city-suburban", "city-kit-suburban"],
        "industrial": ["city-industrial", "city-kit-industrial"],
        "cars": ["car", "car-kit"],
        "roads": ["city-roads", "city-kit-roads"],
        "nature": ["nature", "nature-kit"],
        "retro": ["retro-urban"],
    }

    selected_slugs = {}
    for group, candidates in desired_kits.items():
        for c in candidates:
            if c in slugs:
                selected_slugs[group] = c
                break
        if group not in selected_slugs:
            # Fuzzy substring fallback
            for s in slugs:
                if any(tok in s for tok in candidates[0].split("-") if len(tok) > 3):
                    if group == "commercial" and "commercial" in s:
                        selected_slugs[group] = s
                        break
                    if group == "suburban" and "suburban" in s:
                        selected_slugs[group] = s
                        break
                    if group == "industrial" and "industrial" in s:
                        selected_slugs[group] = s
                        break
                    if group == "cars" and "car" in s:
                        selected_slugs[group] = s
                        break
                    if group == "roads" and "road" in s:
                        selected_slugs[group] = s
                        break
                    if group == "nature" and "nature" in s:
                        selected_slugs[group] = s
                        break

    print("Selected Kenney kits:", selected_slugs)

    downloaded_manifest = {}
    for group, slug in selected_slugs.items():
        kit_files = [p for p in d3_paths if p.startswith(f"3d/{slug}/")]
        # Always download all textures/images inside the kit + glb/gltf files
        glbs = sorted([p for p in kit_files if p.lower().endswith((".glb", ".gltf"))])
        others = sorted([p for p in kit_files if p.lower().endswith((".png", ".jpg", ".jpeg", ".bin", ".mtl"))])

        # Filter to clean useful sets per kit so download stays fast & rich
        if group == "commercial":
            # Take all distinct buildings + architectural details (up to 26)
            chosen_glbs = [p for p in glbs if "building" in p.lower() or "detail" in p.lower()][:26]
            if len(chosen_glbs) < 12:
                chosen_glbs = glbs[:26]
        elif group == "suburban":
            chosen_glbs = [p for p in glbs if "building" in p.lower() or "tree" in p.lower() or "fence" in p.lower() or "planter" in p.lower()][:22]
            if len(chosen_glbs) < 8:
                chosen_glbs = glbs[:22]
        elif group == "industrial":
            chosen_glbs = [p for p in glbs if "building" in p.lower() or "chimney" in p.lower() or "tank" in p.lower()][:12]
            if len(chosen_glbs) < 6:
                chosen_glbs = glbs[:12]
        elif group == "cars":
            wanted_cars = ["sedan", "taxi", "hatchback", "suv", "van", "delivery", "police", "race", "truck"]
            chosen_glbs = [p for p in glbs if any(w in os.path.basename(p).lower() for w in wanted_cars) and "wheel" not in os.path.basename(p).lower()]
            if len(chosen_glbs) < 6:
                chosen_glbs = glbs[:14]
        elif group == "roads":
            wanted_props = ["light", "sign", "bridge", "barrier", "tree", "bench", "hydrant"]
            chosen_glbs = [p for p in glbs if any(w in os.path.basename(p).lower() for w in wanted_props)][:20]
        elif group == "nature":
            wanted_nat = ["tree_oak", "tree_detailed", "tree_pine", "tree_palm", "tree_thin", "tree_fat", "tree_simple", "tree_cone"]
            chosen_glbs = [p for p in glbs if any(w in os.path.basename(p).lower() for w in wanted_nat) and "fall" not in os.path.basename(p).lower()][:12]
            if not chosen_glbs:
                chosen_glbs = [p for p in glbs if "tree" in os.path.basename(p).lower()][:10]
        elif group == "retro":
            chosen_glbs = [p for p in glbs if "tree" in os.path.basename(p).lower() or "lamp" in os.path.basename(p).lower() or "light" in os.path.basename(p).lower() or "building" in os.path.basename(p).lower()][:14]
        else:
            chosen_glbs = glbs[:12]

        downloaded_manifest[group] = {"slug": slug, "files": []}
        for rel_path in others + chosen_glbs:
            # Strip leading '3d/'
            sub_rel = rel_path[3:]
            dest = os.path.join(KENNEY_DIR, sub_rel)
            url = f"https://raw.githubusercontent.com/shorepine/kenney/main/{urllib.parse.quote(rel_path)}"
            if download_file(url, dest, min_bytes=64, check_glb=rel_path.lower().endswith(".glb")):
                if rel_path.lower().endswith((".glb", ".gltf")):
                    downloaded_manifest[group]["files"].append(sub_rel)

    manifest_path = os.path.join(RAW_DIR, "fetch_manifest.json")
    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(downloaded_manifest, f, indent=2)
    print(f"\nSaved fetch manifest to {manifest_path}")


def fetch_highpoly_traffic_cars():
    sources_path = os.path.join(TRAFFIC_DIR, "traffic_sources.json")
    existing = []
    if os.path.exists(sources_path):
        try:
            with open(sources_path, "r", encoding="utf-8") as f:
                loaded = json.load(f)
            if isinstance(loaded, list):
                for item in loaded:
                    fn = item.get("file", "")
                    if "jeep_updated" in fn.lower() or "jeep_updated" in item.get("path", "").lower():
                        continue
                    fp = os.path.join(TRAFFIC_DIR, fn)
                    if is_valid_glb(fp, 150_000):
                        existing.append(item)
        except Exception:
            existing = []

    if len(existing) >= 11:
        print(f"[SKIP] Already have {len(existing)} sculpted high-poly traffic GLBs on disk")
        return existing

    curated_repos = [
        "jiaxiantao/3d-car-viewing",
        "ionathansideras/3d-configurator",
        "CooperCodes/bmwGLB",
        "Omid2831/threejs-3d-car-viewer",
        "vinayanand3/jeep-threejs-3d",
        "bmwcarit/digital-car-3d",
        "sebastianvasquezechavarria1234/car-showcase-3d-three.js",
        "cconsta1/threejs_car_demo",
        "LorenzoDoremi/Configuratore_Lambo",
    ]

    skip_tokens = (
        "wheel", "tire", "tyre", "env", "ground", "track", "showroom", "stage",
        "garage", "map", "sky", "draco_decoder", "ferrari", "aventador",
        "carconcept", "scene/", "grass", "jeep.step", "jeep_updated", "interior", "building"
    )
    seen_sizes = set()
    downloaded = [d for d in existing if "jeep_updated" not in d.get("path", "").lower() and "jeep_updated" not in d.get("file", "").lower()]
    for item in downloaded:
        seen_sizes.add(item.get("size", 0))

    def try_repo(repo: str, max_from_repo: int = 8):
        nonlocal downloaded
        try:
            repo_meta = http_get_json(f"https://api.github.com/repos/{repo}", timeout=20)
            branch = repo_meta.get("default_branch", "main")
            tree_data = http_get_json(f"https://api.github.com/repos/{repo}/git/trees/{branch}?recursive=1", timeout=30)
            glbs = [
                item
                for item in tree_data.get("tree", [])
                if item.get("type") == "blob"
                and item.get("path", "").lower().endswith(".glb")
                and 150_000 <= item.get("size", 0) <= 35_000_000
                and not any(tok in item.get("path", "").lower() for tok in skip_tokens)
            ]
            # Prefer mid-size clean web GLBs first (800KB..14MB)
            glbs.sort(key=lambda x: abs(x.get("size", 0) - 4_500_000))
            added_here = 0
            for g in glbs:
                if len(downloaded) >= 12 or added_here >= max_from_repo:
                    break
                sz = g.get("size", 0)
                if sz in seen_sizes:
                    continue
                rel = g["path"]
                base = os.path.splitext(os.path.basename(rel))[0]
                safe_name = "".join(c if c.isalnum() or c in "-_" else "_" for c in base).strip("_")[:36] or "car"
                out_file = f"tcar_{len(downloaded) + 1}_{safe_name}.glb"
                dest = os.path.join(TRAFFIC_DIR, out_file)
                url = f"https://raw.githubusercontent.com/{repo}/{branch}/{urllib.parse.quote(rel)}"
                if download_file(url, dest, min_bytes=150_000, check_glb=True):
                    seen_sizes.add(sz)
                    downloaded.append({
                        "file": out_file,
                        "repo": repo,
                        "branch": branch,
                        "path": rel,
                        "size": os.path.getsize(dest),
                    })
                    added_here += 1
        except Exception as exc:
            print(f"[WARN] Traffic repo {repo} skipped: {exc}")

    for repo in curated_repos:
        if len(downloaded) >= 11:
            break
        per_repo = 8 if repo == "jiaxiantao/3d-car-viewing" else 2
        try_repo(repo, max_from_repo=per_repo)

    if len(downloaded) < 6:
        queries = [
            "threejs car glb sedan",
            "threejs porsche glb",
            "threejs bmw glb",
            "threejs suv glb",
            "threejs nissan gtr glb",
        ]
        tried_repos = set(curated_repos)
        for q in queries:
            if len(downloaded) >= 7:
                break
            try:
                res = http_get_json(
                    f"https://api.github.com/search/repositories?q={urllib.parse.quote(q)}&sort=stars&per_page=6",
                    timeout=20,
                )
                for item in res.get("items", []):
                    rname = item.get("full_name")
                    if not rname or rname in tried_repos:
                        continue
                    tried_repos.add(rname)
                    try_repo(rname, max_from_repo=2)
                    if len(downloaded) >= 7:
                        break
            except Exception as exc:
                print(f"[WARN] GitHub traffic search '{q}' failed: {exc}")

    with open(sources_path, "w", encoding="utf-8") as f:
        json.dump(downloaded, f, indent=2)
    print(f"High-poly traffic GLBs ready ({len(downloaded)}):", [d["file"] for d in downloaded])
    if len(downloaded) < 4:
        raise RuntimeError(f"Only downloaded {len(downloaded)} sculpted traffic GLBs (expected >= 4)")
    return downloaded


if __name__ == "__main__":
    fetch_hero_cars()
    print("\n=== 2. Fetching High-Poly Real Sculpted Traffic Vehicles ===")
    fetch_highpoly_traffic_cars()
    print("\nAll open-source 3D assets fetched successfully!")
