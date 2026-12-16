#!/usr/bin/env python3
"""The gaze estimate in Python (Phase IV, Person A, task A1): face mesh -> eye features -> calibrated screen position.

    # 1. calibrate in the app (/?gaze=1, "Calibrate"), save "Calibration CSV", then make a model file from it:
    python tools/gaze/calibrate.py fit gaze-calibration.csv --out gaze-model.json
    # 2. close the browser tab (one camera, one program), then:
    python tools/gaze/run_gaze.py --model gaze-model.json --camera 0 --csv gaze-points.csv --screen 1536x791
    python tools/gaze/run_gaze.py --model gaze-model.json --video face.mp4 --csv gaze-points.csv --screen 1920x1080
    python tools/gaze/run_gaze.py --model gaze-model.json --camera 0 --send          # to the sentence server -> the app
    python tools/gaze/run_gaze.py --simulate --send                                    # no camera: a made-up gaze path
    # 3. the heatmap of what was saved (Lab 7):
    python tools/gaze/heatmap.py --csv gaze-points.csv --bg screenshot.png --out heat.png

The maths are the app's (gaze_core.py = src/gaze/core.ts, proven by tests/fixtures/gaze-golden.json): the same 478 MediaPipe face
points, the same features [u, v, yaw, pitch], the same ridge model and the same One-Euro smoothing. The app normally does all of
this itself in the browser (the browser owns the webcam on Windows); this tool exists for videos, for the lab's workflow and for a
camera that is free. With --send every estimate goes to the server as a `gaze` message and the app (opened with ?gaze=1 and NOT
calibrated itself) uses it for the heatmap, the highlight and the helpers.

A calibration belongs to one person, one seat and one screen: moving the head after it makes the estimate wrong (docs/GAZE.md).
The CSV holds gaze points of a person: do not commit it.
"""
from __future__ import annotations

import argparse
import csv
import math
import sys
import time
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).parent))
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "common"))

from gaze_core import OneEuro, eye_features, load_model, predict  # noqa: E402

DEFAULT_FACE_MODEL = Path(__file__).resolve().parents[2] / "public" / "models" / "face_landmarker.task"


class FaceMesh:
    """MediaPipe Face Landmarker (tasks API, 478 points with the iris), the model file the app uses (`npm run models`)."""

    def __init__(self, model_path=DEFAULT_FACE_MODEL):
        try:
            import mediapipe as mp
            from mediapipe.tasks import python as mpp
            from mediapipe.tasks.python import vision
        except (ImportError, OSError) as e:
            raise SystemExit(f"mediapipe cannot be loaded ({e}): pip install -r tools/dollarpy/requirements.txt") from e
        if not Path(model_path).exists():
            raise SystemExit(f"face model not found: {model_path} (run `npm run models`)")
        self._mp = mp
        self._lm = vision.FaceLandmarker.create_from_options(
            vision.FaceLandmarkerOptions(
                base_options=mpp.BaseOptions(model_asset_path=str(model_path)),
                running_mode=vision.RunningMode.IMAGE,
                num_faces=1,
            )
        )

    def track(self, rgb):
        res = self._lm.detect(self._mp.Image(image_format=self._mp.ImageFormat.SRGB, data=rgb))
        if not res.face_landmarks:
            return None
        return [(p.x, p.y, p.z) for p in res.face_landmarks[0]]

    def close(self):
        self._lm.close()


class Estimator:
    """landmarks -> smoothed screen position (parts of the screen), or None for no face / a blink."""

    def __init__(self, model):
        self.model = model
        self.fx, self.fy = OneEuro(1.0, 0.5), OneEuro(1.0, 0.5)

    def step(self, lm, w, h, t_ms):
        f = eye_features(lm, w, h) if lm is not None else None
        if f is None:
            self.fx, self.fy = OneEuro(1.0, 0.5), OneEuro(1.0, 0.5)
            return None
        p = predict(self.model, np.array([f]))[0]
        return self.fx(float(p[0]), t_ms), self.fy(float(p[1]), t_ms)


def simulated(n: int = 300, fps: float = 15.0):
    """a made-up gaze path (a slow figure eight) for --simulate: tests the server link and the app without a camera or a face"""
    for i in range(n):
        t = i / fps
        yield i * 1000 / fps, (0.5 + 0.3 * math.sin(t * 0.8), 0.5 + 0.25 * math.sin(t * 1.6))


def gaze_message(seq: int, x: float, y: float, demo: bool) -> dict:
    """one line for the sentence server (server/README.md, type 'gaze'); x, y as parts of the screen"""
    return {"id": f"g{seq}", "type": "gaze", "x": round(max(-1.0, min(2.0, x)), 4), "y": round(max(-1.0, min(2.0, y)), 4),
            "source": "run_gaze", "demo": demo}


class Writer:
    """gaze points as pixels of the screen: x,y,t_ms (the first two columns are what heatmap.py reads)"""

    def __init__(self, path, w, h):
        self.f = open(path, "w", newline="")
        self.w, self.h = w, h
        self.out = csv.writer(self.f)
        self.out.writerow(["x", "y", "t_ms"])
        self.n = 0

    def add(self, x, y, t):
        self.out.writerow([round(x * self.w), round(y * self.h), round(t)])
        self.n += 1

    def close(self):
        self.f.close()


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    src = ap.add_mutually_exclusive_group(required=True)
    src.add_argument("--camera", type=int, help="webcam index (close the browser tab first)")
    src.add_argument("--video", help="a video file of a face looking at the screen")
    src.add_argument("--simulate", action="store_true", help="no camera: a made-up gaze path, marked as a demo")
    ap.add_argument("--model", help="gaze-model.json from calibrate.py fit --out (not needed with --simulate)")
    ap.add_argument("--csv", help="write the gaze points (pixels of --screen) here")
    ap.add_argument("--screen", default="1536x791", help="the app's window size in pixels, WxH (the panel shows it)")
    ap.add_argument("--send", action="store_true", help="send every estimate to the sentence server as a 'gaze' message")
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=8788, help="the server TCP port (TCP_PORT, default 8788)")
    ap.add_argument("--seconds", type=float, default=0, help="stop after this long (0 = until q / Ctrl+C or the video ends)")
    ap.add_argument("--face-model", default=str(DEFAULT_FACE_MODEL))
    a = ap.parse_args(argv)
    try:
        sw, sh = (int(v) for v in a.screen.lower().split("x"))
    except ValueError:
        print("error: --screen wants WxH, for example 1536x791", file=sys.stderr)
        return 2
    if not a.simulate and not a.model:
        print("error: --model is needed (calibrate in the app, save the Calibration CSV, run calibrate.py fit --out)", file=sys.stderr)
        return 2
    link = None
    if a.send:
        from server_link import ServerLink

        link = ServerLink(a.host, a.port)
    writer = Writer(a.csv, sw, sh) if a.csv else None
    sent = refused = 0
    seq = 0

    def emit(x, y, t):
        nonlocal sent, refused, seq
        if writer:
            writer.add(x, y, t)
        if link:
            seq += 1
            try:
                r = link.send(gaze_message(seq, x, y, demo=a.simulate))
                sent += bool(r.get("ok"))
                refused += not r.get("ok")
            except OSError as e:
                print(f"server not reachable ({e}); is `npm run server` running on port {a.port}?", file=sys.stderr)
                return False
        return True

    try:
        if a.simulate:
            print("*** SIMULATED GAZE: a made-up path, no camera, no face ***", flush=True)
            for t, (x, y) in simulated(int((a.seconds or 20) * 15)):
                if not emit(x, y, t):
                    return 2
                if link:
                    time.sleep(1 / 15)
        else:
            import cv2

            model = load_model(a.model)
            est = Estimator(model)
            mesh = FaceMesh(a.face_model)
            cap = cv2.VideoCapture(a.video if a.video else a.camera)
            if not cap.isOpened():
                print("error: cannot open the " + ("video" if a.video else "camera (is the browser tab still open?)"), file=sys.stderr)
                return 2
            fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
            t0, i, seen = time.monotonic(), 0, 0
            try:
                while True:
                    ok, frame = cap.read()
                    if not ok:
                        break
                    t = i * 1000 / fps if a.video else (time.monotonic() - t0) * 1000
                    i += 1
                    h, w = frame.shape[:2]
                    p = est.step(mesh.track(cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)), w, h, t)
                    if p is not None:
                        seen += 1
                        if not emit(p[0], p[1], t):
                            return 2
                    if a.seconds and t > a.seconds * 1000:
                        break
            finally:
                cap.release()
                mesh.close()
            print(f"{i} frames, an estimate in {seen} (no face or a blink in the others)")
    except KeyboardInterrupt:
        pass
    finally:
        if writer:
            writer.close()
            print(f"{writer.n} gaze points in {a.csv} ({sw}x{sh} pixels): python tools/gaze/heatmap.py --csv {a.csv} --bg <screenshot> --out heat.png")
        if link:
            print(f"server: {sent} accepted, {refused} refused")
            link.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
