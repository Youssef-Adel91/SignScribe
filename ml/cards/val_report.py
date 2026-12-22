#!/usr/bin/env python3
"""Per-class precision, recall and mAP of a trained card detector on the held-out SESSIONS (check C-5).

    python ml/cards/val_report.py --weights runs/detect/train/weights/best.pt --data cards-dataset/cards.yaml --out cards-dataset

Runs ultralytics' validation on the `val` split of cards.yaml (whole photo sessions the model never saw) and writes:
  OUT/VALIDATION.md   the table for the report, titled "validation photos, not live"
  OUT/metrics.json    the same numbers, for `export_onnx.py --metrics` (they end up in cards.json)
A class is called weak when its recall or mAP50 is under --weak (default 0.8) or it has fewer than 20 boxes. The numbers
come only from the run; nothing is rounded up or filled in. Needs: pip install ultralytics
"""
from __future__ import annotations

import argparse
import datetime
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from _common import classes  # noqa: E402


def val_boxes(yaml_path: Path, names: list) -> dict:
    """Boxes per class in the val labels (counted from the files, not from the model)."""
    root = yaml_path.parent
    text = yaml_path.read_text(encoding="utf-8")
    for line in text.splitlines():
        if line.startswith("path:"):
            root = Path(line.split(":", 1)[1].strip())
    counts = {n: 0 for n in names}
    lab = root / "labels" / "val"
    for f in lab.glob("*.txt") if lab.is_dir() else []:
        for line in f.read_text(encoding="utf-8").splitlines():
            parts = line.split()
            if parts and parts[0].isdigit() and int(parts[0]) < len(names):
                counts[names[int(parts[0])]] += 1
    return counts


def build(per_class: dict, overall: dict, boxes: dict, names: list, weak: float, meta: dict) -> tuple:
    """(markdown, metrics dict). per_class[name] = {precision, recall, map50, map50_95} or missing (no val boxes)."""
    rows, weak_list = [], []
    for n in names:
        m = per_class.get(n)
        b = boxes.get(n, 0)
        if m is None:
            rows.append(f"| {n} | {b} | - | - | - | - | no validation boxes |")
            weak_list.append(n)
            continue
        is_weak = m["recall"] < weak or m["map50"] < weak or b < 20
        if is_weak:
            weak_list.append(n)
        rows.append(
            f"| {n} | {b} | {m['precision']:.3f} | {m['recall']:.3f} | {m['map50']:.3f} | {m['map50_95']:.3f} | "
            f"{'WEAK' if is_weak else 'ok'} |"
        )
    md = "\n".join(
        [
            "# Card detector: validation photos, not live",
            "",
            f"Weights `{meta['weights']}`, data `{meta['data']}`, run {meta['date']}. Validation = whole photo sessions that were "
            "not used for training (`split.json`). These are **photos**, not the live camera: the live check is C-6 (10 tries per card).",
            "",
            f"All classes: precision {overall['precision']:.3f}, recall {overall['recall']:.3f}, mAP50 {overall['map50']:.3f}, "
            f"mAP50-95 {overall['map50_95']:.3f}.",
            "",
            "| Class | Val boxes | Precision | Recall | mAP50 | mAP50-95 | Check |",
            "| --- | --- | --- | --- | --- | --- | --- |",
            *rows,
            "",
            f"Weak classes (recall or mAP50 under {weak}, or under 20 validation boxes): {', '.join(weak_list) if weak_list else 'none'}.",
            "",
        ]
    )
    metrics = {
        "kind": "validation photos, not live",
        **meta,
        "overall": overall,
        "perClass": {n: per_class.get(n) for n in names},
        "valBoxes": boxes,
        "weak": weak_list,
    }
    return md, metrics


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--weights", required=True, type=Path)
    ap.add_argument("--data", required=True, type=Path, help="cards.yaml from prepare_dataset.py")
    ap.add_argument("--out", required=True, type=Path)
    ap.add_argument("--imgsz", type=int, default=640)
    ap.add_argument("--weak", type=float, default=0.8)
    a = ap.parse_args(argv)
    try:
        from ultralytics import YOLO
    except ImportError:
        print("error: ultralytics is not installed (pip install ultralytics)", file=sys.stderr)
        return 2
    names = classes()
    r = YOLO(str(a.weights)).val(data=str(a.data), split="val", imgsz=a.imgsz, plots=False, verbose=False)
    box = r.box
    model_names = [r.names[i] for i in sorted(r.names)]
    if model_names != names:
        print(f"error: the model's classes {model_names} differ from src/data/contexts.json {names}", file=sys.stderr)
        return 1
    per_class = {}
    for k, ci in enumerate(box.ap_class_index):
        per_class[names[int(ci)]] = {
            "precision": float(box.p[k]),
            "recall": float(box.r[k]),
            "map50": float(box.ap50[k]),
            "map50_95": float(box.ap[k]),
        }
    overall = {"precision": float(box.mp), "recall": float(box.mr), "map50": float(box.map50), "map50_95": float(box.map)}
    meta = {"weights": str(a.weights), "data": str(a.data), "date": datetime.date.today().isoformat()}
    md, metrics = build(per_class, overall, val_boxes(a.data, names), names, a.weak, meta)
    a.out.mkdir(parents=True, exist_ok=True)
    (a.out / "VALIDATION.md").write_text(md, encoding="utf-8")
    (a.out / "metrics.json").write_text(json.dumps(metrics, indent=2) + "\n", encoding="utf-8")
    print(md)
    print(f"wrote {a.out / 'VALIDATION.md'} and {a.out / 'metrics.json'}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
