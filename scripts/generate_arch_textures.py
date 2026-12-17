"""
Generate crisp 1024x1024 architectural glass curtain-wall, punched commercial facade,
and Japanese expressway directional signage textures using Pillow + NumPy.
"""

import os
import numpy as np
from PIL import Image, ImageDraw, ImageFont

OUT_DIR = os.path.abspath(
    os.path.join(os.path.dirname(__file__), "..", "public", "assets", "textures")
)
os.makedirs(OUT_DIR, exist_ok=True)


def _norm_from_height(h: np.ndarray, strength: float = 2.8) -> Image.Image:
    dy, dx = np.gradient(h)
    nx = -dx * strength
    ny = dy * strength
    nz = np.ones_like(h)
    inv = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz)
    rgb = np.stack(
        [
            ((nx * inv) * 0.5 + 0.5) * 255.0,
            ((ny * inv) * 0.5 + 0.5) * 255.0,
            ((nz * inv) * 0.5 + 0.5) * 255.0,
        ],
        axis=-1,
    )
    return Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8), mode="RGB")


def generate_curtain_wall(size: int = 1024):
    """4 stories x 8 bays dark architectural glass curtain wall with blinds & warm/cool room glow."""
    rng = np.random.default_rng(4207)
    diff = np.zeros((size, size, 3), dtype=np.float32)
    emissive = np.zeros((size, size, 3), dtype=np.float32)
    rough = np.full((size, size), 22.0, dtype=np.float32)  # ~0.086 glossy glass
    height = np.zeros((size, size), dtype=np.float32)

    rows, cols = 4, 8
    cell_h = size // rows
    cell_w = size // cols
    spandrel_h = int(cell_h * 0.24)
    mullion_w = 10
    transom_h = 8

    # Vertical coordinate within each story
    yy, xx = np.mgrid[0:size, 0:size]
    cy = yy % cell_h
    cx = xx % cell_w
    row_idx = yy // cell_h
    col_idx = xx // cell_w

    # Dark blue-slate glass interior depth base
    diff[:, :, 0] = 20.0
    diff[:, :, 1] = 28.0
    diff[:, :, 2] = 40.0

    # Per-window bay room occupancy & interior depth gradient + venetian blinds
    for r in range(rows):
        for c in range(cols):
            y0, y1 = r * cell_h + spandrel_h, (r + 1) * cell_h - transom_h
            x0, x1 = c * cell_w + mullion_w, (c + 1) * cell_w - mullion_w
            lit = rng.random() < 0.36
            warm = rng.random() < 0.55
            pane_h = y1 - y0
            py = np.linspace(0.0, 1.0, pane_h)

            # Subtle ceiling light fixture + horizontal blinds inside glass
            blinds = 0.85 + 0.15 * np.sin(np.arange(pane_h) * 0.72)
            room_grad = ((1.0 - 0.55 * py) * blinds)[:, None, None]

            if lit:
                bright = rng.uniform(0.55, 0.98)
                tint = (
                    np.array([255.0, 214.0, 158.0])
                    if warm
                    else np.array([205.0, 228.0, 255.0])
                )[None, None, :]
                glow = tint * (bright * 0.62)
                diff[y0:y1, x0:x1] = (diff[y0:y1, x0:x1] * 0.45) + glow * room_grad * 0.55
                # Ceiling fluorescent strip brighter near top of window bay
                strip = (np.clip(1.35 - py * 1.4, 0.25, 1.0) * blinds)[:, None, None]
                emissive[y0:y1, x0:x1] = tint * (bright * 0.58) * strip
            else:
                # Dark unlit interior silhouette hint
                env_curve = ((0.65 + 0.35 * (1.0 - py)) * blinds)[:, None, None]
                diff[y0:y1, x0:x1] = np.array([30.0, 44.0, 66.0])[None, None, :] * env_curve

    # Spandrel insulated panels between floors
    spandrel_mask = cy < spandrel_h
    diff[spandrel_mask] = [34.0, 40.0, 49.0]
    rough[spandrel_mask] = 128.0  # ~0.50 brushed spandrel panel
    emissive[spandrel_mask] = 0.0
    height[spandrel_mask] = 0.55

    # Horizontal transoms & vertical anodized aluminum mullions
    frame_mask = (
        (cx < mullion_w)
        | (cx >= cell_w - mullion_w)
        | (cy >= cell_h - transom_h)
        | ((cy >= spandrel_h - 4) & (cy < spandrel_h + 4))
    )
    diff[frame_mask] = [56.0, 62.0, 72.0]
    rough[frame_mask] = 86.0  # ~0.34 metallic frame
    emissive[frame_mask] = 0.0
    height[frame_mask] = 1.0

    # Slight normal highlight seam right inside mullions
    Image.fromarray(np.clip(diff, 0, 255).astype(np.uint8), "RGB").save(
        os.path.join(OUT_DIR, "facade_curtain_diff.png")
    )
    Image.fromarray(np.clip(emissive, 0, 255).astype(np.uint8), "RGB").save(
        os.path.join(OUT_DIR, "facade_curtain_emissive.png")
    )
    Image.fromarray(np.clip(rough, 0, 255).astype(np.uint8), "L").save(
        os.path.join(OUT_DIR, "facade_curtain_rough.png")
    )
    _norm_from_height(height, strength=3.4).save(os.path.join(OUT_DIR, "facade_curtain_nor.png"))


def generate_office_windows(size: int = 1024):
    """4 stories x 6 punched commercial window bays with dark aluminum sash frames & sills."""
    rng = np.random.default_rng(7711)
    diff = np.full((size, size, 3), 26.0, dtype=np.float32)
    emissive = np.zeros((size, size, 3), dtype=np.float32)
    rough = np.full((size, size), 28.0, dtype=np.float32)
    height = np.zeros((size, size), dtype=np.float32)

    rows, cols = 4, 6
    cell_h = size // rows
    cell_w = size // cols
    pad_x = 18
    pad_top = 24
    pad_bot = 28

    for r in range(rows):
        for c in range(cols):
            bx0, by0 = c * cell_w, r * cell_h
            bx1, by1 = bx0 + cell_w, by0 + cell_h
            # Outer concrete/aluminum recessed surround
            diff[by0:by1, bx0:bx1] = [44.0, 48.0, 56.0]
            rough[by0:by1, bx0:bx1] = 155.0
            height[by0:by1, bx0:bx1] = 0.9

            gx0, gy0 = bx0 + pad_x, by0 + pad_top
            gx1, gy1 = bx1 - pad_x, by1 - pad_bot
            lit = rng.random() < 0.34
            warm = rng.random() < 0.65
            gh = gy1 - gy0
            py = np.linspace(0.0, 1.0, gh)[:, None]
            curtain_split = rng.uniform(0.18, 0.38)
            gw = gx1 - gx0
            px = np.linspace(0.0, 1.0, gw)[None, :]
            curtain_mask = (px < curtain_split * 0.5) | (px > 1.0 - curtain_split * 0.5)

            height[gy0:gy1, gx0:gx1] = 0.0
            rough[gy0:gy1, gx0:gx1] = 20.0

            if lit:
                bright = rng.uniform(0.55, 0.95)
                tint = np.array([255.0, 206.0, 145.0]) if warm else np.array([212.0, 232.0, 255.0])
                shade = np.where(curtain_mask, 0.38, 1.0) * (1.0 - 0.35 * py)
                diff[gy0:gy1, gx0:gx1] = tint * bright * 0.52 * shade[:, :, None] + np.array([18.0, 24.0, 32.0]) * 0.4
                emissive[gy0:gy1, gx0:gx1] = tint * bright * 0.68 * shade[:, :, None]
            else:
                diff[gy0:gy1, gx0:gx1] = np.array([22.0, 32.0, 46.0])[None, None, :] * (1.0 - 0.25 * py)[:, :, None]

            # Center vertical & horizontal mullion bar inside punched window
            mx = (gx0 + gx1) // 2
            my = gy0 + int(gh * 0.58)
            diff[gy0:gy1, mx - 3 : mx + 3] = [38.0, 42.0, 48.0]
            diff[my - 3 : my + 3, gx0:gx1] = [38.0, 42.0, 48.0]
            emissive[gy0:gy1, mx - 3 : mx + 3] = 0.0
            emissive[my - 3 : my + 3, gx0:gx1] = 0.0
            rough[gy0:gy1, mx - 3 : mx + 3] = 95.0
            rough[my - 3 : my + 3, gx0:gx1] = 95.0
            height[gy0:gy1, mx - 3 : mx + 3] = 0.45
            height[my - 3 : my + 3, gx0:gx1] = 0.45

    Image.fromarray(np.clip(diff, 0, 255).astype(np.uint8), "RGB").save(
        os.path.join(OUT_DIR, "facade_office_diff.png")
    )
    Image.fromarray(np.clip(emissive, 0, 255).astype(np.uint8), "RGB").save(
        os.path.join(OUT_DIR, "facade_office_emissive.png")
    )
    Image.fromarray(np.clip(rough, 0, 255).astype(np.uint8), "L").save(
        os.path.join(OUT_DIR, "facade_office_rough.png")
    )
    _norm_from_height(height, strength=3.2).save(os.path.join(OUT_DIR, "facade_office_nor.png"))


def _load_font(size: int):
    candidates = [
        r"C:\Windows\Fonts\msyhbd.ttc",
        r"C:\Windows\Fonts\simhei.ttf",
        r"C:\Windows\Fonts\msyh.ttc",
    ]
    for path in candidates:
        if os.path.exists(path):
            return ImageFont.truetype(path, size=size)
    return ImageFont.load_default()


def generate_highway_signs():
    """Generate 1024x512 Japanese expressway green exit & directional sign atlas."""
    w, h = 1024, 512
    img = Image.new("RGB", (w, h), (10, 88, 52))
    draw = ImageDraw.Draw(img)

    f_lg = _load_font(58)
    f_md = _load_font(34)
    f_sm = _load_font(26)

    # Top panel (v in [0.5, 1.0]): EXIT sign
    draw.rectangle([16, 16, w - 16, 240], fill=(10, 96, 56), outline=(245, 248, 250), width=7)
    draw.rectangle([42, 44, 210, 114], fill=(235, 178, 28))
    draw.text((58, 54), "EXIT", font=_load_font(48), fill=(18, 24, 28))
    draw.text((238, 42), "C1 都心環状  出口", font=f_lg, fill=(250, 252, 255))
    draw.text((242, 126), "下桥匝道  BAYSHORE RAMP  ↓", font=f_md, fill=(255, 224, 96))

    # Crisp white downward exit arrow on right
    ax, ay = 900, 128
    draw.rectangle([ax - 14, ay - 62, ax + 14, ay + 12], fill=(250, 252, 255))
    draw.polygon([(ax - 42, ay + 8), (ax + 42, ay + 8), (ax, ay + 64)], fill=(250, 252, 255))

    # Bottom panel (v in [0.0, 0.5]): ON-ramp / bayshore guidance sign
    draw.rectangle([16, 272, w - 16, h - 16], fill=(10, 96, 56), outline=(245, 248, 250), width=7)
    draw.rectangle([42, 300, 210, 368], fill=(0, 175, 220))
    draw.text((66, 310), "C1 IN", font=_load_font(42), fill=(10, 18, 28))
    draw.text((238, 298), "↑ 首都高 C1 入口  上高架", font=f_lg, fill=(250, 252, 255))
    draw.text((242, 384), "湾岸線 BAYSHORE  /  台場 ODAIBA →", font=f_sm, fill=(226, 244, 236))

    img.save(os.path.join(OUT_DIR, "highway_signs_atlas.png"))


if __name__ == "__main__":
    generate_curtain_wall()
    generate_office_windows()
    generate_highway_signs()
    print("Generated facade_curtain_*, facade_office_*, and highway_signs_atlas textures cleanly.")
