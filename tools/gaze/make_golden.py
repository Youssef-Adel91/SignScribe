"""Writes tests/fixtures/gaze-golden.json: generated samples and what gaze_core.py computes from them.
src/gaze/core.ts must reproduce these numbers (tests/gaze-core.test.ts). Generated data only: it proves the two
implementations agree, not that the gaze is accurate. Run again only when the maths changes on purpose."""
import json
import math
from pathlib import Path

import numpy as np

from gaze_core import LM, compensate, distance_ratio, expand, eye_features, fit_with_lambda, predict  # noqa: F401

rng = np.random.default_rng(7)
dots = [(x, y) for y in (0.1, 0.5, 0.9) for x in (0.1, 0.5, 0.9)]
rows, xy, groups = [], [], []
for g, (x, y) in enumerate(dots):
    for _ in range(5):
        u = 0.30 * (x - 0.5) + rng.normal(0, 0.004)
        v = 0.20 * (y - 0.5) + 0.03 * (x - 0.5) ** 2 + rng.normal(0, 0.004)
        yaw = 0.05 * (x - 0.5) + rng.normal(0, 0.01)
        pitch = 0.04 * (y - 0.5) + rng.normal(0, 0.01)
        rows.append([u, v, yaw, pitch])
        xy.append([x, y])
        groups.append(g)
F, XY = np.array(rows), np.array(xy)
out = {"samples": [{"f": r, "x": p[0], "y": p[1], "group": g} for r, p, g in zip(rows, xy, groups)], "cases": []}
queries = [[0.0, 0.0, 0.0, 0.0], [0.1, 0.05, 0.02, 0.01], [-0.12, 0.08, -0.03, 0.02]]
for lam, quad in [(0.1, False), (1.0, True)]:
    m = fit_with_lambda(F, XY, lam, quad)
    out["cases"].append({
        "lambda": lam, "quad": quad,
        "wx": m.wx.tolist(), "wy": m.wy.tolist(),
        "queries": queries, "predictions": predict(m, np.array(queries)).tolist(),
    })
out["distance"] = [
    {"ref": r, "scale": sc, "ratio": distance_ratio(r, sc), "p": p, "out": list(compensate(p, distance_ratio(r, sc)))}
    for r, sc, p in [(0.2, 0.2, (0.8, 0.3)), (0.2, 0.4, (0.9, 0.9)), (0.2, 0.1, (0.1, 0.4)), (0.2, 0.001, (0.7, 0.7)), (0.0, 0.2, (0.7, 0.7))]
]
# made-up faces: only the points the features read are set (the rest sit in the middle); stored sparsely
faces = []
for iris_dx, iris_dy, nose_dx, roll in [(0.0, 0.0, 0.0, 0.0), (0.22, -0.1, 0.05, 0.0), (-0.15, 0.12, -0.08, 0.2), (0.1, 0.05, 0.02, -0.15)]:
    pts = {}
    c, s_ = math.cos(roll), math.sin(roll)
    rot = lambda x, y: (0.5 + (x - 0.5) * c - (y - 0.4) * s_, 0.4 + (x - 0.5) * s_ + (y - 0.4) * c)  # noqa: E731
    for cx, iris, outer, inner, up, lo, flip in [
        (0.4, LM["right_iris"], LM["right_outer"], LM["right_inner"], LM["right_upper"], LM["right_lower"], False),
        (0.6, LM["left_iris"], LM["left_outer"], LM["left_inner"], LM["left_upper"], LM["left_lower"], True),
    ]:
        a, b = (cx + 0.03, cx - 0.03) if flip else (cx - 0.03, cx + 0.03)
        pts[outer], pts[inner] = rot(a, 0.4), rot(b, 0.4)
        pts[up], pts[lo] = rot(cx, 0.391), rot(cx, 0.409)
        pts[iris] = rot(cx + iris_dx * 0.06, 0.4 + iris_dy * 0.06)
    pts[LM["cheek_right"]], pts[LM["cheek_left"]] = (0.3, 0.5), (0.7, 0.5)
    pts[LM["forehead"]], pts[LM["chin"]], pts[LM["nose"]] = (0.5, 0.3), (0.5, 0.7), (0.5 + nose_dx * 0.4, 0.52)
    pts = {i: (round(p[0], 9), round(p[1], 9)) for i, p in pts.items()}  # the file stores 9 decimals: compute from those
    full = [(0.5, 0.5)] * 478
    for i, p in pts.items():
        full[i] = p
    faces.append({"points": {str(i): [round(p[0], 9), round(p[1], 9)] for i, p in pts.items()}, "w": 1280, "h": 720,
                  "features": eye_features(full, 1280, 720)})
out["faces"] = faces
dest = Path(__file__).resolve().parents[2] / "tests/fixtures/gaze-golden.json"
dest.parent.mkdir(parents=True, exist_ok=True)
dest.write_text(json.dumps(out))
print("wrote", dest, dest.stat().st_size, "bytes")
