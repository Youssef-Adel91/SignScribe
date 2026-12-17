"""Tests for frame_source.py: a tiny generated video, and a fake server that speaks the bridge's line format.

They prove the logic only (generated pictures); the real rate on the demo laptop is measured with frame_demo.py.
Run: python -m pytest tools/common"""
from __future__ import annotations

import base64
import json
import os
import socket
import sys
import threading

import pytest

cv2 = pytest.importorskip("cv2")
np = pytest.importorskip("numpy")
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import frame_demo  # noqa: E402
from frame_source import decode_jpeg, frames, frames_with_info, parse_frame_line  # noqa: E402


def jpeg_b64(w=320, h=240, value=128) -> str:
    img = np.full((h, w, 3), value, dtype=np.uint8)
    ok, buf = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, 60])
    assert ok
    return base64.b64encode(buf.tobytes()).decode("ascii")


def frame_line(**over) -> bytes:
    o = {"type": "frame", "jpegBase64": jpeg_b64(), "w": 320, "h": 240, "t": 10.0}
    o.update(over)
    return (json.dumps(o) + "\n").encode()


@pytest.fixture
def tiny_video(tmp_path):
    path = str(tmp_path / "tiny.avi")
    out = cv2.VideoWriter(path, cv2.VideoWriter_fourcc(*"MJPG"), 10, (64, 48))
    assert out.isOpened()
    for i in range(6):
        out.write(np.full((48, 64, 3), i * 40, dtype=np.uint8))
    out.release()
    return path


def test_video_file_gives_bgr_numpy_images(tiny_video):
    imgs = list(frames(tiny_video))
    assert len(imgs) == 6
    assert all(i.shape == (48, 64, 3) and i.dtype == np.uint8 for i in imgs)
    infos = [info for _img, info in frames_with_info(tiny_video)]
    assert [i.index for i in infos] == [1, 2, 3, 4, 5, 6]
    assert infos[0].source == "tiny.avi"


def test_video_loop_keeps_going(tiny_video):
    it = frames(tiny_video, loop=True)
    assert len([next(it) for _ in range(15)]) == 15


def test_missing_file_is_a_clear_error(tmp_path):
    with pytest.raises(FileNotFoundError):
        list(frames(str(tmp_path / "nope.mp4")))


@pytest.mark.parametrize(
    "over",
    [
        {"jpegBase64": "iVBORw0KGgoAAAANSUhEUg=="},  # PNG
        {"jpegBase64": "/9j/" + "A" * 100_000},  # too long
        {"w": 1280},
        {"h": 0},
        {"w": True},
        {"t": -1},
        {"type": "letter"},
    ],
)
def test_bad_lines_are_refused(over):
    assert parse_frame_line(frame_line(**over)) is None


def test_garbage_is_refused():
    assert parse_frame_line(b"not json") is None
    assert parse_frame_line(b"\xff\xfe") is None
    assert parse_frame_line(b"[1,2]") is None


def test_decode_jpeg():
    img = decode_jpeg(jpeg_b64(32, 16))
    assert img.shape == (16, 32, 3)
    assert decode_jpeg("/9j/AAAA") is None
    assert decode_jpeg("not base64!") is None


class FakeServer:
    """Accepts one client, checks it subscribes, answers ok and sends the given lines, then closes."""

    def __init__(self, lines, ack=b'{"id":"sub1","ok":true,"type":"subscribe","topic":"frame","on":true}\n'):
        self.sock = socket.socket()
        self.sock.bind(("127.0.0.1", 0))
        self.sock.listen(1)
        self.port = self.sock.getsockname()[1]
        self.got = b""
        self.lines, self.ack = lines, ack
        self.thread = threading.Thread(target=self.run, daemon=True)
        self.thread.start()

    def run(self):
        c, _ = self.sock.accept()
        with c:
            while b"\n" not in self.got:
                self.got += c.recv(1024)
            c.sendall(self.ack)
            for line in self.lines:
                c.sendall(line)
        self.sock.close()


def test_bridge_subscribes_and_decodes_frames():
    srv = FakeServer([frame_line(t=1.0), b'{"type":"frame","jpegBase64":"bad"}\n', frame_line(t=2.0)])
    stats: dict = {}
    got = list(frames_with_info("bridge", port=srv.port, reconnect=False, stats=stats))
    msg = json.loads(srv.got.decode().strip())
    assert msg == {"id": "sub1", "type": "subscribe", "topic": "frame"}
    assert [info.t for _img, info in got] == [1.0, 2.0]
    assert got[0][0].shape == (240, 320, 3)
    assert stats == {"subscribed": True, "bad": 1}


def test_bridge_refused_subscription_is_an_error():
    srv = FakeServer([], ack=b'{"id":"sub1","ok":false,"error":"bad_request","message":"no"}\n')
    with pytest.raises(ConnectionError, match="refused"):
        list(frames("bridge", port=srv.port, reconnect=False))


def test_bridge_without_server_is_a_clear_error():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
    s.close()
    with pytest.raises(ConnectionError, match="npm run server"):
        list(frames("bridge", port=port, reconnect=False, timeout=0.5))


def test_frame_demo_prints_size_and_rate(tiny_video, capsys):
    assert frame_demo.main(["--source", tiny_video, "--seconds", "5"]) == 0
    out = capsys.readouterr().out
    assert "summary: 6 frames" in out
    assert "64x48" in out


def test_nothing_is_written_to_disk(tiny_video, tmp_path):
    before = set(os.listdir(tmp_path))
    list(frames(tiny_video))
    assert set(os.listdir(tmp_path)) == before


# ---- card_track.py (the file the card-tracks dev panel saves, for Person E)
from card_track import check_card_track, load_card_track, to_dollar_points  # noqa: E402

TRACK = {
    "format": "signscribe-card-track",
    "version": 1,
    "trackId": 3,
    "classId": 0,
    "word": "Doctor",
    "recordedAt": "2026-12-17T10:00:00.000Z",
    "label": "swipe",
    "gaps": 0,
    "points": [{"t": 0, "x": 0.2, "y": 0.5, "w": 0.2, "h": 0.3}, {"t": 100, "x": 0.3, "y": 0.4, "w": 0.2, "h": 0.3}],
}


def test_card_track_loads_and_gives_dollar_points(tmp_path):
    p = tmp_path / "t.json"
    p.write_text(json.dumps(TRACK))
    tr = load_card_track(p)
    assert to_dollar_points(tr) == [(0.2, 0.5, 1), (0.3, 0.4, 1)]
    assert to_dollar_points(tr, flip_y=True)[0] == (0.2, 0.5, 1)
    assert to_dollar_points(tr, flip_y=True)[1][1] == pytest.approx(0.6)


@pytest.mark.parametrize(
    "over",
    [{"format": "x"}, {"points": []}, {"points": [{"t": 0, "x": 2, "y": 0, "w": 0, "h": 0}]},
     {"points": [{"t": 5, "x": 0, "y": 0, "w": 0, "h": 0}, {"t": 1, "x": 0, "y": 0, "w": 0, "h": 0}]}],
)
def test_card_track_refuses_bad_files(over, tmp_path):
    bad = {**TRACK, **over}
    assert check_card_track(bad)
    p = tmp_path / "b.json"
    p.write_text(json.dumps(bad))
    with pytest.raises(ValueError):
        load_card_track(p)
