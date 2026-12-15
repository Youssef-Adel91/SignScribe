import numpy as np
from PIL import Image

from heatmap import colourise, density, load_points, render


def test_peak_is_at_densest_point():
    pts = np.array([[100, 50]] * 30 + [[10, 10]] * 3 + [[180, 90]] * 3, dtype=float)
    d = density(pts, 200, 100, sigma=5)
    y, x = np.unravel_index(d.argmax(), d.shape)
    assert (x, y) == (100, 50)
    assert d.max() == 1.0


def test_points_outside_are_dropped_not_clipped():
    d = density(np.array([[500.0, 500.0], [-5.0, 3.0]]), 100, 100, sigma=3)
    assert d.max() == 0.0


def test_empty_input():
    assert density(np.empty((0, 2)), 50, 40).shape == (40, 50)


def test_load_points_skips_bad_rows(tmp_path):
    f = tmp_path / "p.csv"
    f.write_text("x,y\n10, 20\n\n30;40\nabc, 1\n5\n")
    assert load_points(f).tolist() == [[10.0, 20.0], [30.0, 40.0]]


def test_empty_area_is_transparent_and_hot_is_red():
    c = colourise(np.array([[0.0, 1.0]]))
    assert c[0, 0, 3] == 0
    assert tuple(c[0, 1, :3]) == (255, 0, 0)


def test_render_keeps_size():
    bg = Image.new("RGB", (64, 32), "white")
    assert render(np.array([[10.0, 10.0]]), bg).size == (64, 32)
