"""Put the accuracy tests of several people in one table (rubric check A-3: raw numbers per person).

    python tools/gaze/accuracy_table.py gaze-trials-P1.csv gaze-trials-P2.csv gaze-trials-P3.csv [--out table.md]

Each file is what the gaze panel's "Test CSV" button saves (?gaze=1): one row per estimate during the 9-dot test, with the
screen size, the screen width and eye distance in cm, and the participant CODE (P1, P2...). The table gives, per person and
file: samples, mean and median error in pixels, as a part of the screen width, and in degrees (only as true as the distance
that was typed), plus the same after the distance correction when the file has it. Numbers only; still personal data: do not
commit the CSV files or the table with names in it.
"""
from __future__ import annotations

import argparse
import csv
import sys
from pathlib import Path

import numpy as np

from gaze_core import accuracy

NEED = ["tx", "ty", "ex", "ey", "w", "h", "screen_cm", "distance_cm"]


def read_file(path: Path) -> list[dict]:
    with open(path, newline="") as f:
        r = csv.DictReader(f)
        missing = [c for c in NEED if c not in (r.fieldnames or [])]
        if missing:
            raise SystemExit(f"{path}: missing columns {missing} (save it again with the panel's 'Test CSV' button)")
        return list(r)


def summarise(rows: list[dict], name: str, source: str) -> dict:
    first = rows[0]
    w, h = int(float(first["w"])), int(float(first["h"]))
    cm, dist = float(first["screen_cm"]), float(first["distance_cm"])
    raw = np.array([[float(r[k]) for k in ("tx", "ty", "ex", "ey")] for r in rows])
    out = {"person": name, "file": source, "screen": f"{w}x{h}", "distance_cm": dist, "raw": accuracy(raw, w, h, cm, dist)}
    if all(r.get("cx") not in (None, "") for r in rows):
        cor = np.array([[float(r["tx"]), float(r["ty"]), float(r["cx"]), float(r["cy"])] for r in rows])
        out["corrected"] = accuracy(cor, w, h, cm, dist)
        out["ratio"] = float(np.mean([float(r["ratio"]) for r in rows]))
    else:
        out["corrected"], out["ratio"] = None, None
    return out


def table(results: list[dict]) -> str:
    head = "| Person | File | Screen | Samples | Mean px | Median px | Share of width | Degrees (at cm) | Corrected mean px | Distance vs calibration |"
    lines = [head, "|" + "---|" * 10]
    for r in results:
        a, c = r["raw"], r["corrected"]
        width = int(r["screen"].split("x")[0])
        corrected = "-" if c is None else "%.0f" % c["mean_px"]
        ratio = "-" if r["ratio"] is None else "%.0f%%" % (100 * r["ratio"])
        lines.append(
            "| %s | %s | %s | %d | %.0f | %.0f | %.0f%% | %.2f (%g cm) | %s | %s |"
            % (r["person"], r["file"], r["screen"], a["n"], a["mean_px"], a["median_px"], 100 * a["mean_px"] / width,
               a["mean_deg"], r["distance_cm"], corrected, ratio)
        )
    return "\n".join(lines) + "\n"


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("csv", nargs="+", type=Path)
    ap.add_argument("--out", type=Path)
    args = ap.parse_args(argv)
    results = []
    for p in args.csv:
        rows = read_file(p)
        if not rows:
            print(f"{p}: no rows, skipped", file=sys.stderr)
            continue
        by: dict[str, list] = {}
        for r in rows:
            by.setdefault(r.get("person") or p.stem, []).append(r)
        results += [summarise(rs, who, p.name) for who, rs in by.items()]
    if not results:
        print("nothing to report")
        return 1
    text = table(results)
    print(text, end="")
    people = sorted({r["person"] for r in results})
    print(f"\n{len(people)} person(s): {', '.join(people)}" + ("" if len(people) >= 3 else "  (A-3 asks for at least 3 people)"))
    if args.out:
        args.out.write_text(text)
    return 0


if __name__ == "__main__":
    sys.exit(main())
