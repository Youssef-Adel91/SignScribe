"""Gaze calibration maths in Python (Phase IV, Person A). Same numbers as src/gaze/core.ts, proven by a golden file.

The browser records, for each calibration dot, rows of features [u, v, yaw, pitch] (see src/gaze/core.ts). This module fits
the ridge regression from those rows to screen positions, with the same leave-one-dot-out choice of lambda, and measures the
accuracy of a test. Features and positions are plain numbers: no face, no picture, nothing to identify a person.
"""
from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np

LAMBDAS = [1e-3, 1e-2, 1e-1, 1.0, 10.0]
FEATURE_NAMES = ["u", "v", "yaw", "pitch"]


@dataclass
class Model:
    mean: np.ndarray
    std: np.ndarray
    wx: np.ndarray
    wy: np.ndarray
    lam: float
    quad: bool


def expand(z: np.ndarray, quad: bool) -> np.ndarray:
    """z-scored features (n, k) -> [1, z..., (u^2, v^2, u*v if quad)]"""
    cols = [np.ones((z.shape[0], 1)), z]
    if quad:
        cols.append(np.stack([z[:, 0] ** 2, z[:, 1] ** 2, z[:, 0] * z[:, 1]], axis=1))
    return np.hstack(cols)


def ridge(X: np.ndarray, y: np.ndarray, lam: float) -> np.ndarray:
    """(X'X + lam I') w = X'y, the constant term is not penalised"""
    A = X.T @ X
    A[1:, 1:] += lam * np.eye(A.shape[0] - 1)
    return np.linalg.solve(A, X.T @ y)


def fit_with_lambda(F: np.ndarray, xy: np.ndarray, lam: float, quad: bool) -> Model:
    if len(F) < 6:
        raise ValueError("too few samples")
    mean = F.mean(axis=0)
    std = F.std(axis=0)
    std = np.where(std == 0, 1.0, std)
    X = expand((F - mean) / std, quad)
    return Model(mean, std, ridge(X, xy[:, 0], lam), ridge(X, xy[:, 1], lam), lam, quad)


def predict(m: Model, F: np.ndarray) -> np.ndarray:
    F = np.atleast_2d(F)
    X = expand((F - m.mean) / m.std, m.quad)
    return np.stack([X @ m.wx, X @ m.wy], axis=1)


def cv_error(F, xy, groups, lam, quad, aspect=16 / 9) -> float:
    """leave-one-dot-out mean distance, in screen widths"""
    gs = sorted(set(groups.tolist()))
    if len(gs) < 3:
        return math.inf
    total, n = 0.0, 0
    for g in gs:
        tr, te = groups != g, groups == g
        try:
            m = fit_with_lambda(F[tr], xy[tr], lam, quad)
        except (ValueError, np.linalg.LinAlgError):
            return math.inf
        p = predict(m, F[te])
        total += float(np.sum(np.hypot(p[:, 0] - xy[te, 0], (p[:, 1] - xy[te, 1]) / aspect)))
        n += int(te.sum())
    return total / n if n else math.inf


def fit_gaze(F, xy, groups, aspect=16 / 9):
    """-> (Model, cv_error) choosing lambda and linear/quadratic by leave-one-dot-out error; None if the data is too thin"""
    if len(F) < 20 or len(set(groups.tolist())) < 5:
        return None
    best = None
    for quad in (False, True):
        for lam in LAMBDAS:
            e = cv_error(F, xy, groups, lam, quad, aspect)
            if best is None or e < best[0]:
                best = (e, lam, quad)
    if best is None or not math.isfinite(best[0]):
        return None
    return fit_with_lambda(F, xy, best[1], best[2]), best[0]


def accuracy(trials: np.ndarray, w: int, h: int, screen_width_cm: float, distance_cm: float):
    """trials: rows [tx, ty, ex, ey] as parts of the screen -> n, mean px, median px, mean degrees"""
    if len(trials) == 0:
        return None
    d = np.hypot((trials[:, 2] - trials[:, 0]) * w, (trials[:, 3] - trials[:, 1]) * h)
    mean = float(d.mean())
    deg = math.degrees(math.atan(mean * (screen_width_cm / w) / distance_cm))
    return {"n": int(len(d)), "mean_px": mean, "median_px": float(np.median(d)), "mean_deg": deg}


def distance_ratio(ref_scale: float, scale: float) -> float:
    """distance now / distance at the calibration = scale at the calibration / scale now, clamped to 0.25..4 (mirror of core.ts)"""
    if not (ref_scale > 0 and scale > 0):
        return 1.0
    return min(4.0, max(0.25, ref_scale / scale))


def compensate(p, ratio: float, cx: float = 0.5, cy: float = 0.5):
    """scale an estimate's offset from the screen centre by the distance ratio (mirror of core.ts; a hypothesis, see docs/GAZE.md)"""
    return (cx + (p[0] - cx) * ratio, cy + (p[1] - cy) * ratio)


# ---------------------------------------------------------------- features from the face mesh (mirror of src/gaze/core.ts)
# MediaPipe face mesh indices (478 points with the iris). Right/left = the person's own side.
LM = {
    "right_iris": 468, "left_iris": 473,
    "right_outer": 33, "right_inner": 133, "right_upper": 159, "right_lower": 145,
    "left_outer": 263, "left_inner": 362, "left_upper": 386, "left_lower": 374,
    "nose": 1, "cheek_right": 234, "cheek_left": 454, "forehead": 10, "chin": 152,
}
BLINK_OPEN = 0.12


def eye_features(lm, w: float, h: float):
    """[u, v, yaw, pitch] from 478 landmarks (x, y[, z] in picture units), or None (no face, a blink). Same maths as eyeFeatures."""
    if lm is None or len(lm) < 478 or w <= 0 or h <= 0:
        return None
    px = lambda i: (lm[i][0] * w, lm[i][1] * h)  # noqa: E731

    def eye(iris, a, b, up, lo):
        A, B, I, U, L = px(a), px(b), px(iris), px(up), px(lo)
        ax = (B[0] - A[0], B[1] - A[1]) if A[0] <= B[0] else (A[0] - B[0], A[1] - B[1])
        width = math.hypot(*ax)
        if width < 1e-6:
            return None
        mid = ((A[0] + B[0]) / 2, (A[1] + B[1]) / 2)
        if math.hypot(U[0] - L[0], U[1] - L[1]) / width < BLINK_OPEN:
            return None
        lid_mid = ((U[0] + L[0]) / 2, (U[1] + L[1]) / 2)
        return ((I[0] - mid[0]) * ax[0] + (I[1] - mid[1]) * ax[1]) / (width * width), (I[1] - lid_mid[1]) / width

    r = eye(LM["right_iris"], LM["right_outer"], LM["right_inner"], LM["right_upper"], LM["right_lower"])
    l_ = eye(LM["left_iris"], LM["left_outer"], LM["left_inner"], LM["left_upper"], LM["left_lower"])
    if not r or not l_:
        return None
    n, cr, cl, fo, ch = px(LM["nose"]), px(LM["cheek_right"]), px(LM["cheek_left"]), px(LM["forehead"]), px(LM["chin"])
    face_w, face_h = abs(cl[0] - cr[0]), abs(ch[1] - fo[1])
    if face_w < 1e-6 or face_h < 1e-6:
        return None
    yaw = (n[0] - (cr[0] + cl[0]) / 2) / face_w
    pitch = (n[1] - (fo[1] + ch[1]) / 2) / face_h
    return [(r[0] + l_[0]) / 2, (r[1] + l_[1]) / 2, yaw, pitch]


def load_model(path) -> Model:
    """the JSON written by `calibrate.py fit --out` (from the app's Calibration CSV)"""
    import json

    d = json.load(open(path))
    return Model(np.array(d["mean"]), np.array(d["std"]), np.array(d["wx"]), np.array(d["wy"]), float(d["lam"]), bool(d["quad"]))


class OneEuro:
    """The One-Euro filter (Casiez et al. 2012), as src/vision/pointer.ts uses it: smooth when still, quick when moving."""

    def __init__(self, min_cutoff: float = 1.0, beta: float = 0.5, d_cutoff: float = 1.0):
        self.min_cutoff, self.beta, self.d_cutoff = min_cutoff, beta, d_cutoff
        self.x = self.dx = self.t = None

    @staticmethod
    def _alpha(cutoff: float, dt: float) -> float:
        tau = 1.0 / (2 * math.pi * cutoff)
        return 1.0 / (1.0 + tau / dt)

    def __call__(self, x: float, t_ms: float) -> float:
        if self.x is None or self.t is None or t_ms <= self.t:
            self.x, self.dx, self.t = x, 0.0, t_ms
            return x
        dt = (t_ms - self.t) / 1000
        dx = (x - self.x) / dt
        self.dx = self.dx + self._alpha(self.d_cutoff, dt) * (dx - self.dx)
        cutoff = self.min_cutoff + self.beta * abs(self.dx)
        self.x = self.x + self._alpha(cutoff, dt) * (x - self.x)
        self.t = t_ms
        return self.x
