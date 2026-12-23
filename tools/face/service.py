"""Read opt-in camera frames from the loopback bridge. Never persist an image."""

import secrets
import sys
import time
from argparse import ArgumentParser
from pathlib import Path

import cv2
from emotion import Smoother
from identify import (
    DEFAULT_THRESHOLD,
    UNKNOWN,
    FaceError,
    Models,
    classify,
    cutoff,
    nearest,
)
from profiles import Profiles

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "common"))
from frame_source import packets
from server_link import ServerLink


def status(value):
    return {"type": "faceStatus", "status": value}


def presence(uid):
    return {"type": "presence", "source": "face", "demo": False, "userId": uid}


class Session:
    """One stream per settings choice. Don't mix votes or samples from different tabs."""

    def __init__(self):
        self.samples = []
        self.smoother = Smoother()
        self.last_frame = None
        self.last_presence = None
        self.person = None
        self.done = False

    def report(self, uid, t):
        if (
            self.last_presence is None
            or self.person != uid
            or t - self.last_presence >= 3000
        ):
            self.last_presence, self.person = t, uid
            return [presence(uid)]
        return []

    def process(self, image, metadata, models, gallery, threshold):
        request, t = metadata["face"], metadata["t"]
        if self.done or (self.last_frame is not None and t - self.last_frame < 950):
            return []
        if self.last_frame is not None and t - self.last_frame > 2500:
            self.samples.clear()
        self.last_frame = t
        action = request["action"]
        if action == "forget":
            self.done = True
            gallery.forget()
            return [status("forgotten")]
        try:
            face = models.crop(image)
        except FaceError as exc:
            self.samples.clear()
            self.smoother = Smoother()
            clear = self.report(None, t) if request["identify"] else []
            return clear + [status("multiple" if "just one" in str(exc) else "noFace")]

        if action == "enroll":
            vector = models.embedding(face)
            if any(1 - float(v @ vector) >= threshold for v in self.samples):
                self.samples.clear()
                self.done = True
                return [status("failed")]
            self.samples.append(vector)
            if len(self.samples) < 3:
                return [status("first" if len(self.samples) == 1 else "second")]
            self.done = True
            uid = "P-" + secrets.token_hex(3)
            gallery.add(uid, self.samples)
            self.samples.clear()
            return [presence(uid), status("enrolled")]

        events = []
        uid = None
        if request["identify"]:
            people = gallery.read()
            if people:
                match = classify(nearest(models.embedding(face), people), threshold)
                if match != UNKNOWN:
                    uid = match
            events.extend(self.report(uid, t))
        if request["expressions"]:
            label, score = models.expression(face)
            vote = self.smoother.update(label, score, t / 1000, uid)
            if vote:
                return events + [{"type": "emotion", **vote}]
        return events + [status("ready")]


def serve(models, gallery, port=8788, threshold=DEFAULT_THRESHOLD):
    link = ServerLink("127.0.0.1", port)
    sessions = {}
    print(
        "Ready. Turn on camera sharing and select a face tool on screen 14.", flush=True
    )
    try:
        for image, meta in packets(port, face=True):
            now = time.time_ns() // 1_000_000
            if not meta.get("face") or abs(now - meta["t"]) > 2000:
                continue
            for key, session in list(sessions.items()):
                if session.last_frame is not None and now - session.last_frame > 15000:
                    del sessions[key]
            sid = meta["id"]
            if sid not in sessions and len(sessions) >= 8:
                continue
            if sid not in sessions:
                sessions[sid] = Session()
            session = sessions[sid]
            try:
                events = session.process(image, meta, models, gallery, threshold)
            except (ValueError, OSError, RuntimeError, cv2.error) as exc:
                print(f"Could not read this picture: {type(exc).__name__}: {exc}", flush=True)
                session.samples.clear()
                session.done = meta["face"]["action"] != "watch"
                events = [status("failed")]
            for event in events:
                try:
                    if not link.send({"id": sid, **event}).get("ok"):
                        break
                except (ValueError, OSError):
                    break
    finally:
        link.close()


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8788)
    parser.add_argument("--threshold", type=cutoff, default=DEFAULT_THRESHOLD)
    args = parser.parse_args()
    try:
        serve(Models(), Profiles(), args.port, args.threshold)
    except KeyboardInterrupt:
        pass
