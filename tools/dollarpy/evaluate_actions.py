#!/usr/bin/env python3
"""Leave-one-person-out check of recorded templates (body actions or letters), the same way ml/evaluate.py measures letters.

    python tools/dollarpy/evaluate_actions.py ana.json bea.json carl.json      # one templates file PER PERSON

Each file is held out in turn; the recogniser is built from the other people's files and has to name every template of the
held-out person. Output: a confusion table with counts ("7 of 10", never a percentage claim) and how many matches were below
--min-score (the live tool would call those "unknown"). With ONE file only, leave-one-template-out is used and the result is
marked OPTIMISTIC: the same person's other takes are in the training set, so it says little about a new person."""
from __future__ import annotations

import argparse
import sys
from collections import Counter, defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))

from dollar_logic import MOTION, TemplateError, build_recognizer, load_templates  # noqa: E402


def evaluate(people: dict, min_score: float):
    """people: {name: [(label, movement), ...]} -> (confusion {true: Counter(pred)}, n, unknown, mode)"""
    conf: dict = defaultdict(Counter)
    n = unknown = 0
    names = list(people)
    if len(names) >= 2:
        mode = "leave-one-person-out"
        folds = [([t for o in names if o != name for t in people[o]], people[name]) for name in names]
    else:
        mode = "leave-one-template-out (OPTIMISTIC: same person in training)"
        only = people[names[0]]
        folds = [(only[:i] + only[i + 1:], [only[i]]) for i in range(len(only))]
    for train, test in folds:
        if not train:
            continue
        rec = build_recognizer(train)
        for label, mv in test:
            pred, score = rec.recognize(mv)
            n += 1
            if pred is None or score < min_score:
                unknown += 1
            conf[label][pred or "-"] += 1
    return conf, n, unknown, mode


def report(conf, n, unknown, mode) -> str:
    labels = sorted(conf)
    preds = sorted({p for c in conf.values() for p in c} | set(labels))
    corner = "true \\ predicted"  # not inside the f-string: a backslash there needs Python 3.12
    w = max(len(x) for x in preds + labels + [corner])
    lines = [f"{mode}: {n} templates tested", "", f"{corner:<{w}}  " + "  ".join(f"{p:>{w}}" for p in preds)]
    for l in labels:
        lines.append(f"{l:<{w}}  " + "  ".join(f"{conf[l][p]:>{w}}" for p in preds))
    lines.append("")
    for l in labels:
        tot = sum(conf[l].values())
        lines.append(f"{l}: {conf[l][l]} of {tot} named correctly")
    lines.append(f"below the live threshold (would be 'unknown'): {unknown} of {n}")
    return "\n".join(lines)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("files", nargs="+", help="one templates file per person")
    ap.add_argument("--min-score", type=float, default=MOTION["min_score"])
    a = ap.parse_args(argv)
    try:
        people = {Path(f).stem: load_templates(f)[0] for f in a.files}
    except TemplateError as e:
        print(f"error: {e}", file=sys.stderr)
        return 2
    conf, n, unknown, mode = evaluate(people, a.min_score)
    if not n:
        print("nothing to test (need at least 2 templates)", file=sys.stderr)
        return 1
    print(report(conf, n, unknown, mode))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
