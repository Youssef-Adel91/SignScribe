"""Frames for the Python services (face ID, gaze, YOLO cards...) from one place: the frame bridge, a video file or a camera.

    from frame_source import frames
    for img in frames("bridge"):          # live: pictures the app sends through the server (docs/FRAME_BRIDGE.md)
        ...
    for img in frames("clip.mp4"):        # development: the same code on a recorded video
        ...
    for img in frames(0):                 # a camera index (only when no browser tab holds the webcam)

Every picture is a numpy array in OpenCV's BGR order (height x width x 3, uint8), whatever the source, so a service
works the same in development and in the demo. Nothing here writes a picture anywhere.

Bridge: connects to the sentence server's TCP socket (default 127.0.0.1:8788), sends {"type":"subscribe","topic":"frame"}
and then receives one JSON line per frame: {"type":"frame","jpegBase64":...,"w":...,"h":...,"t":...}. The app sends
frames only while the person has switched camera sharing on (screen 14, ?bridge=1 ...&server=ws://localhost:8787).
Needs: numpy, opencv-python (both in tools/dollarpy/requirements.txt)."""
from __future__ import annotations

import base64
import binascii
import json
import os
import socket
import sys
import time
from dataclasses import dataclass
from typing import Iterator, Union

DEFAULT_HOST = "127.0.0.1"
DEFAULT_PORT = 8788
# the same ceilings as FRAME in src/nlp/protocol.ts
MAX_BASE64 = 100_000
MAX_LINE = 120_000
MAX_W, MAX_H, MIN_SIDE = 640, 480, 16


@dataclass
class FrameInfo:
    """What came with a picture: where it came from, its size, and the sender's time in ms (bridge) or the video time."""

    source: str
    w: int
    h: int
    t: float
    index: int


def parse_frame_line(line: Union[str, bytes]) -> dict | None:
    """Checks one line from the server like the server checks it: a frame message with a JPEG, or None."""
    if isinstance(line, bytes):
        if len(line) > MAX_LINE:
            return None
        try:
            line = line.decode("utf-8")
        except UnicodeDecodeError:
            return None
    if len(line) > MAX_LINE:
        return None
    try:
        o = json.loads(line)
    except ValueError:
        return None
    if not isinstance(o, dict) or o.get("type") != "frame":
        return None
    b64, w, h, t = o.get("jpegBase64"), o.get("w"), o.get("h"), o.get("t")
    if not isinstance(b64, str) or not (8 <= len(b64) <= MAX_BASE64) or not b64.startswith("/9j/"):
        return None
    ok_side = lambda v, m: isinstance(v, int) and not isinstance(v, bool) and MIN_SIDE <= v <= m  # noqa: E731
    if not ok_side(w, MAX_W) or not ok_side(h, MAX_H):
        return None
    if not isinstance(t, (int, float)) or isinstance(t, bool) or t < 0:
        return None
    return {"jpegBase64": b64, "w": w, "h": h, "t": float(t)}


def decode_jpeg(b64: str):
    """base64 JPEG -> BGR numpy image, or None when it is not a picture OpenCV can read."""
    import cv2
    import numpy as np

    try:
        raw = base64.b64decode(b64, validate=True)
    except (binascii.Error, ValueError):
        return None
    img = cv2.imdecode(np.frombuffer(raw, dtype=np.uint8), cv2.IMREAD_COLOR)
    return img if img is not None and img.size else None


def _bridge(host: str, port: int, reconnect: bool, timeout: float, stats: dict) -> Iterator[tuple]:
    """Yields (image, FrameInfo) from the server. With reconnect=True it waits and tries again when the server goes away."""
    index = 0
    while True:
        try:
            sock = socket.create_connection((host, port), timeout=timeout)
        except OSError as e:
            if not reconnect:
                raise ConnectionError(f"cannot reach the sentence server at {host}:{port} ({e}). Start it with `npm run server`.")
            time.sleep(2.0)
            continue
        try:
            sock.settimeout(None)  # frames come only while sharing is on: waiting is normal
            sock.sendall(b'{"id":"sub1","type":"subscribe","topic":"frame"}\n')
            buf = b""
            while True:
                chunk = sock.recv(65536)
                if not chunk:
                    break
                buf += chunk
                while b"\n" in buf:
                    line, _, buf = buf.partition(b"\n")
                    if line.startswith(b'{"id"'):
                        ans = json.loads(line.decode("utf-8"))
                        # the only message this socket sends is the subscribe, so any answer with an id is its answer
                        if not ans.get("ok", False):
                            raise ConnectionError(f"the server refused the subscription: {ans.get('message')}")
                        stats["subscribed"] = True
                        continue
                    f = parse_frame_line(line)
                    if f is None:
                        stats["bad"] = stats.get("bad", 0) + 1
                        continue
                    img = decode_jpeg(f["jpegBase64"])
                    if img is None:
                        stats["bad"] = stats.get("bad", 0) + 1
                        continue
                    index += 1
                    yield img, FrameInfo("bridge", img.shape[1], img.shape[0], f["t"], index)
                if len(buf) > MAX_LINE:
                    buf = b""  # a line that never ends is not a frame
        finally:
            sock.close()
        if not reconnect:
            return
        time.sleep(1.0)


def _open_camera(index: int):
    """Opens a camera the same way the dollarpy tools do (DirectShow first on Windows)."""
    import cv2

    here = os.path.dirname(os.path.abspath(__file__))
    sys.path.insert(0, os.path.join(here, "..", "dollarpy"))
    try:
        from camera_thread import open_camera  # type: ignore
    except ImportError:
        cap = cv2.VideoCapture(index)
        return (cap, "default") if cap.isOpened() else (None, f"camera {index} did not open")
    finally:
        sys.path.pop(0)
    return open_camera(cv2, index)


def _capture(cap, name: str, loop: bool, path: str | None) -> Iterator[tuple]:
    import cv2

    index = 0
    try:
        while True:
            ok, img = cap.read()
            if not ok:
                if loop and path is not None:
                    cap.release()
                    cap = cv2.VideoCapture(path)
                    ok, img = cap.read()
                    if not ok:
                        return
                else:
                    return
            index += 1
            t = cap.get(cv2.CAP_PROP_POS_MSEC) if path is not None else time.monotonic() * 1000.0
            yield img, FrameInfo(name, img.shape[1], img.shape[0], float(t), index)
    finally:
        cap.release()


def frames_with_info(
    source: Union[str, int] = "bridge",
    host: str = DEFAULT_HOST,
    port: int = DEFAULT_PORT,
    loop: bool = False,
    reconnect: bool = True,
    timeout: float = 3.0,
    stats: dict | None = None,
) -> Iterator[tuple]:
    """Like frames(), but yields (image, FrameInfo)."""
    stats = stats if stats is not None else {}
    if source == "bridge":
        yield from _bridge(host, port, reconnect, timeout, stats)
        return
    if isinstance(source, int) or (isinstance(source, str) and source.isdigit()):
        cap, why = _open_camera(int(source))
        if cap is None:
            raise RuntimeError(why)
        yield from _capture(cap, f"camera {int(source)}", False, None)
        return
    import cv2

    if not os.path.isfile(str(source)):
        raise FileNotFoundError(f"no such video file: {source}")
    cap = cv2.VideoCapture(str(source))
    if not cap.isOpened():
        raise RuntimeError(f"OpenCV cannot read the video {source}")
    yield from _capture(cap, os.path.basename(str(source)), loop, str(source))


def frames(source: Union[str, int] = "bridge", **kw) -> Iterator:
    """Yields BGR numpy images from 'bridge', a video file path, or a camera index (int or digits). See the module text."""
    for img, _info in frames_with_info(source, **kw):
        yield img
