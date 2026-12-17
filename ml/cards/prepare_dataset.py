#!/usr/bin/env python3
"""Builds the YOLO training folder from photo SESSIONS, split by session, with class ids fixed to contexts.json.

One session = one sitting: one room, one light, one person holding the cards, one day. Put each session in its own folder
(a Roboflow "YOLOv8"/"YOLO11" export of that session works as it is):

    cards-photos/
      s01-livingroom-day/        images/*.jpg  labels/*.txt  [data.yaml]  [notes.txt]
      s02-lab-evening/           *.jpg *.txt next to each other also works
      ...

    python ml/cards/prepare_dataset.py --sessions cards-photos --out cards-dataset
    python ml/cards/prepare_dataset.py --sessions cards-photos --out cards-dataset --val s03-kitchen-night,s07-office

Or ONE export of a labelling tool (e.g. a Roboflow "YOLOv8"/"YOLO11" export with train/ valid/ test/ and data.yaml)
where every picture's file name STARTS with its session: s01_IMG_0001.jpg, s02_IMG_0456.jpg ... The tool's own split is
ignored; the session comes from the name (s + digits at the start). Optional notes, one line per session ("s01: kitchen,
lamp, 1 m") in a text file:

    python ml/cards/prepare_dataset.py --export roboflow-export --notes session-notes.txt --out cards-dataset

What it does, in order (it stops on any error, it never guesses):
1. Reads every session. If a session has a data.yaml (Roboflow writes one), its class NAMES are mapped onto the order of
   src/data/contexts.json: labelling tools number classes their own way (often alphabetically), and a silent mismatch is
   the classic card bug. Without data.yaml the ids must already be the contexts.json ids (--assume-contexts-ids).
2. Checks every label line (class exists, four numbers in 0..1) and that every picture has a label file (empty = no card).
3. Chooses the validation sessions (--val, or automatically: whole sessions until about --val-share of the pictures,
   preferring sessions that add classes the validation set does not have yet). Pictures of one session never end up on
   both sides.
4. Copies pictures and remapped labels to OUT/images/{train,val} and OUT/labels/{train,val} (file names get the session
   prefix), writes OUT/cards.yaml, OUT/split.json and OUT/DATASET.md (counts per class and session: the dataset
   description for the report).

The photos stay outside git (cards-photos/ and cards-dataset/ are in .gitignore and refused by the pre-commit hook).
"""
from __future__ import annotations

import argparse
import json
import re
import shutil
import sys
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from _common import classes  # noqa: E402

IMG = {".jpg", ".jpeg", ".png"}
SAFE = re.compile(r"[^A-Za-z0-9_-]+")


def read_names(yaml_path: Path) -> list | None:
    """Class names from a YOLO data.yaml: `names: [a, b]`, a `- a` list or `0: a` lines. None when absent."""
    if not yaml_path.is_file():
        return None
    text = yaml_path.read_text(encoding="utf-8")
    try:
        import yaml  # type: ignore

        data = yaml.safe_load(text) or {}
        names = data.get("names")
        if isinstance(names, dict):
            return [str(names[k]) for k in sorted(names, key=int)]
        if isinstance(names, list):
            return [str(n) for n in names]
        return None
    except ImportError:
        pass
    m = re.search(r"^names:\s*\[(.*?)\]", text, re.M | re.S)
    if m:
        return [n.strip().strip("'\"") for n in m.group(1).split(",") if n.strip()]
    lines = text.splitlines()
    out, inside = {}, False
    for line in lines:
        if re.match(r"^names:\s*$", line):
            inside = True
            continue
        if inside:
            mm = re.match(r"^\s+(\d+):\s*(.+)$", line) or None
            if mm:
                out[int(mm.group(1))] = mm.group(2).strip().strip("'\"")
                continue
            ml = re.match(r"^\s+-\s*(.+)$", line)
            if ml:
                out[len(out)] = ml.group(1).strip().strip("'\"")
                continue
            if line.strip():
                break
    return [out[k] for k in sorted(out)] if out else None


def norm(name: str) -> str:
    return re.sub(r"[^a-z0-9]", "", name.lower())


def session_files(folder: Path) -> list:
    """(picture, label path) pairs of one session, in either layout."""
    img_dir = folder / "images" if (folder / "images").is_dir() else folder
    lab_dir = folder / "labels" if (folder / "labels").is_dir() else folder
    pics = sorted(p for p in img_dir.rglob("*") if p.suffix.lower() in IMG and p.is_file())
    out = []
    for p in pics:
        rel = p.relative_to(img_dir).with_suffix(".txt")
        out.append((p, lab_dir / rel))
    return out


def build_remap(tool_names, names, where: str, assume_ids: bool, problems: list):
    """tool id -> contexts.json id, from the tool's class names; None when the ids are taken as they are."""
    if tool_names is None:
        if not assume_ids:
            problems.append(
                f"{where}: no data.yaml, so the class ids cannot be checked against contexts.json. "
                "Export with its data.yaml, or pass --assume-contexts-ids if you labelled with the contexts.json ids"
            )
        return None
    want = {norm(n): i for i, n in enumerate(names)}
    remap = {}
    for i, n in enumerate(tool_names):
        if norm(n) not in want:
            problems.append(f"{where}: class '{n}' in data.yaml is not one of the {len(names)} card classes ({', '.join(names)})")
        else:
            remap[i] = want[norm(n)]
    return remap


def parse_label(lab: Path, remap, names: list, where: str, problems: list) -> list:
    boxes = []
    for n, line in enumerate(lab.read_text(encoding="utf-8").splitlines(), 1):
        parts = line.split()
        if not parts:
            continue
        try:
            cid = int(parts[0])
            vals = [float(v) for v in parts[1:]]
        except ValueError:
            problems.append(f"{where}/{lab.name} line {n}: not '<class> <cx> <cy> <w> <h>'")
            continue
        if len(vals) != 4 or not all(0 <= v <= 1 for v in vals):
            problems.append(f"{where}/{lab.name} line {n}: four numbers between 0 and 1 are needed (polygons are not supported)")
            continue
        if remap is not None:
            if cid not in remap:
                problems.append(f"{where}/{lab.name} line {n}: class {cid} is not in data.yaml")
                continue
            cid = remap[cid]
        elif not 0 <= cid < len(names):
            problems.append(f"{where}/{lab.name} line {n}: class {cid} does not exist (0..{len(names) - 1})")
            continue
        boxes.append((cid, *vals))
    return boxes


def read_session(folder: Path, names: list, assume_ids: bool):
    """Returns (items, problems, info). items = [(picture, [(class id, cx, cy, w, h), ...])] with contexts.json ids."""
    problems = []
    remap = build_remap(read_names(folder / "data.yaml"), names, folder.name, assume_ids, problems)
    items = []
    for pic, lab in session_files(folder):
        if not lab.is_file():
            problems.append(f"{folder.name}: no label file for {pic.name} (an empty .txt means 'no card in this picture')")
            continue
        items.append((pic, parse_label(lab, remap, names, folder.name, problems)))
    notes = (folder / "notes.txt").read_text(encoding="utf-8").strip().splitlines()[0] if (folder / "notes.txt").is_file() else ""
    return items, problems, {"remapped": remap is not None, "notes": notes}


SESSION_PREFIX = re.compile(r"^(s\d+)(?=[_\-. ])", re.I)


def read_notes(path) -> dict:
    out = {}
    if path and Path(path).is_file():
        for line in Path(path).read_text(encoding="utf-8").splitlines():
            if ":" in line:
                k, v = line.split(":", 1)
                out[k.strip().lower()] = v.strip()
    return out


def read_export(root: Path, names: list, assume_ids: bool, notes: dict):
    """One labelling-tool export: pictures anywhere below root (images/ next to labels/, or flat), session from the name."""
    problems = []
    yaml_path = next(iter(sorted(root.glob("data.yaml"))), None) or next(iter(sorted(root.rglob("data.yaml"))), None)
    remap = build_remap(read_names(yaml_path) if yaml_path else None, names, root.name, assume_ids, problems)
    sessions: dict = {}
    pics = sorted(p for p in root.rglob("*") if p.suffix.lower() in IMG and p.is_file())
    for pic in pics:
        m = SESSION_PREFIX.match(pic.name)
        if not m:
            problems.append(f"{pic.relative_to(root)}: the file name must start with its session, e.g. s01_{pic.name}")
            continue
        sid = m.group(1).lower()
        lab = pic.parent.parent / "labels" / (pic.stem + ".txt") if pic.parent.name == "images" else pic.with_suffix(".txt")
        if not lab.is_file():
            problems.append(f"{pic.relative_to(root)}: no label file (an empty .txt means 'no card in this picture')")
            continue
        boxes = parse_label(lab, remap, names, sid, problems)
        sessions.setdefault(sid, {"items": [], "info": {"remapped": remap is not None, "notes": notes.get(sid, "")}})
        sessions[sid]["items"].append((pic, boxes))
    if not pics:
        problems.append(f"no pictures below {root}")
    return sessions, problems


def count(items, names) -> Counter:
    c = Counter()
    for _pic, boxes in items:
        for b in boxes:
            c[names[b[0]]] += 1
    return c


def choose_val(sessions: dict, names: list, share: float) -> list:
    """Whole sessions for validation: about `share` of the pictures, preferring sessions that bring classes val lacks.
    Deterministic (sorted by name), so the same folders give the same split."""
    total = sum(len(s["items"]) for s in sessions.values())
    if len(sessions) < 2:
        return []
    chosen, have, n = [], set(), 0
    order = sorted(sessions)
    while n < share * total and len(chosen) < len(sessions) - 1:
        def gain(k):
            return len(set(count(sessions[k]["items"], names)) - have)
        cand = [k for k in order if k not in chosen]
        best = max(cand, key=lambda k: (gain(k), -abs(n + len(sessions[k]["items"]) - share * total), [-ord(c) for c in k]))
        chosen.append(best)
        have |= set(count(sessions[best]["items"], names))
        n += len(sessions[best]["items"])
    return sorted(chosen)


def write_out(out: Path, sessions: dict, val: list, names: list) -> dict:
    for split in ("train", "val"):
        (out / "images" / split).mkdir(parents=True, exist_ok=True)
        (out / "labels" / split).mkdir(parents=True, exist_ok=True)
    per = {"train": Counter(), "val": Counter()}
    pics = {"train": 0, "val": 0}
    empty = {"train": 0, "val": 0}
    for name in sorted(sessions):
        split = "val" if name in val else "train"
        prefix = SAFE.sub("-", name)
        for pic, boxes in sessions[name]["items"]:
            stem = f"{prefix}__{SAFE.sub('-', pic.stem)}"
            shutil.copyfile(pic, out / "images" / split / (stem + pic.suffix.lower()))
            (out / "labels" / split / (stem + ".txt")).write_text(
                "".join(f"{b[0]} {b[1]:.6f} {b[2]:.6f} {b[3]:.6f} {b[4]:.6f}\n" for b in boxes), encoding="utf-8"
            )
            pics[split] += 1
            if not boxes:
                empty[split] += 1
            for b in boxes:
                per[split][names[b[0]]] += 1
    yaml = "path: " + str(out.resolve()).replace("\\", "/") + "\ntrain: images/train\nval: images/val\nnames:\n" + "".join(
        f"  {i}: {n}\n" for i, n in enumerate(names)
    )
    (out / "cards.yaml").write_text(yaml, encoding="utf-8")
    split_info = {
        "classes": names,
        "val_sessions": val,
        "train_sessions": sorted(k for k in sessions if k not in val),
        "pictures": pics,
        "no_card_pictures": empty,
        "boxes": {s: {n: per[s][n] for n in names} for s in per},
    }
    (out / "split.json").write_text(json.dumps(split_info, indent=2) + "\n", encoding="utf-8")
    return split_info


def report(sessions: dict, info: dict, names: list, min_per_class: int) -> str:
    rows = []
    for k in sorted(sessions):
        s = sessions[k]
        c = count(s["items"], names)
        split = "val" if k in info["val_sessions"] else "train"
        rows.append(
            f"| {k} | {split} | {len(s['items'])} | {sum(1 for _p, b in s['items'] if not b)} | {sum(c.values())} | "
            f"{'yes' if s['info']['remapped'] else 'no'} | {s['info']['notes'] or '-'} |"
        )
    cls_rows = []
    weak = []
    for n in names:
        tr, va = info["boxes"]["train"][n], info["boxes"]["val"][n]
        flag = []
        if tr + va < min_per_class:
            flag.append(f"fewer than {min_per_class}")
        if va == 0:
            flag.append("NOT IN VALIDATION")
        if flag:
            weak.append(n)
        cls_rows.append(f"| {n} | {tr} | {va} | {tr + va} | {', '.join(flag) or 'ok'} |")
    return "\n".join(
        [
            "# Card dataset (generated by ml/cards/prepare_dataset.py)",
            "",
            "Photos of the printed cards, labelled with YOLO boxes. Split **by session** (whole sessions go to validation), so "
            "near-identical neighbouring frames cannot be on both sides. These numbers describe the dataset; they are not a result.",
            "",
            f"Pictures: train {info['pictures']['train']} ({info['no_card_pictures']['train']} with no card), "
            f"validation {info['pictures']['val']} ({info['no_card_pictures']['val']} with no card).",
            "",
            "## Sessions",
            "| Session | Split | Pictures | No card | Boxes | Ids remapped from data.yaml | Notes |",
            "| --- | --- | --- | --- | --- | --- | --- |",
            *rows,
            "",
            "## Boxes per class",
            "| Class | Train | Validation | Total | Check |",
            "| --- | --- | --- | --- | --- |",
            *cls_rows,
            "",
            f"Classes to look at: {', '.join(weak) if weak else 'none'}.",
            "",
        ]
    )


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    src = ap.add_mutually_exclusive_group(required=True)
    src.add_argument("--sessions", type=Path, help="folder with one sub-folder per photo session")
    src.add_argument("--export", type=Path, help="one labelling-tool export; file names start with the session (s01_...)")
    ap.add_argument("--notes", type=Path, help="with --export: a text file with lines 's01: room, light, distance'")
    ap.add_argument("--out", required=True, type=Path, help="where the YOLO folder is written (must be empty or new)")
    ap.add_argument("--val", default="", help="comma-separated session folder names for validation (default: chosen automatically)")
    ap.add_argument("--val-share", type=float, default=0.2, help="share of pictures for validation when chosen automatically")
    ap.add_argument("--min-per-class", type=int, default=100, help="warn below this many boxes per class (the plan asks for 100)")
    ap.add_argument("--assume-contexts-ids", action="store_true", help="sessions without data.yaml use the contexts.json ids")
    a = ap.parse_args(argv)
    names = classes()
    source = a.sessions or a.export
    if not source.is_dir():
        print(f"error: {source} is not a folder", file=sys.stderr)
        return 2
    if a.out.exists() and any(a.out.iterdir()):
        print(f"error: {a.out} is not empty; choose a new folder (nothing is overwritten)", file=sys.stderr)
        return 2
    sessions, problems = {}, []
    if a.export:
        sessions, problems = read_export(a.export, names, a.assume_contexts_ids, read_notes(a.notes))
    else:
        folders = sorted(p for p in a.sessions.iterdir() if p.is_dir() and not p.name.startswith("."))
        if not folders:
            print(f"error: no session folders in {a.sessions}", file=sys.stderr)
            return 2
        for f in folders:
            items, prob, info = read_session(f, names, a.assume_contexts_ids)
            problems += prob
            sessions[f.name] = {"items": items, "info": info}
    if problems:
        print("\n".join(f"error: {p}" for p in problems[:40]), file=sys.stderr)
        if len(problems) > 40:
            print(f"... and {len(problems) - 40} more", file=sys.stderr)
        return 1
    val = [v.strip() for v in a.val.split(",") if v.strip()]
    unknown = [v for v in val if v not in sessions]
    if unknown:
        print(f"error: --val names sessions that do not exist: {', '.join(unknown)}", file=sys.stderr)
        return 2
    if not val:
        val = choose_val(sessions, names, a.val_share)
    if not val or len(val) == len(sessions):
        print("error: at least two sessions are needed (one for training, one for validation)", file=sys.stderr)
        return 1
    info = write_out(a.out, sessions, val, names)
    md = report(sessions, info, names, a.min_per_class)
    (a.out / "DATASET.md").write_text(md, encoding="utf-8")
    print(md)
    print(f"wrote {a.out / 'cards.yaml'}, split.json and DATASET.md")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
