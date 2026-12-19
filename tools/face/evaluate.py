"""Tune on a calibration folder OR count predictions at a fixed cutoff on fresh photos."""

from argparse import ArgumentParser
from collections import Counter
from pathlib import Path

from enroll import photos
from identify import UNKNOWN, FaceError, Models, classify, cutoff, decode, nearest
from profiles import Profiles


def observations(folder, gallery, models):
    groups = sorted(gallery) + [UNKNOWN]
    if {p.name for p in folder.iterdir() if p.is_dir()} != set(groups):
        raise ValueError("Use one folder per enrolled ID and one folder named unknown.")
    results = []
    for actual in groups:
        images = photos(folder / actual)
        if not images:
            raise ValueError(f"Missing photos for {actual}.")
        for path in images:
            try:
                face = models.crop(decode(path.read_bytes()))
                match = nearest(models.embedding(face), gallery)
            except FaceError:
                match = None
            results.append((actual, match))
    return results


def table(rows, threshold):
    return Counter(
        (truth, classify(match, threshold) if match else "[unreadable]")
        for truth, match in rows
    )


def tune(rows):
    if not all(
        any(
            (truth == UNKNOWN) == outsider and match and match[0] < 2
            for truth, match in rows
        )
        for outsider in [False, True]
    ):
        raise ValueError("Need usable known and unknown examples.")
    # Prefer no false accepts. Among ties, accept the most correct matches,
    # then use the smallest cutoff. Never propose a reject-everyone solution.
    candidates = []
    for i in range(1, 101):
        threshold = i / 100
        counts = table(rows, threshold)
        accepted = [
            (a, b, n)
            for (a, b), n in counts.items()
            if b not in (UNKNOWN, "[unreadable]")
        ]
        wrong = sum(n for a, b, n in accepted if a != b)
        correct = sum(n for a, b, n in accepted if a == b)
        if correct:
            candidates.append((wrong, -correct, threshold))
    if not candidates:
        raise ValueError("No correct matches. Check the samples before tuning.")
    return min(candidates)[2]


def print_table(rows, gallery, threshold):
    counts = table(rows, threshold)
    groups = sorted(gallery) + [UNKNOWN]
    columns = groups + ["[unreadable]"]
    print(f"Cosine distance < {threshold:g}")
    print("Actual / predicted", *columns, sep="\t")
    for truth in groups:
        print(truth, *(counts[truth, pred] for pred in columns), sep="\t")
    print("Total attempts", len(rows))


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--tune", action="store_true")
    mode.add_argument("--threshold", type=cutoff)
    args = parser.parse_args()
    gallery = Profiles().read()
    if not gallery:
        parser.error("Enroll people before evaluating.")
    try:
        rows = observations(args.folder, gallery, Models())
        if args.tune:
            print(
                "Calibration only. Repeat on independent test photos with --threshold."
            )
        print_table(rows, gallery, tune(rows) if args.tune else args.threshold)
    except ValueError as exc:
        parser.error(str(exc))
