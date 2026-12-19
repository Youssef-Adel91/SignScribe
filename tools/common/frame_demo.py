"""Prints the size and rate of the frames a service would get (frame bridge check C-2 in PERSON_C, docs/FRAME_BRIDGE.md).

    python tools/common/frame_demo.py                     # from the bridge (server TCP on 127.0.0.1:8788)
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
from frame_source import packets  # noqa: E402


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--port", type=int, default=8788)
    ap.add_argument("--seconds", type=float, default=0, help="stop after this many seconds (0 = until Ctrl+C)")
    a = ap.parse_args(argv)

    print(f"machine: {platform.node()} ({platform.system()} {platform.release()}), bridge port {a.port}", flush=True)
    print("waiting for frames: start the server and switch camera sharing on in the app", flush=True)
    start = None
    window_start, window_n, total, sizes = 0.0, 0, 0, {}
    try:
        for img, info in packets(a.port):
            now = time.monotonic()
            if start is None:
                start = window_start = now
            total += 1
            window_n += 1
            key = f"{info.get('w')}x{info.get('h')}"
            sizes[key] = sizes.get(key, 0) + 1
            if now - window_start >= 1.0:
                rate = window_n / (now - window_start)
                print(f"{time.strftime('%H:%M:%S')}  {key}  {rate:.1f} frames/s  ({total} so far)", flush=True)
                window_start, window_n = now, 0
            if a.seconds and now - start >= a.seconds:
                break
    except KeyboardInterrupt:
        pass
    except (ConnectionError, RuntimeError, OSError) as e:
        print(f"error: {e}", file=sys.stderr)
        return 1
    elapsed = time.monotonic() - start if start is not None else 0.0
    mean = total / elapsed if elapsed > 0 else 0.0
    print(
        f"summary: {total} frames in {elapsed:.1f} s = {mean:.2f} frames/s on average; sizes {sizes}",
        flush=True,
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
