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


def test_accuracy_table_one_row_per_person(tmp_path, capsys):
    import accuracy_table

    head = "tx,ty,ex,ey,cx,cy,ratio,w,h,screen_cm,distance_cm,person\n"
    a = tmp_path / "gaze-trials-P1.csv"
    a.write_text(head + "0.5,0.5,0.6,0.5,0.55,0.5,0.5,1000,500,30,60,P1\n0.5,0.5,0.7,0.5,0.6,0.5,0.5,1000,500,30,60,P1\n")
    b = tmp_path / "gaze-trials-P2.csv"
    b.write_text(head + "0.25,0.25,0.25,0.35,,,,1000,500,30,50,P2\n")
    out = tmp_path / "t.md"
    assert accuracy_table.main([str(a), str(b), "--out", str(out)]) == 0
    text = out.read_text()
    assert "| P1 | gaze-trials-P1.csv | 1000x500 | 2 | 150 | 150 | 15% |" in text
    assert "| 75 | 50% |" in text  # corrected mean and the distance ratio
    assert "| P2 | gaze-trials-P2.csv | 1000x500 | 1 | 50 | 50 | 5% |" in text and "| - | - |" in text
    assert "A-3 asks for at least 3 people" in capsys.readouterr().out


def test_accuracy_table_refuses_old_files(tmp_path):
    import accuracy_table
    import pytest

    f = tmp_path / "old.csv"
    f.write_text("tx,ty,ex,ey\n0.5,0.5,0.5,0.5\n")
    with pytest.raises(SystemExit):
        accuracy_table.main([str(f)])


# ---------------------------------------------------------------- run_gaze.py (A1, the Python estimate)
def _golden():
    import json
    from pathlib import Path

    return json.loads((Path(__file__).resolve().parents[2] / "tests/fixtures/gaze-golden.json").read_text())


def test_eye_features_match_the_golden_faces():
    from gaze_core import eye_features

    for f in _golden()["faces"]:
        full = [(0.5, 0.5)] * 478
        for i, p in f["points"].items():
            full[int(i)] = tuple(p)
        got = eye_features(full, f["w"], f["h"])
        assert np.allclose(got, f["features"], atol=1e-12)


def test_eye_features_skip_a_blink_and_no_face():
    from gaze_core import LM, eye_features

    f = _golden()["faces"][0]
    full = [(0.5, 0.5)] * 478
    for i, p in f["points"].items():
        full[int(i)] = tuple(p)
    full[LM["right_upper"]] = full[LM["right_lower"]]  # closed lid
    assert eye_features(full, f["w"], f["h"]) is None
    assert eye_features(None, 100, 100) is None
    assert eye_features(full[:100], 100, 100) is None


def test_one_euro_is_smooth_when_still_and_follows_a_jump():
    from gaze_core import OneEuro

    f = OneEuro(1.0, 0.5)
    xs = [f(0.5 + (0.01 if i % 2 else -0.01), i * 66) for i in range(30)]
    assert max(xs[10:]) - min(xs[10:]) < 0.01  # jitter of +-0.01 is calmed
    for i in range(30, 60):
        y = f(0.9, i * 66)
    assert abs(y - 0.9) < 0.02


def test_estimator_uses_the_calibration_model(tmp_path):
    import json

    from gaze_core import fit_with_lambda
    import run_gaze

    g = _golden()
    F = np.array([s["f"] for s in g["samples"]])
    XY = np.array([[s["x"], s["y"]] for s in g["samples"]])
    m = fit_with_lambda(F, XY, 0.1, False)
    path = tmp_path / "m.json"
    path.write_text(json.dumps({k: (v.tolist() if hasattr(v, "tolist") else v) for k, v in m.__dict__.items()}))
    est = run_gaze.Estimator(run_gaze.load_model(path))
    face = g["faces"][1]
    full = [(0.5, 0.5)] * 478
    for i, p in face["points"].items():
        full[int(i)] = tuple(p)
    p = est.step(full, face["w"], face["h"], 0)
    want = run_gaze.predict(m, np.array([face["features"]]))[0]
    assert np.allclose(p, want)
    assert est.step(None, 1, 1, 66) is None


def test_gaze_message_is_what_the_server_accepts():
    import run_gaze

    m = run_gaze.gaze_message(3, 0.41234, 5.0, demo=True)
    assert m == {"id": "g3", "type": "gaze", "x": 0.4123, "y": 2.0, "source": "run_gaze", "demo": True}


def test_simulate_writes_a_csv_that_heatmap_reads(tmp_path):
    import run_gaze
    from heatmap import load_points

    out = tmp_path / "g.csv"
    assert run_gaze.main(["--simulate", "--csv", str(out), "--screen", "800x600", "--seconds", "2"]) == 0
    pts = load_points(out)
    assert len(pts) == 30 and pts[:, 0].max() <= 800 and pts[:, 1].max() <= 600


def test_send_reaches_a_server(tmp_path):
    import json
    import socket
    import threading

    import run_gaze

    srv = socket.socket()
    srv.bind(("127.0.0.1", 0))
    srv.listen(1)
    port = srv.getsockname()[1]
    got = []

    def serve():
        c, _ = srv.accept()
        buf = b""
        with c:
            while len(got) < 15:
                chunk = c.recv(4096)
                if not chunk:
                    break
                buf += chunk
                while b"\n" in buf:
                    line, buf = buf.split(b"\n", 1)
                    msg = json.loads(line)
                    got.append(msg)
                    c.sendall((json.dumps({"id": msg["id"], "ok": True, "type": "gaze"}) + "\n").encode())

    th = threading.Thread(target=serve, daemon=True)
    th.start()
    assert run_gaze.main(["--simulate", "--send", "--port", str(port), "--seconds", "1"]) == 0
    th.join(2)
    srv.close()
    assert len(got) == 15 and all(m["type"] == "gaze" and m["demo"] is True for m in got)
