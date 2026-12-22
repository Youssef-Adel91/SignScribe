"""Reads a recorded card track (the JSON the card-tracks dev panel saves, docs/CARDS.md "Card tracks") for Person E.

    from card_track import load_card_track, to_dollar_points
    track = load_card_track("signscribe-card-track-swipe-....json")
    pts = to_dollar_points(track)            # [(x, y, 1), ...]  ->  dollarpy Point(x, y, 1)

A track holds the centre of one card's box over time (0..1 of the un-mirrored camera picture, y down) and the time in
ms since the recording started. No picture. The same checks as parseCardTrack in src/cards/trackFeed.ts."""
from __future__ import annotations

import json
from pathlib import Path

FORMAT = "signscribe-card-track"


def check_card_track(o) -> list:
    """Problems with a parsed track (empty list = fine)."""
    if not isinstance(o, dict):
        return ["not a JSON object"]
    problems = []
    if o.get("format") != FORMAT or o.get("version") != 1:
        problems.append(f"format must be '{FORMAT}' version 1")
    pts = o.get("points")
    if not isinstance(pts, list) or not pts:
        return problems + ["no points"]
    prev = -1.0
    for i, p in enumerate(pts):
        if not isinstance(p, dict):
            problems.append(f"point {i} is not an object")
            continue
        t = p.get("t")
        if not isinstance(t, (int, float)) or isinstance(t, bool) or t < prev:
            problems.append(f"point {i}: t must be a number of ms that never goes back")
        else:
            prev = t
        for k in ("x", "y", "w", "h"):
            v = p.get(k)
            if not isinstance(v, (int, float)) or isinstance(v, bool) or not 0 <= v <= 1:
                problems.append(f"point {i}: {k} must be between 0 and 1")
    return problems


def load_card_track(path) -> dict:
    """Loads and checks a track file; raises ValueError with the problems when it does not fit."""
    o = json.loads(Path(path).read_text(encoding="utf-8"))
    problems = check_card_track(o)
    if problems:
        raise ValueError(f"{path}: " + "; ".join(problems[:5]))
    return o


def to_dollar_points(track: dict, stroke: int = 1, flip_y: bool = False) -> list:
    """The path as (x, y, stroke) tuples for dollarpy's Point(x, y, stroke). flip_y=True makes y point up."""
    return [(p["x"], 1 - p["y"] if flip_y else p["y"], stroke) for p in track["points"]]
