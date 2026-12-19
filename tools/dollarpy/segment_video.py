#!/usr/bin/env python3
"""Show which frames of a video ARE the moving sign (and why the other movements were not taken).

    python tools/dollarpy/segment_video.py --video J_take1.mp4 --plot cut.png [--strip frames.png]

The hand is tracked frame by frame (MediaPipe Hand Landmarker, as in templates_from_video.py) and the same `Segmenter` as the live
tool cuts the path: hold, then movement, then hold (docs/GAZE.md, "Moving signs"). Printed: every movement found with its first and
last frame and time, and every movement that was dropped with the reason. --plot draws the fingertip speed over time with the cut
frames shaded green and the start/stop thresholds; --strip saves small pictures of the frames, green border = part of the sign.
The pictures show a person: look at them, do not commit them.
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).parent))

from dollar_logic import MOTION, REJECT_ADVICE, Segmenter  # noqa: E402


def cut_frames(frames, fps: float, settle_ms: float = 1000.0) -> dict:
    """frames: (landmarks or None, w, h) per video frame. Returns {'segments': [{first, last, start_ms, end_ms, frames}],
    'rejects': [(frame, reason)], 'speed': [smoothed speed per frame or nan]}. Pure: tested without a video."""
    seg = Segmenter()
    dt = 1000.0 / fps
    out = {"segments": [], "rejects": [], "speed": []}
    items = list(frames)
    if items and items[-1][0] is not None:  # a video that ends mid-movement: hold the last picture so it can end
        items += [items[-1]] * int(settle_ms / dt)
    for i, (lm, w, h) in enumerate(items):
        t = i * dt
        _, path = seg.feed(t, lm, w, h)
        out["speed"].append(seg.last_speed if lm is not None else float("nan"))
        if seg.just_rejected:
            out["rejects"].append((i, seg.just_rejected))
        if path is not None:
            s = seg.last_segment
            out["segments"].append({
                "first": int(round(s["start_ms"] / dt)),
                "last": int(round(s["end_ms"] / dt)),
                "start_ms": s["start_ms"],
                "end_ms": s["end_ms"],
                "frames": s["frames"],
                "length_palms": s["length_palms"],
            })
    n = len(list(frames))
    out["speed"] = out["speed"][:n]
    out["segments"] = [s for s in out["segments"] if s["first"] < n]
    return out


def speed_plot(speed, segments, fps: float, width: int = 1000, height: int = 300) -> np.ndarray:
    """A BGR picture: speed over time (white), cut frames shaded green, start (orange) and stop (blue) thresholds."""
    img = np.full((height, width, 3), 24, np.uint8)
    n = max(1, len(speed))
    finite = [s for s in speed if s == s]
    top = max([MOTION["start_speed"] * 2] + finite) * 1.1
    x_of = lambda i: int(i / n * (width - 1))  # noqa: E731
    y_of = lambda v: int(height - 1 - min(v, top) / top * (height - 20))  # noqa: E731
    for s in segments:
        img[:, x_of(s["first"]): max(x_of(s["first"]) + 1, x_of(s["last"]))] = (40, 110, 40)
    for v, colour in ((MOTION["start_speed"], (0, 140, 255)), (MOTION["stop_speed"], (255, 140, 0))):
        img[y_of(v), :] = colour
    prev = None
    for i, v in enumerate(speed):
        if v != v:
            prev = None
            continue
        p = (x_of(i), y_of(v))
        if prev:
            _line(img, prev, p)
        prev = p
    return img


def _line(img, a, b):
    steps = max(abs(b[0] - a[0]), abs(b[1] - a[1]), 1)
    for k in range(steps + 1):
        x = int(round(a[0] + (b[0] - a[0]) * k / steps))
        y = int(round(a[1] + (b[1] - a[1]) * k / steps))
        img[max(0, y - 1): y + 1, x] = 255


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--video", required=True)
    ap.add_argument("--plot", help="PNG: speed over time, the cut frames in green")
    ap.add_argument("--strip", help="PNG: small pictures of every 2nd frame, green border = part of the sign")
    ap.add_argument("--model", help="hand_landmarker.task (default: public/models)")
    a = ap.parse_args(argv)
    if not Path(a.video).exists():
        print(f"error: {a.video} not found", file=sys.stderr)
        return 2
    import cv2

    from hand_tracker import DEFAULT_MODEL, HandTracker
    from templates_from_video import drop_jumps, video_frames

    tracker = HandTracker(a.model or DEFAULT_MODEL)
    try:
        frames, fps = video_frames(a.video, tracker)
    finally:
        tracker.close()
    frames, replaced = drop_jumps(frames)
    res = cut_frames(frames, fps)
    seen = sum(1 for lm, _, _ in frames if lm is not None)
    print(f"{a.video}: {len(frames)} frames at {fps:.1f} fps, hand seen in {seen}, {replaced} jumpy frame(s) replaced")
    for s in res["segments"]:
        print(f"  sign: frames {s['first']}-{s['last']} ({s['start_ms'] / 1000:.2f}-{s['end_ms'] / 1000:.2f} s), "
              f"{s['frames']} points, {s['length_palms']:.1f} palm sizes of path")
    last = None
    for i, why in res["rejects"]:
        if why != last:
            print(f"  frame {i}: movement not taken: {REJECT_ADVICE.get(why, why)}")
        last = why
    if not res["segments"]:
        print("  no sign found: is the hand visible, still for a moment before and after the movement?")
    if a.plot:
        cv2.imwrite(a.plot, speed_plot(res["speed"], res["segments"], fps))
        print(f"wrote {a.plot}")
    if a.strip:
        cap = cv2.VideoCapture(a.video)
        thumbs, i = [], 0
        inside = {k for s in res["segments"] for k in range(s["first"], s["last"] + 1)}
        while True:
            ok, fr = cap.read()
            if not ok:
                break
            if i % 2 == 0:
                t = cv2.resize(fr, (96, int(96 * fr.shape[0] / fr.shape[1])))
                t = cv2.copyMakeBorder(t, 4, 4, 4, 4, cv2.BORDER_CONSTANT, value=(60, 200, 60) if i in inside else (90, 90, 90))
                thumbs.append(t)
            i += 1
        cap.release()
        if thumbs:
            per = 12
            rows = [thumbs[k: k + per] for k in range(0, len(thumbs), per)]
            blank = np.zeros_like(thumbs[0])
            img = np.vstack([np.hstack(r + [blank] * (per - len(r))) for r in rows])
            cv2.imwrite(a.strip, img)
            print(f"wrote {a.strip} (shows a person: do not commit it)")
    return 0 if res["segments"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
