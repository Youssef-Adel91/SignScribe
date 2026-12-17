import base64
import json
import socket
from threading import Thread

import cv2
import numpy as np
import pytest
from frame_source import decode_frame, frames, packets


def packet(w=320):
    ok, data = cv2.imencode(".jpg", np.full((240, w, 3), 47, np.uint8))
    assert ok
    return {
        "type": "frame",
        "w": 320,
        "h": 240,
        "t": 100,
        "jpegBase64": base64.b64encode(data).decode(),
    }


def test_dimensions_and_jpeg():
    assert decode_frame(packet()).shape == (240, 320, 3)
    assert decode_frame(packet(319)) is None
    assert decode_frame({**packet(), "jpegBase64": "bad"}) is None
    assert decode_frame({"type": "ping"}) is None
    with pytest.raises(ValueError):
        next(frames(0))


@pytest.mark.parametrize("face", [False, True])
def test_subscription_and_partial_reads(face):
    with socket.socket() as server:
        server.bind(("127.0.0.1", 0))
        server.listen()

        def send():
            client, _ = server.accept()
            with client, client.makefile("rb") as stream:
                request = json.loads(stream.readline())
                assert request["topic"] == "frame"
                assert request.get("consumer") == ("face" if face else None)
                client.sendall(b'{"type":"subscribe","ok":true,"id":"camera"}\n')
                line = json.dumps(packet()).encode() + b"\n"
                client.sendall(line[:15])
                client.sendall(line[15:])

        worker = Thread(target=send, daemon=True)
        worker.start()
        source = packets(port=server.getsockname()[1], face=face)
        try:
            image, metadata = next(source)
            assert image.mean() == 47
            assert "jpegBase64" not in metadata
        finally:
            source.close()
        worker.join(timeout=2)
