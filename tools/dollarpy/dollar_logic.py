"""Moving letters with DollarPy (the dollarpy package from Lab 5: Recognizer, Template, Point).

Everything here is plain Python without a camera: following one fingertip, cutting its path into one movement,
storing templates, classifying with dollarpy, and building the message for the sentence server. It is tested without
a webcam; the webcam parts are in hand_tracker.py, record_templates.py and classify_live.py.
"""
from __future__ import annotations

import json
import math
import sys
from dataclasses import dataclass, field
from pathlib import Path

try:
    from dollarpy import Point, Recognizer, Template
except ImportError as e:  # pragma: no cover - environment
    raise SystemExit("dollarpy is not installed: pip install -r tools/dollarpy/requirements.txt") from e

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "common"))
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "ml"))
from server_link import ServerLink  # noqa: E402,F401
from signscribe_ml.alphabet import Alphabet, load_alphabet  # noqa: E402,F401

FORMAT = "signscribe-dollarpy-templates"
INDEX_TIP = 8  # MediaPipe hand landmark 8 = tip of the index finger
WRIST, MIDDLE_KNUCKLE = 0, 9

# MediaPipe Pose landmarks (left, right) for each body part: exactly the ones Lab 5 uses (Holistic pose_landmarks 11-20, 23, 24),
# x and y only. The default is all twelve; --pose-parts can name fewer.
POSE_PARTS = {
    "shoulders": (11, 12),
    "elbows": (13, 14),
    "wrists": (15, 16),
    "pinky": (17, 18),
    "index": (19, 20),
    "hips": (23, 24),
}
DEFAULT_POSE_PARTS = ("shoulders", "elbows", "wrists", "pinky", "index", "hips")
MIN_POSE_SHARE = 0.8  # a movement needs the whole pose in at least this share of its frames, else it is judged by the fingertip alone


def pose_keys(parts) -> list:
    """Names of the pose landmarks in a fixed order, e.g. ['shoulders_l', 'shoulders_r', 'elbows_l', ...]."""
    unknown = [p for p in parts if p not in POSE_PARTS]
    if unknown:
        raise ValueError(f"unknown pose part {', '.join(unknown)}; choose from {', '.join(POSE_PARTS)}")
    return [f"{p}_{side}" for p in parts for side in ("l", "r")]


def pose_index(key: str) -> int:
    part, side = key.rsplit("_", 1)
    return POSE_PARTS[part][0 if side == "l" else 1]

# The same numbers as LETTER.motion* in src/recognition/letterController.ts (tests/test_dollarpy.py compares them),
# so the Python demo and the web app cut a movement out of a path in the same way.
MOTION = {
    "start_speed": 1.2,  # palm lengths per second: a movement starts above this
    "stop_speed": 0.5,  # ...and ends after it has been slower than this for end_ms
    "end_ms": 250,
    "min_ms": 300,  # shortest and longest movement that is tried
    "max_ms": 2000,
    "min_length": 0.8,  # palm lengths of path: shorter is a tremor, not a drawn letter
    "min_score": 0.6,  # dollarpy score needed to accept a letter
    # Phase IV, which frames ARE the sign (movement-hold model of sign phonology: a sign's movement sits between two holds):
    "hold_before_ms": 150,  # the hand must have been still this long right before the movement, else it is the hand travelling
    "rise_ms": 400,  # ...and the movement must reach start_speed within this time after that hold ended
    "smooth": 3,  # the fingertip = median of its last 3 positions, so one jumpy landmark frame does not start or end a movement
}
COOLDOWN_MS = 800


def palm_size(lm, width: float, height: float) -> float:
    """Wrist to middle-finger knuckle, in pixels: the unit for speeds and path lengths."""
    return math.hypot((lm[MIDDLE_KNUCKLE][0] - lm[WRIST][0]) * width, (lm[MIDDLE_KNUCKLE][1] - lm[WRIST][1]) * height)


class Movement(list):
    """The fingertip path of one movement: a list of (x, y) in 0..1 picture units. `.pose` maps each pose landmark name
    to its own (x, y) list, one entry per path point, or is None when the pose was not seen well enough."""

    pose: dict | None = None


def _median(v: list) -> float:
    s = sorted(v)
    n = len(s)
    return s[n // 2] if n % 2 else (s[n // 2 - 1] + s[n // 2]) / 2


@dataclass
class Segmenter:
    """Finds the frames where the person is really making a moving sign (a port of MotionSegmenter in the web app,
    src/recognition/motionSegment.ts; tests/fixtures/motion-golden.json proves both cut the same frames).

    1. The index fingertip, smoothed with a median of its last `smooth` positions (one jumpy landmark frame disappears), and
       its speed in palm sizes per second.
    2. HOLD, then MOVE: a movement may only start right after the hand was still for `hold_before_ms` (the hand travelling into
       place has no hold, so it is never mistaken for a letter), and it must get fast within `rise_ms` of that hold.
    3. The movement starts at the LAST still frame (the very beginning of the stroke is kept, not cut off), and ends at the first
       frame of the still period that lasts `end_ms` (the closing hold is not part of the path).
    4. Then the path must be long enough in time (`min_ms`) and in space (`min_length` palm sizes) and not longer than `max_ms`.
    The reason a movement was dropped is kept in `last_reject` and the frames of an accepted one in `last_segment` (for --debug).

    With pose (a dict of landmark name -> (x, y) in 0..1, or None) the same frames of the shoulders, elbows and wrists are
    kept, so the movement carries the arm as well as the finger."""

    cfg: dict = field(default_factory=lambda: dict(MOTION))
    trail: list = field(default_factory=list)  # (t_ms, x_px, y_px, pose, speed)
    raw: list = field(default_factory=list)  # the last raw fingertip positions (px) before smoothing
    moving: bool = False
    slow_since: float | None = None
    start_t: float = 0.0
    cooldown_until: float = -1e18
    still_start: float | None = None  # the still period going on now
    last_still: float | None = None  # the last still frame
    prev_run: tuple | None = None  # (start, end) of the still period before the hand got faster
    last_speed: float = 0.0  # smoothed palm sizes per second at the last frame (for --debug)
    last_reject: str | None = None
    just_rejected: str | None = None  # the reason, only on the frame it happened
    last_segment: dict | None = None

    def reset(self) -> None:
        self.trail, self.raw, self.moving, self.slow_since = [], [], False, None
        self.still_start = self.last_still = self.prev_run = None

    def _note_stillness(self, t: float, speed: float) -> None:
        if speed < self.cfg["stop_speed"]:
            if self.still_start is None:
                self.still_start = t
            self.last_still = t
        elif self.still_start is not None:
            self.prev_run = (self.still_start, self.last_still)
            self.still_start = None

    def feed(self, t: float, landmarks, width: float, height: float, pose=None):
        """Returns (state, path). state: 'idle' | 'moving'. path: list of (x, y) in 0..1 picture units when a movement just ended."""
        self.just_rejected = None
        if landmarks is None:
            self.reset()
            return "idle", None
        if t < self.cooldown_until:
            return "idle", None
        c = self.cfg
        ps = palm_size(landmarks, width, height) or 1.0
        self.raw = (self.raw + [(landmarks[INDEX_TIP][0] * width, landmarks[INDEX_TIP][1] * height)])[-int(c["smooth"]):]
        x, y = _median([q[0] for q in self.raw]), _median([q[1] for q in self.raw])
        prev = self.trail[-1] if self.trail else None
        speed = math.hypot(x - prev[1], y - prev[2]) / ps / ((t - prev[0]) / 1000) if prev and t > prev[0] else 0.0
        self.last_speed = speed
        self.trail.append((t, x, y, pose, speed))
        keep = c["max_ms"] + c["hold_before_ms"] + c["rise_ms"] + 500
        while self.trail and t - self.trail[0][0] > keep:
            self.trail.pop(0)
        self._note_stillness(t, speed)
        if not self.moving:
            if speed >= c["start_speed"]:
                run = (self.still_start, self.last_still) if self.still_start is not None else self.prev_run
                if run is None or run[1] - run[0] < c["hold_before_ms"]:
                    self.last_reject = self.just_rejected = "no-hold"  # the hand was not still before: travelling, not signing
                elif t - run[1] > c["rise_ms"]:
                    self.last_reject = self.just_rejected = "slow-rise"
                else:
                    self.moving, self.slow_since, self.start_t = True, None, run[1]
                    self.prev_run = None
                    return "moving", None
            return "idle", None
        if speed < c["stop_speed"]:
            if self.slow_since is None:
                self.slow_since = t
        else:
            self.slow_since = None
        ended = self.slow_since is not None and t - self.slow_since >= c["end_ms"]
        too_long = t - self.start_t > c["max_ms"]
        if not ended and not too_long:
            return "moving", None
        self.moving = False
        if too_long and not ended:
            self.slow_since = None
            self.last_reject = self.just_rejected = "too-long"  # longer than one sign: wait for the next hold
            self.still_start = self.prev_run = None
            return "idle", None
        end_t = self.slow_since
        self.slow_since = None
        window = [q for q in self.trail if self.start_t <= q[0] <= end_t]
        pts = [(q[1], q[2]) for q in window]
        dur = end_t - self.start_t
        length = sum(math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]) for i in range(1, len(pts)))
        if dur < c["min_ms"] or len(pts) < 2:
            self.last_reject = self.just_rejected = "too-short"
            return "idle", None
        if length / ps < c["min_length"]:
            self.last_reject = self.just_rejected = "too-small"
            return "idle", None
        self.last_reject = None
        self.last_segment = {"start_ms": self.start_t, "end_ms": end_t, "frames": len(pts), "length_palms": length / ps}
        self.cooldown_until = t + COOLDOWN_MS
        self.trail, self.raw = [], []
        self.still_start = self.last_still = self.prev_run = None
        move = Movement((px / width, py / height) for px, py in pts)
        move.pose = _pose_of(window)
        return "idle", move


REJECT_ADVICE = {
    "no-hold": "the hand was not still before it moved (hold it still for a moment, then sign)",
    "slow-rise": "the hand started too slowly after the hold",
    "too-long": "longer than one sign (pause between signs)",
    "too-short": "too short to be a sign",
    "too-small": "too little movement (a twitch, not a sign)",
}


def describe_cut(seg: "Segmenter") -> str | None:
    """One line about the movement this frame: which frames were cut out as the sign, or why a movement was dropped."""
    if seg.just_rejected:
        return f"movement not judged: {REJECT_ADVICE.get(seg.just_rejected, seg.just_rejected)}"
    return None


def _pose_of(window):
    """Per-landmark lists aligned with the path, or None when the full pose is missing in too many frames."""
    full = [q[3] for q in window if q[3]]
    if not window or len(full) < MIN_POSE_SHARE * len(window):
        return None
    keys = list(full[0])
    out = {k: [] for k in keys}
    last = full[0]  # frames without the pose repeat the nearest earlier one (the first valid one at the start)
    for q in window:
        last = q[3] or last
        for k in keys:
            out[k].append(tuple(last[k]))
    return out


# ---------------------------------------------------------------- templates
def to_points(path) -> list:
    """The fingertip path as one stroke."""
    return [Point(float(x), float(y), 1) for x, y in path]


def to_cloud(path, pose: dict, keys) -> list:
    """Lab 5's point cloud, plus the fingertip. Every tracked landmark is ONE stroke holding its WHOLE trajectory over the
    movement (one point per frame, x and y only): the pose landmarks get stroke ids 2.. in `keys` order and the index fingertip
    of the hand is one extra stroke, id 1. Nothing is thinned out here: dollarpy's own resampling does that."""
    pts = [Point(float(x), float(y), 1) for x, y in path]
    for sid, k in enumerate(keys, start=2):
        pts += [Point(float(x), float(y), sid) for x, y in pose[k]]
    return pts


def _r(pts):
    return [[round(x, 5), round(y, 5)] for x, y in pts]


def save_templates(path, templates: list, alphabet_id: str, synthetic: bool = False, pose_parts=()) -> None:
    """templates: [(label, path), ...] where path is a list of (x, y), or a Movement with `.pose`. Picture units, so the
    file does not depend on the camera size. `pose_parts` names the pose parts that were recorded (empty = fingertip only)."""
    keys = pose_keys(pose_parts) if pose_parts else []
    rows = []
    for l, p in templates:
        row = {"label": l, "points": _r(p)}
        pose = getattr(p, "pose", None)
        if keys and pose and all(k in pose for k in keys):
            row["pose"] = {k: _r(pose[k]) for k in keys}
        rows.append(row)
    Path(path).write_text(
        json.dumps(
            {
                "format": FORMAT,
                "version": 2,
                "alphabet": alphabet_id,
                "landmark": INDEX_TIP,
                "pose_parts": list(pose_parts) if keys else [],
                "synthetic": synthetic,
                "templates": rows,
            }
        ),
        encoding="utf-8",
    )


class TemplateError(ValueError):
    pass


def load_templates(path, allow_synthetic: bool = False):
    p = Path(path)
    if not p.exists():
        raise TemplateError(f"{p} not found. Record templates first: python tools/dollarpy/record_templates.py")
    try:
        raw = json.loads(p.read_text(encoding="utf-8"))
    except json.JSONDecodeError as e:
        raise TemplateError(f"{p}: not valid JSON ({e.msg})") from e
    if not isinstance(raw, dict) or raw.get("format") != FORMAT or raw.get("version") not in (1, 2):
        raise TemplateError(f"{p} is not a {FORMAT} file")
    if raw.get("synthetic") and not allow_synthetic:
        raise TemplateError("these templates are SYNTHETIC (generated shapes, not a person's movement); pass --synthetic-templates to use them for a demo")
    out = []
    for i, t in enumerate(raw.get("templates", [])):
        pts = t.get("points")
        if not isinstance(t.get("label"), str) or (len(t["label"]) != 1 and t["label"] not in SKELETON_ACTIONS + OBJECT_ACTIONS) or not isinstance(pts, list) or len(pts) < 5 or any(len(q) != 2 for q in pts):
            raise TemplateError(f"templates[{i}] needs a one-letter label (or one of the body actions) and at least 5 [x, y] points")
        mv = Movement((float(a), float(b)) for a, b in pts)
        pose = t.get("pose")
        if pose is not None:
            if not isinstance(pose, dict) or any(not isinstance(v, list) or len(v) != len(pts) or any(len(q) != 2 for q in v) for v in pose.values()):
                raise TemplateError(f"templates[{i}].pose must have one [x, y] per point for every landmark")
            mv.pose = {k: [(float(a), float(b)) for a, b in v] for k, v in pose.items()}
        out.append((t["label"], mv))
    if not out:
        raise TemplateError("the file has no templates")
    return out, raw


class PoseAwareRecognizer:
    """dollarpy's Recognizer, used on the fingertip path alone or, when the movement and every template carry the same
    pose landmarks, on the fingertip stroke plus one stroke per pose landmark (Lab 5). `used_pose` says which one the last call used."""

    def __init__(self, templates: list):
        self.templates = templates
        self.used_pose = False

    def _keys_for(self, movement):
        pose = getattr(movement, "pose", None)
        if not pose:
            return None
        keys = list(pose)
        for _, t in self.templates:
            tp = getattr(t, "pose", None)
            if not tp or any(k not in tp for k in keys):
                return None
        return keys

    def recognize(self, movement):
        keys = self._keys_for(movement)
        self.used_pose = keys is not None
        if keys:
            try:
                rec = Recognizer([Template(l, to_cloud(t, t.pose, keys)) for l, t in self.templates])
                return rec.recognize(to_cloud(movement, movement.pose, keys))
            except (IndexError, ZeroDivisionError):
                # dollarpy cannot resample some clouds (for example when nothing moved at all): judge by the fingertip alone
                self.used_pose = False
        rec = Recognizer([Template(l, to_points(t)) for l, t in self.templates])
        return rec.recognize(to_points(movement))


def build_recognizer(templates: list) -> PoseAwareRecognizer:
    return PoseAwareRecognizer(templates)


def classify(recognizer, path, min_score: float = MOTION["min_score"]):
    """(letter, score) or None when nothing matches well enough."""
    if len(path) < 5:
        return None
    name, score = recognizer.recognize(path)
    if name is None or score < min_score:
        return None
    return name, float(score)


# Phase IV: body actions share the templates file and the recogniser with the moving letters. A label from this list is sent as an
# 'action' message (server/README.md), any other label as a 'letter'. Keep the names in step with src/nlp/remoteAction.ts.
SKELETON_ACTIONS = ("wave", "hand_on_chest", "raise_hand")
# card paths recorded in the web app (?objects=1, src/cards/trackActions.ts); only evaluated here, never classified live
OBJECT_ACTIONS = ("swipe_right", "circle", "shake")


def is_action(label: str) -> bool:
    return label in SKELETON_ACTIONS


def action_message(seq: int, name: str, score: float, demo: bool, kind: str = "skeleton") -> dict:
    """One JSON line for the sentence server (server/README.md, type 'action')."""
    return {"id": f"a{seq}", "type": "action", "kind": kind, "name": name, "score": round(score, 4), "source": "dollarpy", "demo": demo}


def letter_message(seq: int, letter: str, score: float, demo: bool) -> dict:
    """One JSON line for the sentence server (server/README.md, type 'letter')."""
    return {"id": f"l{seq}", "type": "letter", "letter": letter, "score": round(score, 4), "source": "dollarpy", "demo": demo}


@dataclass
class Pipeline:
    """Frames in, recognised letters out. Used by the webcam client and by --simulate."""

    recognizer: Recognizer
    min_score: float = MOTION["min_score"]
    segmenter: Segmenter = field(default_factory=Segmenter)

    def feed(self, t_ms: float, landmarks, width: float, height: float, pose=None):
        """Returns (state, result) where result is (letter, score) when a letter was recognised, 'unknown' when a movement did not match, else None."""
        state, path = self.segmenter.feed(t_ms, landmarks, width, height, pose)
        if path is None:
            return state, None
        hit = classify(self.recognizer, path, self.min_score)
        return state, hit if hit else "unknown"
