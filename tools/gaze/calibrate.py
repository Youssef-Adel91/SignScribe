"""Offline tools for the gaze calibration files that the app's gaze panel (?gaze=1) exports.

    python tools/gaze/calibrate.py fit calibration.csv            # rows: u,v,yaw,pitch,tx,ty,group  -> model + leave-one-dot-out error
    python tools/gaze/calibrate.py accuracy trials.csv --width 1920 --height 1080 --screen-cm 34 --distance-cm 60 [--corrected]
                                                                   # rows: tx,ty,ex,ey (+ cx,cy,ratio) (parts of the screen) -> mean/median px and degrees;
                                                                   # --corrected uses cx,cy (the estimate after the distance correction)

The files hold numbers only (no picture, no face), but they still describe one person's eyes: do not commit them.
"""
from __future__ import annotations

import argparse
import csv
import json
import sys

import numpy as np

from gaze_core import fit_gaze, accuracy


def read_rows(path: str, cols: list[str]) -> np.ndarray:
    with open(path, newline="") as f:
        r = csv.DictReader(f)
        missing = [c for c in cols if c not in (r.fieldnames or [])]
        if missing:
            raise SystemExit(f"{path}: missing columns {missing}; has {r.fieldnames}")
        return np.array([[float(row[c]) for c in cols] for row in r], dtype=float).reshape(-1, len(cols))


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    f = sub.add_parser("fit")
    f.add_argument("csv")
    f.add_argument("--aspect", type=float, default=16 / 9)
    f.add_argument("--out", help="write the model as JSON")
    a = sub.add_parser("accuracy")
    a.add_argument("csv")
    a.add_argument("--width", type=int, required=True)
    a.add_argument("--height", type=int, required=True)
    a.add_argument("--screen-cm", type=float, required=True, help="width of the screen in cm")
    a.add_argument("--corrected", action="store_true", help="use cx,cy (after the distance correction) instead of ex,ey")
    a.add_argument("--distance-cm", type=float, required=True, help="eyes to screen in cm")
    args = ap.parse_args(argv)
    if args.cmd == "fit":
        d = read_rows(args.csv, ["u", "v", "yaw", "pitch", "tx", "ty", "group"])
        res = fit_gaze(d[:, :4], d[:, 4:6], d[:, 6].astype(int), args.aspect)
        if res is None:
            print("not enough calibration data (need 20+ rows from 5+ dots)")
            return 1
        m, err = res
        print(f"lambda={m.lam} quad={m.quad} leave-one-dot-out error={err:.3f} screen widths")
        if args.out:
            json.dump({k: (v.tolist() if hasattr(v, 'tolist') else v) for k, v in m.__dict__.items()}, open(args.out, "w"))
        return 0
    t = read_rows(args.csv, ["tx", "ty", "cx", "cy"] if args.corrected else ["tx", "ty", "ex", "ey"])
    r = accuracy(t, args.width, args.height, args.screen_cm, args.distance_cm)
    if r is None:
        print("no trials")
        return 1
    print(f"n={r['n']} mean={r['mean_px']:.0f}px median={r['median_px']:.0f}px mean={r['mean_deg']:.2f} degrees")
    return 0


if __name__ == "__main__":
    sys.exit(main())
