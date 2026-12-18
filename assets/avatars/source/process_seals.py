#!/usr/bin/env python3
"""Turns the generated 1024 px seal images into tintable ink/accent masks.

Usage: python3 assets/avatars/source/process_seals.py <dir with the generated PNGs>

Each source is off-white dithered pixel art on near-black with one gold
detail. Every pixel gets a coverage (how far it is from the background,
by its brightest channel) and an accent weight (warm hue, high saturation).
Ink alpha = coverage * (1 - accent), accent alpha = coverage * accent. The
subject is cropped to its bounding box, scaled so its longer side fills
SPAN of the tile, area-resampled (the dither averages into tone at small
sizes instead of aliasing) and the alpha is steepened so edges stay crisp.
Outputs are white RGB + alpha so React Native's tintColor can colour them.
"""

import sys
from pathlib import Path

import numpy as np
from PIL import Image

SOURCES = {
    'moth': 'dither-wings.png',
    'moon': 'dither-moon.png',
    'key': 'dither-key.png',
    'quill': 'e-curio-quill.png',
    'seashell': 'e-curio-seashell.png',
    'crystal': 'e-curio-cluster.png',
    'hourglass': 'd-curio-hourglass.png',
    'skull': 'd-curio-skull.png',
    'candle': 'd-curio-candle.png',
    'potion': 'e-cabinet-potion.png',
    'lantern': 'e-cabinet-lantern.png',
    'bell-jar': 'e-cabinet-bell.png',
    'book': 'e-cabinet-book.png',
    'bird-skull': 'e-cabinet-skull.png',
    'scales': 'e-cabinet-scales.png',
}

SPAN = 0.74
SIZES = {'': 96, '@2x': 192, '@3x': 288}
MASTER = 512
# Coverage ramps from just above the background to the ink tone; faint glows stay out.
COVER_LO, COVER_HI = 70.0, 190.0
# Gold #E6C384 has saturation ~0.43, the off-white ink ~0.12.
SAT_LO, SAT_HI = 0.24, 0.34
HUE_RANGE = (15.0, 62.0)
# Minimum share of the subject that must be gold before an image gets an accent at all.
MIN_ACCENT_SHARE = 0.0015

ROOT = Path(__file__).resolve().parents[1]


def masks(rgb: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    rgb = rgb.astype(np.float64)
    hi = rgb.max(axis=2)
    lo = rgb.min(axis=2)
    coverage = np.clip((hi - COVER_LO) / (COVER_HI - COVER_LO), 0.0, 1.0)
    sat = np.where(hi > 0, (hi - lo) / np.maximum(hi, 1.0), 0.0)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    delta = np.maximum(hi - lo, 1e-6)
    hue = np.where(hi == r, (g - b) / delta % 6, np.where(hi == g, (b - r) / delta + 2, (r - g) / delta + 4)) * 60.0
    warm = (hue >= HUE_RANGE[0]) & (hue <= HUE_RANGE[1])
    weight = np.clip((sat - SAT_LO) / (SAT_HI - SAT_LO), 0.0, 1.0) * warm
    accent = coverage * weight
    ink = coverage * (1.0 - weight)
    if accent.sum() < MIN_ACCENT_SHARE * max(coverage.sum(), 1.0):
        ink, accent = coverage, np.zeros_like(coverage)
    return ink, accent


def bbox(coverage: np.ndarray) -> tuple[int, int, int, int]:
    solid = coverage > 0.5
    # Ignore isolated specks: a row/column counts once it has a few solid pixels.
    rows = np.flatnonzero(solid.sum(axis=1) >= 3)
    cols = np.flatnonzero(solid.sum(axis=0) >= 3)
    return int(rows[0]), int(rows[-1]) + 1, int(cols[0]), int(cols[-1]) + 1


def place(channel: np.ndarray, box: tuple[int, int, int, int], size: int, fill=0.0) -> np.ndarray:
    top, bottom, left, right = box
    crop = channel[top:bottom, left:right]
    h, w = crop.shape[:2]
    scale = SPAN * size / max(w, h)
    nw, nh = max(1, round(w * scale)), max(1, round(h * scale))
    if crop.ndim == 2:
        img = Image.fromarray((crop * 255).astype(np.uint8), 'L')
    else:
        img = Image.fromarray(crop.astype(np.uint8), 'RGB')
    resized = np.asarray(img.resize((nw, nh), Image.BOX)).astype(np.float64)
    out = np.empty((size, size) + crop.shape[2:], dtype=np.float64)
    out[:] = fill
    y, x = (size - nh) // 2, (size - nw) // 2
    out[y:y + nh, x:x + nw] = resized
    return out


def steepen(alpha: np.ndarray) -> np.ndarray:
    a = alpha / 255.0
    return np.clip((a - 0.5) * 1.35 + 0.5, 0.0, 1.0)


def white(alpha: np.ndarray) -> Image.Image:
    rgba = np.zeros(alpha.shape + (4,), dtype=np.uint8)
    rgba[..., :3] = 255
    rgba[..., 3] = np.round(alpha * 255).astype(np.uint8)
    return Image.fromarray(rgba, 'RGBA')


def main(src_dir: Path) -> None:
    out_dir = ROOT
    master_dir = ROOT / 'source'
    for avatar, name in SOURCES.items():
        rgb = np.asarray(Image.open(src_dir / name).convert('RGB'))
        ink, accent = masks(rgb)
        box = bbox(ink + accent)
        for suffix, size in SIZES.items():
            ink_a = steepen(place(ink, box, size))
            accent_a = steepen(place(accent, box, size))
            white(ink_a).save(out_dir / f'{avatar}-ink{suffix}.png', optimize=True)
            white(accent_a).save(out_dir / f'{avatar}-accent{suffix}.png', optimize=True)
        bg = np.median(rgb[:16, :16].reshape(-1, 3), axis=0)
        master = place(rgb, box, MASTER, fill=bg)
        Image.fromarray(np.clip(master, 0, 255).astype(np.uint8), 'RGB').save(master_dir / f'{avatar}.png', optimize=True)
        print(avatar, 'box', box, 'accent px', int((accent > 0.5).sum()))


if __name__ == '__main__':
    main(Path(sys.argv[1] if len(sys.argv) > 1 else '/tmp/seals'))
