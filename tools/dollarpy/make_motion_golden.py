"""Writes tests/fixtures/motion-golden.json: made-up fingertip tracks and the frames the Python Segmenter cuts out of them.
src/recognition/motionSegment.ts must cut exactly the same (tests/motion-segment.test.ts). Generated data only: it proves the
two implementations agree and that the rules do what they say, not how well they work on real hands.
Run again only when the cutting rules change on purpose:  python tools/dollarpy/make_motion_golden.py"""
import json
import math
import random
from pathlib import Path

from dollar_logic import COOLDOWN_MS, MOTION, Segmenter

FPS = 30
DT = 1000 / FPS
W = H = 1000
PALM = 100.0  # pixels


def landmarks(x: float, y: float) -> list:
    lm = [(0.5, 0.5)] * 21
    lm = list(lm)
    lm[0] = (0.2, 0.9)  # wrist
    lm[9] = (0.2, 0.9 - PALM / H)  # middle knuckle: palm size = PALM px
    lm[8] = (x / W, y / H)  # index tip
    return lm


def still(ms, x, y, noise=0.0, rng=None):
    n = int(round(ms / DT))
    return [(x + (rng.gauss(0, noise) if rng else 0), y + (rng.gauss(0, noise) if rng else 0)) for _ in range(n)]


def zigzag(ms, x, y, size=150.0):
    """a Z: right, down-left, right"""
    n = int(round(ms / DT))
    pts = []
    for i in range(1, n + 1):
        u = i / n
        if u < 1 / 3:
            pts.append((x + size * 3 * u, y))
        elif u < 2 / 3:
            v = (u - 1 / 3) * 3
            pts.append((x + size - size * v, y + size * v))
        else:
            v = (u - 2 / 3) * 3
            pts.append((x + size * v, y + size))
    return pts


def wiggle(ms, x, y, amp, period_ms=300.0):
    n = int(round(ms / DT))
    return [(x + amp * math.sin(2 * math.pi * (i * DT) / period_ms), y) for i in range(1, n + 1)]


def tracks():
    rng = random.Random(3)
    out = {}
    p = still(600, 300, 300, 0.4, rng)
    p += zigzag(700, *p[-1])
    p += still(700, *p[-1], 0.4, rng)
    out["one letter between two holds"] = p
    p = [(100 + 4.0 * i * DT / 1000 * PALM, 500) for i in range(int(1000 / DT))]  # 4 palm sizes a second from the first frame
    p += still(700, *p[-1])
    out["hand travelling into place, no hold first"] = p
    p = still(500, 500, 500)
    p.append((540, 500))
    p += still(500, 500, 500)
    out["one jumpy landmark frame"] = p
    p = still(400, 500, 500)
    p += wiggle(400, 500, 500, 4.0, 100)
    p += still(600, *p[-1])
    out["fast tremor (filtered out)"] = p
    p = still(400, 500, 500)
    p += wiggle(330, 500, 500, 16, 330)
    p += still(600, *p[-1])
    out["a small twitch: fast enough but too little path"] = p
    p = still(400, 200, 200, 0.3, rng)
    p += zigzag(600, *p[-1])
    p += still(1300, *p[-1], 0.3, rng)
    p += zigzag(600, *p[-1], 120)
    p += still(700, *p[-1], 0.3, rng)
    out["two letters with a pause"] = p
    p = still(400, 500, 500)
    p += wiggle(2800, 500, 500, 60, 500)
    p += still(700, *p[-1])
    out["too long for one sign"] = p
    p = still(1500, 400, 400, 1.0, rng)
    out["still hand with camera noise"] = p
    p = still(400, 500, 500)
    p += wiggle(200, 500, 500, 40, 200)
    p += still(600, *p[-1])
    out["too short"] = p
    return out


def run(points):
    seg = Segmenter()
    segments, rejects = [], []
    for i, (x, y) in enumerate(points):
        t = i * DT
        _, path = seg.feed(t, landmarks(x, y), W, H)
        if seg.just_rejected and (not rejects or rejects[-1] != seg.just_rejected):
            rejects.append(seg.just_rejected)
        if path is not None:
            s = seg.last_segment
            segments.append({"start": s["start_ms"], "end": s["end_ms"], "frames": s["frames"], "length": round(s["length_palms"], 6)})
    return segments, rejects


if __name__ == "__main__":
    data = {"fps": FPS, "palm": PALM, "cooldown_ms": COOLDOWN_MS, "motion": MOTION, "tracks": []}
    for name, pts in tracks().items():
        segs, rej = run(pts)
        data["tracks"].append({"name": name, "points": [[round(x, 4), round(y, 4)] for x, y in pts], "segments": segs, "rejects": rej})
        print(f"{name}: {len(segs)} segment(s) {segs and [(round(s['start']), round(s['end']), s['frames']) for s in segs]} rejects={rej}")
    dest = Path(__file__).resolve().parents[2] / "tests/fixtures/motion-golden.json"
    dest.write_text(json.dumps(data))
    print("wrote", dest, dest.stat().st_size, "bytes")
