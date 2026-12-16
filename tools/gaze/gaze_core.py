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
