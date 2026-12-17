"""
Generate 100% tileable seamless 1024x1024 HD ocean wave normal map (water_normal_hd.png)
and multi-channel coastal sea-foam mask texture (water_foam_hd.png) using 2D FFT spectral synthesis.
"""

import os
import numpy as np
from PIL import Image

OUT_DIR = os.path.abspath(
    os.path.join(os.path.dirname(__file__), "..", "public", "assets", "textures")
)
os.makedirs(OUT_DIR, exist_ok=True)


def _fft_band_field(size: int, seed: int, k_min: float, k_max: float, exponent: float = -2.2, wind_dir=(0.82, 0.57), dir_bias: float = 0.65):
    rng = np.random.default_rng(seed)
    freq = np.fft.fftfreq(size, d=1.0 / size)
    kx, ky = np.meshgrid(freq, freq, indexing="xy")
    k_mag = np.sqrt(kx * kx + ky * ky)
    k_safe = np.maximum(k_mag, 1.0)

    k_hat_x = kx / k_safe
    k_hat_y = ky / k_safe
    wx, wy = wind_dir
    w_len = np.hypot(wx, wy) or 1.0
    align = np.abs(k_hat_x * (wx / w_len) + k_hat_y * (wy / w_len))
    dir_weight = (1.0 - dir_bias) + dir_bias * (align ** 1.4)

    band_pass = np.exp(-0.5 * (k_min / k_safe) ** 4) * np.exp(-0.5 * (k_safe / k_max) ** 2.5)
    amp = (k_safe ** (exponent * 0.5)) * np.sqrt(band_pass * dir_weight)
    amp[0, 0] = 0.0

    # Hermitian complex spectrum via real white noise FFT
    white = rng.standard_normal((size, size))
    white_fft = np.fft.fft2(white)
    spec = white_fft * amp

    height = np.fft.ifft2(spec).real
    height /= np.maximum(np.std(height), 1e-6)

    # Exact spectral partial derivatives (100% periodic, zero finite-difference staircasing)
    dh_dx = np.fft.ifft2(spec * (1j * kx)).real
    dh_dy = np.fft.ifft2(spec * (1j * ky)).real
    slope_std = np.sqrt(np.mean(dh_dx * dh_dx + dh_dy * dh_dy))
    if slope_std > 1e-6:
        dh_dx /= slope_std
        dh_dy /= slope_std
    return height, dh_dx, dh_dy


def generate_water_normal(size: int = 1024):
    """Synthesize multi-band Phillips-style wind + capillary ocean wave normal map."""
    _, dx1, dy1 = _fft_band_field(size, seed=3101, k_min=4.0, k_max=34.0, exponent=-2.3, wind_dir=(0.82, 0.57), dir_bias=0.70)
    _, dx2, dy2 = _fft_band_field(size, seed=4202, k_min=24.0, k_max=110.0, exponent=-2.0, wind_dir=(-0.45, 0.89), dir_bias=0.35)
    _, dx3, dy3 = _fft_band_field(size, seed=5303, k_min=90.0, k_max=290.0, exponent=-1.8, wind_dir=(0.30, -0.95), dir_bias=0.18)

    sx = -(dx1 * 0.54 + dx2 * 0.34 + dx3 * 0.18) * 0.44
    sy = -(dy1 * 0.54 + dy2 * 0.34 + dy3 * 0.18) * 0.44
    sz = np.ones_like(sx)
    inv = 1.0 / np.sqrt(sx * sx + sy * sy + sz * sz)

    rgb = np.stack(
        [
            ((sx * inv) * 0.5 + 0.5) * 255.0,
            ((sy * inv) * 0.5 + 0.5) * 255.0,
            ((sz * inv) * 0.5 + 0.5) * 255.0,
        ],
        axis=-1,
    )
    out_path = os.path.join(OUT_DIR, "water_normal_hd.png")
    Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8), mode="RGB").save(out_path)
    print(f"Saved seamless HD water normal map -> {out_path}")


def generate_water_foam(size: int = 1024):
    """Synthesize seamless 3-channel lacy sea-foam web & surf bubble mask."""
    f_fine, _, _ = _fft_band_field(size, seed=6401, k_min=28.0, k_max=145.0, exponent=-1.5, dir_bias=0.05)
    f_web, _, _ = _fft_band_field(size, seed=7502, k_min=16.0, k_max=72.0, exponent=-1.8, dir_bias=0.10)
    f_broad, _, _ = _fft_band_field(size, seed=8603, k_min=5.0, k_max=22.0, exponent=-2.1, wind_dir=(0.7, 0.7), dir_bias=0.25)

    # Channel R: crisp ridged interconnected foam lace filaments
    web_ridge = np.exp(-np.abs(f_web) * 2.9)
    micro_bubbles = np.clip(0.55 + 0.35 * f_fine, 0.15, 1.0)
    chan_r = np.clip(web_ridge * micro_bubbles * 1.15, 0.0, 1.0)

    # Channel G: dense frothy coastal surf pockets
    froth = np.clip(0.45 + 0.34 * f_web + 0.24 * f_fine, 0.0, 1.0)
    chan_g = np.clip((froth ** 1.35) * 1.18, 0.0, 1.0)

    # Channel B: broad smooth surf wash envelope
    chan_b = np.clip(0.52 + 0.28 * f_broad + 0.12 * f_web, 0.0, 1.0)

    rgb = np.stack([chan_r, chan_g, chan_b], axis=-1) * 255.0
    out_path = os.path.join(OUT_DIR, "water_foam_hd.png")
    Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8), mode="RGB").save(out_path)
    print(f"Saved seamless HD water foam mask -> {out_path}")


if __name__ == "__main__":
    generate_water_normal(1024)
    generate_water_foam(1024)
