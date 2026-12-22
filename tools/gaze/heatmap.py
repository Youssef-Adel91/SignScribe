"""Gaze heatmap (Phase IV, Person A).

Points (x, y in pixels of the screen) -> Gaussian density -> colour overlay on a
screenshot. Same idea as Lab 7 (data-6.csv + bg-image.png), written with numpy
and scipy only so every step can be explained.

    python tools/gaze/heatmap.py --csv data-6.csv --bg bg-image.png --out out.png

Gaze points are personal data: do not commit CSVs or output pictures.
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter


def load_points(path: str | Path) -> np.ndarray:
    """Read 'x, y' rows. Rows that are not two numbers are skipped."""
    rows = []
    for line in Path(path).read_text().splitlines():
        parts = line.replace(";", ",").split(",")
        if len(parts) < 2:
            continue
        try:
            rows.append((float(parts[0]), float(parts[1])))
        except ValueError:
            continue
    return np.asarray(rows, dtype=float).reshape(-1, 2)


def density(points: np.ndarray, width: int, height: int, sigma: float = 25.0) -> np.ndarray:
    """Count points per pixel, blur with a Gaussian, scale to 0..1.

    Points outside the screen are dropped (not clipped to the border, that
    would invent a hot edge). An empty input gives an all-zero map.
    """
    grid = np.zeros((height, width), dtype=float)
    if len(points):
        xs = np.round(points[:, 0]).astype(int)
        ys = np.round(points[:, 1]).astype(int)
        ok = (xs >= 0) & (xs < width) & (ys >= 0) & (ys < height)
        np.add.at(grid, (ys[ok], xs[ok]), 1.0)
    grid = gaussian_filter(grid, sigma=sigma, mode="constant")
    peak = grid.max()
    return grid / peak if peak > 0 else grid


def colourise(d: np.ndarray) -> np.ndarray:
    """0..1 -> RGBA (blue, green, yellow, red). Alpha grows with density so
    empty areas stay see-through."""
    stops = np.array([0.0, 0.33, 0.66, 1.0])
    rgb = np.array([[0, 0, 255], [0, 255, 0], [255, 255, 0], [255, 0, 0]], dtype=float)
    out = np.zeros(d.shape + (4,), dtype=np.uint8)
    for c in range(3):
        out[..., c] = np.interp(d, stops, rgb[:, c]).astype(np.uint8)
    out[..., 3] = np.clip(d * 1.6, 0, 1) * 170
    return out


def render(points: np.ndarray, bg: Image.Image, sigma: float = 25.0) -> Image.Image:
    bg = bg.convert("RGBA")
    d = density(points, bg.width, bg.height, sigma)
    return Image.alpha_composite(bg, Image.fromarray(colourise(d), "RGBA"))


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--csv", required=True)
    ap.add_argument("--bg", required=True, help="screenshot the points belong to")
    ap.add_argument("--out", required=True)
    ap.add_argument("--sigma", type=float, default=25.0, help="blur radius in pixels")
    a = ap.parse_args(argv)
    pts = load_points(a.csv)
    img = render(pts, Image.open(a.bg), a.sigma)
    img.convert("RGB").save(a.out)
    print(f"{len(pts)} points -> {a.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
