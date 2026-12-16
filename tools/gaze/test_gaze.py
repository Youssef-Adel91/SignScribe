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


# ---- calibration maths (gaze_core.py) ----
import json
from pathlib import Path

from gaze_core import accuracy, cv_error, expand, fit_gaze, fit_with_lambda, predict
import calibrate


def _synthetic(noise=0.003, seed=1):
    rng = np.random.default_rng(seed)
    rows, xy, g = [], [], []
    for i, (x, y) in enumerate([(a, b) for b in (0.1, 0.5, 0.9) for a in (0.1, 0.5, 0.9)]):
        for _ in range(6):
            rows.append([0.3 * (x - .5) + rng.normal(0, noise), 0.2 * (y - .5) + rng.normal(0, noise),
                         0.05 * (x - .5) + rng.normal(0, .01), 0.04 * (y - .5) + rng.normal(0, .01)])
            xy.append([x, y]); g.append(i)
    return np.array(rows), np.array(xy), np.array(g)


def test_fit_recovers_a_known_mapping_on_unseen_dots():
    F, XY, G = _synthetic()
    m, err = fit_gaze(F, XY, G)
    # leave-one-dot-out error (dots the model did not see) is small for a clean synthetic mapping: LOGIC test only
    assert err < 0.08
    p = predict(m, np.array([[0.3 * 0.2, 0.2 * -0.1, 0.01, -0.004]]))
    assert abs(p[0, 0] - 0.7) < 0.1 and abs(p[0, 1] - 0.4) < 0.1


def test_too_little_data_gives_none():
    F, XY, G = _synthetic()
    assert fit_gaze(F[:10], XY[:10], G[:10]) is None
    assert fit_gaze(F, XY, np.zeros_like(G)) is None


def test_noise_makes_cv_error_grow():
    a = fit_gaze(*_synthetic(0.001))[1]
    b = fit_gaze(*_synthetic(0.03))[1]
    assert b > a


def test_accuracy_pixels_and_degrees():
    t = np.array([[0.5, 0.5, 0.5, 0.5], [0.5, 0.5, 0.6, 0.5]])
    r = accuracy(t, 1000, 500, 40.0, 60.0)
    assert r["n"] == 2 and abs(r["mean_px"] - 50) < 1e-9 and abs(r["median_px"] - 50) < 1e-9
    # 50 px on a 1000 px / 40 cm screen = 2 cm at 60 cm
    assert abs(r["mean_deg"] - np.degrees(np.arctan(2 / 60))) < 1e-9
    assert accuracy(np.empty((0, 4)), 100, 100, 30, 60) is None


def test_calibrate_cli(tmp_path, capsys):
    F, XY, G = _synthetic()
    f = tmp_path / "c.csv"
    f.write_text("u,v,yaw,pitch,tx,ty,group\n" + "\n".join(",".join(map(str, [*r, *p, g])) for r, p, g in zip(F, XY, G)))
    assert calibrate.main(["fit", str(f)]) == 0
    assert "leave-one-dot-out" in capsys.readouterr().out
    t = tmp_path / "t.csv"
    t.write_text("tx,ty,ex,ey\n0.5,0.5,0.5,0.55\n")
    assert calibrate.main(["accuracy", str(t), "--width", "1000", "--height", "1000", "--screen-cm", "40", "--distance-cm", "60"]) == 0
    assert "n=1" in capsys.readouterr().out


def test_golden_file_matches_current_maths():
    g = json.loads((Path(__file__).resolve().parents[2] / "tests/fixtures/gaze-golden.json").read_text())
    F = np.array([s["f"] for s in g["samples"]]); XY = np.array([[s["x"], s["y"]] for s in g["samples"]])
    for c in g["cases"]:
        m = fit_with_lambda(F, XY, c["lambda"], c["quad"])
        assert np.allclose(m.wx, c["wx"]) and np.allclose(m.wy, c["wy"])
        assert np.allclose(predict(m, np.array(c["queries"])), c["predictions"])


def test_compensate_is_identity_at_the_calibration_distance_and_scales_the_offset():
    from gaze_core import compensate, distance_ratio

    assert compensate((0.8, 0.3), 1.0) == (0.8, 0.3)
    x, y = compensate((0.9, 0.9), 0.5)
    assert (round(x, 6), round(y, 6)) == (0.7, 0.7)
    assert distance_ratio(0.2, 0.4) == 0.5  # the face looks twice as big = twice as close
    assert distance_ratio(0.2, 0.001) == 4.0  # clamped
    assert distance_ratio(0.0, 0.2) == 1.0  # no reference: nothing to correct


def test_accuracy_cli_reads_the_corrected_columns(tmp_path, capsys):
    import calibrate

    f = tmp_path / "t.csv"
    f.write_text("tx,ty,ex,ey,cx,cy,ratio\n0.5,0.5,0.9,0.5,0.52,0.5,0.5\n")
    args = ["accuracy", str(f), "--width", "1000", "--height", "500", "--screen-cm", "30", "--distance-cm", "60"]
    assert calibrate.main(args) == 0
    raw = capsys.readouterr().out
    assert calibrate.main(args + ["--corrected"]) == 0
    fixed = capsys.readouterr().out
    assert "mean=400px" in raw and "mean=20px" in fixed
