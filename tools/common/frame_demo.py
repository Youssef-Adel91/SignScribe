"""Prints the size and rate of the frames a service would get (frame bridge check C-2 in PERSON_C, docs/FRAME_BRIDGE.md).

    python tools/common/frame_demo.py                     # from the bridge (server on 127.0.0.1:8788)
    python tools/common/frame_demo.py --source clip.mp4   # from a video file
    python tools/common/frame_demo.py --seconds 30        # stop after 30 s and print a summary line

It shows nothing and saves nothing: one line a second with the picture size and the frames received in that second,
then a summary. Timing starts at the first frame (not while waiting for sharing to be switched on). The delay from the
browser to here is not computed: the browser's clock and this one are different clocks. Ctrl+C stops it."""
from __future__ import annotations

import argparse
import os
import platform
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from frame_source import DEFAULT_HOST, DEFAULT_PORT, frames_with_info  # noqa: E402


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--source", default="bridge", help="'bridge' (default), a video file, or a camera index")
    ap.add_argument("--host", default=DEFAULT_HOST)
    ap.add_argument("--port", type=int, default=DEFAULT_PORT)
    ap.add_argument("--seconds", type=float, default=0, help="stop after this many seconds (0 = until Ctrl+C)")
    a = ap.parse_args(argv)

    print(f"machine: {platform.node()} ({platform.system()} {platform.release()}), source: {a.source}", flush=True)
    if a.source == "bridge":
        print("waiting for frames: open the app with ?bridge=1&server=ws://localhost:8787 and switch camera sharing on (screen 14)", flush=True)
    start = None
    window_start, window_n, total, sizes = 0.0, 0, 0, {}
    stats: dict = {}
    try:
        for img, info in frames_with_info(a.source, host=a.host, port=a.port, stats=stats, reconnect=a.seconds == 0):
            now = time.monotonic()
            if start is None:
                start = window_start = now
            total += 1
            window_n += 1
            key = f"{info.w}x{info.h}"
            sizes[key] = sizes.get(key, 0) + 1
            if now - window_start >= 1.0:
                rate = window_n / (now - window_start)
                print(f"{time.strftime('%H:%M:%S')}  {key}  {rate:.1f} frames/s  ({total} so far)", flush=True)
                window_start, window_n = now, 0
            if a.seconds and now - start >= a.seconds:
                break
    except KeyboardInterrupt:
        pass
    except (ConnectionError, RuntimeError, FileNotFoundError) as e:
        print(f"error: {e}", file=sys.stderr)
        return 1
    elapsed = time.monotonic() - start if start is not None else 0.0
    mean = total / elapsed if elapsed > 0 else 0.0
    print(
        f"summary: {total} frames in {elapsed:.1f} s = {mean:.2f} frames/s on average; sizes {sizes}; "
        f"unreadable lines {stats.get('bad', 0)}",
        flush=True,
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
