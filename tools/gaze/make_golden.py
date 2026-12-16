"""Writes tests/fixtures/gaze-golden.json: generated samples and what gaze_core.py computes from them.
src/gaze/core.ts must reproduce these numbers (tests/gaze-core.test.ts). Generated data only: it proves the two
implementations agree, not that the gaze is accurate. Run again only when the maths changes on purpose."""
import json
from pathlib import Path

import numpy as np

from gaze_core import compensate, distance_ratio, expand, fit_with_lambda, predict  # noqa: F401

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
dest = Path(__file__).resolve().parents[2] / "tests/fixtures/gaze-golden.json"
dest.parent.mkdir(parents=True, exist_ok=True)
dest.write_text(json.dumps(out))
print("wrote", dest, dest.stat().st_size, "bytes")
