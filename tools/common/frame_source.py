"""Read the browser's shared frames, or use a local video for development.

The browser owns the webcam. No frame is saved or logged by this module.
"""

import base64
import binascii
import json
import socket
import time
from pathlib import Path

import cv2
import numpy as np

MAX_LINE = 96 * 1024 + 1


def decode_frame(message):
    """A JPEG must actually be 320 by 240, regardless of the claimed size."""
    if not isinstance(message, dict) or message.get("type") != "frame":
        return None
    if (message.get("w"), message.get("h")) != (320, 240):
        return None
    data = message.get("jpegBase64")
    if not isinstance(data, str) or len(data) > MAX_LINE:
        return None
    try:
        raw = base64.b64decode(data, validate=True)
        if not raw.startswith(b"\xff\xd8\xff") or not raw.endswith(b"\xff\xd9"):
            return None
        image = cv2.imdecode(
            np.frombuffer(raw, np.uint8),
            cv2.IMREAD_COLOR | cv2.IMREAD_IGNORE_ORIENTATION,
        )
    except (ValueError, binascii.Error, cv2.error):
        return None
    if image is None or image.shape != (240, 320, 3):
        return None
    return image


def packets(port=8788, *, face=False):
    """Yield (BGR image, metadata) from local TCP, reconnecting after a restart."""
    while True:
        try:
            with (
                socket.create_connection(("127.0.0.1", port), timeout=4) as sock,
                sock.makefile("rb") as stream,
            ):
                request = {"type": "subscribe", "topic": "frame", "id": "camera"}
                if face:
                    request["consumer"] = "face"
                sock.sendall(json.dumps(request).encode() + b"\n")
                answer = json.loads(stream.readline(4096))
                if answer.get("ok") is not True or answer.get("type") != "subscribe":
                    raise RuntimeError(
                        "Frame subscription refused. Check the local server."
                    )
                sock.settimeout(None)
                while line := stream.readline(MAX_LINE):
                    if not line.endswith(b"\n"):
                        break
                    event = json.loads(line)
                    image = decode_frame(event)
                    if image is not None:
                        event.pop("jpegBase64")
                        yield image, event
        except (OSError, ValueError):
            pass
        time.sleep(1)


def frames(video=None, *, port=8788):
    """Yield OpenCV BGR images. A file path is optional, a camera index is never accepted."""
    if video is None:
        for image, _ in packets(port):
            yield image
        return
    if not isinstance(video, (str, Path)) or not Path(video).is_file():
        raise ValueError("Pass a local video file or omit it for the browser stream.")
    capture = cv2.VideoCapture(str(Path(video).resolve()))
    try:
        if not capture.isOpened():
            raise ValueError("Could not read the video.")
        while True:
            ok, image = capture.read()
            if not ok:
                return
            yield image
    finally:
        capture.release()
