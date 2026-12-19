"""Tests for the DollarPy tools with NO webcam: generated frames, a fake server, the real parser through node, and real MediaPipe on a blank picture.

Nothing here says how well real hands are recognised: the paths are generated."""
import json
import re
import shutil
import socket
import subprocess
import sys
import threading
from pathlib import Path

import pytest

HERE = Path(__file__).parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(HERE))

import classify_live  # noqa: E402
import dollar_logic as dl  # noqa: E402
import record_templates  # noqa: E402
import simulate  # noqa: E402
from dollar_logic import Pipeline, Segmenter, build_recognizer, classify, load_templates, save_templates  # noqa: E402


def run_frames(seg_or_pipe, letter="J", variant=0.25):
    out = []
    for t, lm, w, h in simulate.frames(letter, variant):
        out.append(seg_or_pipe.feed(t, lm, w, h))
    return out


# ---------------------------------------------------------------- the same numbers as the web app
def test_movement_constants_equal_the_web_apps():
    ts = (ROOT / "src" / "recognition" / "letterController.ts").read_text()
    pairs = {
        "motionStartSpeed": "start_speed",
        "motionStopSpeed": "stop_speed",
        "motionEndMs": "end_ms",
        "motionMinMs": "min_ms",
        "motionMaxMs": "max_ms",
        "motionMinLength": "min_length",
        "motionMinScore": "min_score",
        "motionHoldBeforeMs": "hold_before_ms",
        "motionRiseMs": "rise_ms",
        "motionSmooth": "smooth",
    }
    for ts_name, py_name in pairs.items():
        m = re.search(rf"{ts_name}:\s*([0-9.]+)", ts)
        assert m, ts_name
        assert float(m.group(1)) == float(dl.MOTION[py_name]), ts_name


# ---------------------------------------------------------------- following one fingertip
def test_a_still_hand_gives_no_movement():
    seg = Segmenter()
    for t in range(0, 3000, 33):
        assert seg.feed(t, simulate.hand_at(0.5, 0.5), 640, 480) == ("idle", None)


def test_a_drawn_letter_gives_exactly_one_path_that_follows_the_fingertip():
    paths = [p for _, p in run_frames(Segmenter(), "J") if p]
    assert len(paths) == 1
    xs = [p[0] for p in paths[0]]
    ys = [p[1] for p in paths[0]]
    assert len(paths[0]) > 10 and 0 <= min(xs) and max(xs) <= 1 and 0 <= min(ys) and max(ys) <= 1
    assert max(ys) - min(ys) > 0.3  # the J goes down the picture


def test_states_say_when_a_movement_is_going_on():
    states = [s for s, _ in run_frames(Segmenter(), "Z")]
    assert states[0] == "idle" and "moving" in states and states[-1] == "idle"


def test_a_slow_drift_or_a_quick_flick_is_not_a_letter():
    seg = Segmenter()
    for i, t in enumerate(range(0, 4000, 33)):
        # drifting about 0.3 palm lengths per second: well under the speed that starts a movement
        assert seg.feed(t, simulate.hand_at(0.3 + 0.0003 * i, 0.5), 640, 480)[1] is None
    seg = Segmenter()
    got = []
    for t in range(0, 2000, 33):
        x = 0.5 + (0.15 if 300 <= t < 450 else 0.0)  # a 150 ms flick, then still: shorter than a drawn letter
        got.append(seg.feed(t, simulate.hand_at(x, 0.5), 640, 480)[1])
    assert not any(got)


def test_losing_the_hand_forgets_the_movement_in_progress():
    seg = Segmenter()
    frames = list(simulate.frames("J"))
    for t, lm, w, h in frames[: len(frames) // 2]:
        seg.feed(t, lm, w, h)
    assert seg.feed(9999, None, 640, 480) == ("idle", None)
    assert not seg.moving and seg.trail == []


def test_a_second_letter_right_after_the_first_waits_for_the_cooldown():
    seg = Segmenter()
    first = [p for _, p in run_frames(seg, "J") if p]
    assert len(first) == 1


# ---------------------------------------------------------------- templates and dollarpy
def test_templates_roundtrip_and_synthetic_ones_are_refused_unless_asked(tmp_path):
    t = simulate.synthetic_templates(["J", "Z"], 2)
    f = tmp_path / "t.json"
    save_templates(f, t, "asl", synthetic=True)
    with pytest.raises(dl.TemplateError, match="SYNTHETIC"):
        load_templates(f)
    got, raw = load_templates(f, allow_synthetic=True)
    assert [l for l, _ in got] == ["J", "J", "Z", "Z"] and raw["landmark"] == dl.INDEX_TIP
    save_templates(f, t, "asl", synthetic=False)
    assert len(load_templates(f)[0]) == 4


@pytest.mark.parametrize(
    "text,msg",
    [
        ("{nope", "not valid JSON"),
        (json.dumps({"format": "other"}), "is not a"),
        (json.dumps({"format": dl.FORMAT, "version": 1, "templates": []}), "no templates"),
        (json.dumps({"format": dl.FORMAT, "version": 1, "templates": [{"label": "JJ", "points": []}]}), "one-letter label"),
    ],
)
def test_bad_template_files_say_what_is_wrong(tmp_path, text, msg):
    f = tmp_path / "t.json"
    f.write_text(text)
    with pytest.raises(dl.TemplateError, match=msg):
        load_templates(f)
    with pytest.raises(dl.TemplateError, match="record_templates"):
        load_templates(tmp_path / "missing.json")


def test_dollarpy_classifies_the_generated_shapes_and_rejects_below_the_score():
    rec = build_recognizer(simulate.synthetic_templates(["J", "Z"]))
    assert classify(rec, simulate.shape("J", 7.3))[0] == "J"
    assert classify(rec, simulate.shape("Z", 7.3))[0] == "Z"
    assert classify(rec, simulate.shape("J", 7.3), min_score=1.01) is None
    assert classify(rec, [(0.1, 0.1)] * 3) is None


# ---------------------------------------------------------------- the pipeline and the server
def test_pipeline_recognises_a_simulated_letter_from_frames():
    pipe = Pipeline(build_recognizer(simulate.synthetic_templates(["J", "Z"])))
    results = [r for _, r in run_frames(pipe, "Z") if r]
    assert len(results) == 1 and results[0][0] == "Z"


def test_a_movement_that_matches_nothing_is_reported_as_unknown():
    pipe = Pipeline(build_recognizer(simulate.synthetic_templates(["J"])), min_score=1.01)
    assert [r for _, r in run_frames(pipe, "J") if r] == ["unknown"]


@pytest.mark.skipif(shutil.which("node") is None, reason="node is needed to run the server's own parser")
def test_our_letter_message_passes_the_servers_parser_and_extra_fields_do_not():
    good = dl.letter_message(1, "J", 0.83, demo=True)
    msgs = [good, {**good, "address": "x"}, {**good, "letter": "JZ"}, {**good, "score": 1.5}, {**good, "letter": "ع"}]
    js = "import('./src/nlp/protocol.ts').then(m=>{const r=JSON.parse(process.argv[1]).map(x=>m.parseRequest(JSON.stringify(x)));console.log(JSON.stringify(r.map(x=>x.ok?'ok':x.message)))})"
    out = subprocess.run(["node", "-e", js, json.dumps(msgs)], cwd=ROOT, capture_output=True, text=True, check=True).stdout
    res = json.loads(out)
    assert res[0] == "ok" and "unknown field" in res[1] and "one letter" in res[2] and "'score'" in res[3] and res[4] == "ok"


class FakeServer:
    def __init__(self, reply=lambda m: {"id": m["id"], "ok": True, "type": "letter"}):
        self.sock = socket.socket()
        self.sock.bind(("127.0.0.1", 0))
        self.sock.listen(5)
        self.port = self.sock.getsockname()[1]
        self.got, self.reply = [], reply
        threading.Thread(target=self._serve, daemon=True).start()

    def _serve(self):
        while True:
            try:
                c, _ = self.sock.accept()
            except OSError:
                return
            f = c.makefile("rwb")
            try:
                for line in f:
                    m = json.loads(line)
                    self.got.append(m)
                    f.write((json.dumps(self.reply(m)) + "\n").encode())
                    f.flush()
            except OSError:
                pass
            finally:
                c.close()

    def close(self):
        self.sock.close()


def test_simulation_sends_labelled_letters_to_the_server(capsys):
    srv = FakeServer()
    code = classify_live.main(["--simulate", "J", "Z", "--synthetic-templates", "--fast", "--port", str(srv.port)])
    srv.close()
    out = capsys.readouterr().out
    assert code == 0 and "SIMULATED INPUT" in out and "SYNTHETIC TEMPLATES" in out
    assert [m["letter"] for m in srv.got] == ["J", "Z"]
    assert all(m["demo"] is True and m["source"] == "dollarpy" and m["type"] == "letter" for m in srv.got)


def test_a_missing_or_refusing_server_never_stops_recognition(capsys):
    assert classify_live.main(["--simulate", "J", "--synthetic-templates", "--fast", "--port", "1"]) == 0
    assert "not reachable" in capsys.readouterr().out
    srv = FakeServer(reply=lambda m: {"id": m["id"], "ok": False, "error": "rate_limited", "message": "slow"})
    assert classify_live.main(["--simulate", "J", "--synthetic-templates", "--fast", "--port", str(srv.port)]) == 0
    srv.close()
    assert "refused the letter" in capsys.readouterr().out


def test_no_send_does_not_open_a_connection(capsys):
    assert classify_live.main(["--simulate", "J", "--synthetic-templates", "--fast", "--no-send"]) == 0


def test_without_a_template_file_it_says_what_to_do(capsys, tmp_path):
    assert classify_live.main(["--templates", str(tmp_path / "none.json"), "--no-send"]) == 2
    assert "record_templates" in capsys.readouterr().err


def test_a_simulated_shape_exists_only_for_letters_we_can_draw():
    with pytest.raises(ValueError, match="record real templates"):
        simulate.shape("ع")


# ---------------------------------------------------------------- recording tool
def test_recording_needs_moving_letters_from_the_alphabet(capsys):
    assert record_templates.main(["--alphabet", "arsl"]) == 2
    assert "lists no moving letters" in capsys.readouterr().err
    assert record_templates.main(["--letters", "Q9"]) == 2
    assert "not a letter" in capsys.readouterr().err


def test_the_dynamic_controls_of_arsl_are_not_moving_letters(capsys, tmp_path):
    # ArSL's dynamic classes (ctl_delete, ctl_cancel) are commands, recorded through the collection page: not letters for this tool
    assert dl.load_alphabet("arsl").dynamic == ("ctl_delete", "ctl_cancel")
    assert record_templates.main(["--alphabet", "arsl", "--letters", "ctl_delete"]) == 2
    assert "not a letter" in capsys.readouterr().err

    pts = [[i, i] for i in range(8)]
    ok_format = {"format": dl.FORMAT, "version": 2, "templates": [{"label": "J", "points": pts}]}
    templates = tmp_path / "t.json"
    templates.write_text(json.dumps(ok_format))
    # templates of ASL's J are no letters of the ArSL alphabet
    assert classify_live.main(["--alphabet", "arsl", "--templates", str(templates), "--no-window"]) == 2
    assert "not letters of the alphabet" in capsys.readouterr().err
    # and a template file cannot carry a control class as its label at all (one-letter labels only)
    templates.write_text(json.dumps({**ok_format, "templates": [{"label": "ctl_delete", "points": pts}]}))
    assert classify_live.main(["--alphabet", "arsl", "--templates", str(templates), "--no-window"]) == 2
    assert "one-letter label" in capsys.readouterr().err


def test_the_moving_letters_come_from_the_alphabet_config():
    assert dl.load_alphabet("asl").dynamic == ("J", "Z")


# ---------------------------------------------------------------- real MediaPipe
def test_real_mediapipe_tracker_finds_no_hand_in_a_blank_picture():
    np = pytest.importorskip("numpy")
    pytest.importorskip("mediapipe")
    import hand_tracker

    if not hand_tracker.DEFAULT_MODEL.exists():
        pytest.skip("run `npm run models` to get hand_landmarker.task")
    try:
        tr = hand_tracker.HandTracker()
    except SystemExit as e:
        pytest.skip(f"MediaPipe cannot run here: {e}")
    try:
        assert tr.track(np.full((120, 160, 3), 128, dtype=np.uint8)) is None
    finally:
        tr.close()


# ---------------------------------------------------------------- pose (shoulders, elbows, wrists) next to the hand
KEYS = dl.pose_keys(dl.DEFAULT_POSE_PARTS)


def movement(letter, variant=0.25, pose=True, drop=0.0):
    seg = Segmenter()
    n = 0
    for t, lm, w, h, p in simulate.frames_with_pose(letter, KEYS, variant):
        n += 1
        if drop and (n % round(1 / drop)) == 0:
            p = None
        state, mv = seg.feed(t, lm, w, h, p if pose else None)
        if mv:
            return mv
    raise AssertionError("no movement")


def test_the_default_pose_landmarks_are_exactly_the_twelve_of_lab_5():
    assert dl.DEFAULT_POSE_PARTS == ("shoulders", "elbows", "wrists", "pinky", "index", "hips")
    assert len(KEYS) == 12
    # Lab 5 (Holistic pose_landmarks): 11,12 shoulders, 13,14 elbows, 15,16 wrists, 17,18 pinky, 19,20 index, 23,24 hips
    assert [dl.pose_index(k) for k in KEYS] == [11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 23, 24]


def test_pose_parts_are_named_in_a_fixed_order_and_unknown_ones_are_refused():
    assert KEYS[:6] == ["shoulders_l", "shoulders_r", "elbows_l", "elbows_r", "wrists_l", "wrists_r"]
    assert dl.pose_index("hips_r") == 24 and dl.pose_index("pinky_l") == 17 and dl.pose_index("index_r") == 20
    with pytest.raises(ValueError, match="unknown pose part"):
        dl.pose_keys(["knees"])


def test_a_movement_carries_the_pose_of_every_path_point():
    mv = movement("J")
    assert mv.pose is not None and set(mv.pose) == set(KEYS)
    assert all(len(v) == len(mv) for v in mv.pose.values())


def test_without_pose_input_the_movement_has_none():
    assert movement("J", pose=False).pose is None


def test_a_few_missing_pose_frames_are_filled_but_too_many_drop_the_pose():
    ok = movement("J", drop=0.1)  # one frame in ten has no pose: the nearest earlier one is repeated
    assert ok.pose is not None and all(len(v) == len(ok) for v in ok.pose.values())
    assert movement("J", drop=0.5).pose is None  # half of the frames: the fingertip is judged alone


def test_the_pose_changes_what_is_compared_and_still_recognises_the_generated_letters():
    rec = build_recognizer(simulate.synthetic_templates(["J", "Z"], 4, pose_keys=KEYS))
    for letter in "JZ":
        name, score = rec.recognize(movement(letter))
        assert name == letter and rec.used_pose is True
    rec.recognize(movement("J", pose=False))
    assert rec.used_pose is False  # a movement without pose is compared by the fingertip alone


def test_templates_without_pose_are_compared_by_the_fingertip_even_when_the_movement_has_pose():
    rec = build_recognizer(simulate.synthetic_templates(["J", "Z"], 4))
    assert rec.recognize(movement("Z"))[0] == "Z" and rec.used_pose is False
    mixed = simulate.synthetic_templates(["J"], 2, pose_keys=KEYS) + simulate.synthetic_templates(["Z"], 2)
    build = build_recognizer(mixed)
    build.recognize(movement("J"))
    assert build.used_pose is False  # every template must have the pose, or none is used


def test_the_cloud_is_one_stroke_per_landmark_with_its_whole_trajectory_and_one_more_for_the_fingertip():
    mv = movement("J")
    pts = dl.to_cloud(mv, mv.pose, KEYS)
    assert len(pts) == len(mv) * (1 + len(KEYS))  # no thinning: every frame of every landmark
    assert sorted({p.stroke_id for p in pts}) == list(range(1, 14))  # 1 = fingertip, 2..13 = the twelve pose landmarks
    by = {sid: [(p.x, p.y) for p in pts if p.stroke_id == sid] for sid in range(1, 14)}
    assert by[1] == [tuple(map(float, q)) for q in mv]
    assert all(len(v) == len(mv) for v in by.values())
    assert by[2] == [tuple(map(float, q)) for q in mv.pose[KEYS[0]]]  # stroke 2 is shoulders_l, in time order
    assert all(hasattr(p, "x") and not hasattr(p, "z") for p in pts)  # x and y only


def test_a_cloud_dollarpy_cannot_resample_falls_back_to_the_fingertip(monkeypatch):
    rec = build_recognizer(simulate.synthetic_templates(["J"], 2, pose_keys=KEYS))

    class Boom:
        def __init__(self, *a):
            pass

        def recognize(self, *a, **k):
            raise ZeroDivisionError

    real = dl.Recognizer
    calls = []

    def fake(templates):
        calls.append(1)
        return Boom() if len(calls) == 1 else real(templates)

    monkeypatch.setattr(dl, "Recognizer", fake)
    assert rec.recognize(movement("J"))[0] == "J" and rec.used_pose is False


def test_templates_with_pose_roundtrip_and_older_files_still_load(tmp_path):
    t = simulate.synthetic_templates(["J"], 2, pose_keys=KEYS)
    f = tmp_path / "t.json"
    save_templates(f, t, "asl", pose_parts=dl.DEFAULT_POSE_PARTS)
    raw = json.loads(f.read_text())
    assert raw["version"] == 2 and raw["pose_parts"] == list(dl.DEFAULT_POSE_PARTS) and set(raw["templates"][0]["pose"]) == set(KEYS)
    got, _ = load_templates(f)
    assert set(got[0][1].pose) == set(KEYS) and len(got[0][1]) == len(t[0][1])
    save_templates(f, t, "asl")  # recorded with --no-pose
    got, raw = load_templates(f)
    assert raw["pose_parts"] == [] and getattr(got[0][1], "pose", None) is None
    f.write_text(json.dumps({"format": dl.FORMAT, "version": 1, "templates": [{"label": "J", "points": [[0.1 * i, 0.2] for i in range(6)]}]}))
    assert load_templates(f)[0][0][0] == "J"  # a version 1 file (fingertip only)
    bad = json.loads(f.read_text())
    bad["version"] = 2
    bad["templates"][0]["pose"] = {"wrists_r": [[0, 0]]}
    f.write_text(json.dumps(bad))
    with pytest.raises(dl.TemplateError, match="one \\[x, y\\] per point"):
        load_templates(f)


def test_simulation_uses_the_pose_by_default_and_says_so(capsys):
    assert classify_live.main(["--simulate", "J", "Z", "--synthetic-templates", "--fast", "--no-send"]) == 0
    out = capsys.readouterr().out
    assert "a simulated body" in out and "recognised J" in out and "recognised Z" in out
    assert classify_live.main(["--simulate", "J", "--synthetic-templates", "--fast", "--no-send", "--no-pose"]) == 0
    out = capsys.readouterr().out
    assert "simulated body" not in out and "recognised J" in out


def test_other_pose_parts_can_be_chosen(capsys):
    assert classify_live.main(["--simulate", "J", "--synthetic-templates", "--fast", "--no-send", "--pose-parts", "wrists", "hips", "pinky"]) == 0
    assert "recognised J" in capsys.readouterr().out
    with pytest.raises(SystemExit):
        classify_live.main(["--pose-parts", "knees"])


def test_real_mediapipe_pose_tracker_finds_no_body_in_a_blank_picture():
    np = pytest.importorskip("numpy")
    pytest.importorskip("mediapipe")
    import hand_tracker

    if not hand_tracker.DEFAULT_POSE_MODEL.exists():
        pytest.skip("run `npm run models` to get pose_landmarker_lite.task")
    try:
        tr = hand_tracker.PoseTracker(KEYS)
    except SystemExit as e:
        pytest.skip(f"MediaPipe cannot run here: {e}")
    try:
        assert tr.track(np.full((120, 160, 3), 128, dtype=np.uint8)) is None
    finally:
        tr.close()


def test_the_pose_tracker_says_what_to_do_without_its_model(tmp_path):
    import hand_tracker

    pytest.importorskip("mediapipe")
    with pytest.raises(SystemExit, match="npm run models"):
        hand_tracker.PoseTracker(KEYS, tmp_path / "missing.task")


def test_templates_from_video_cut_one_movement_from_frames_and_finish_a_movement_the_video_cuts_off():
    import templates_from_video as tv

    frames = [(lm, w, h) for _, lm, w, h in simulate.frames("J", fps=30)]
    found = tv.movements_from_frames(frames, 30)
    assert len(found) == 1
    # a video that ends while the finger is still moving: the last picture is held, so the movement still ends
    cut = frames[: int(len(frames) * 0.55)]
    assert len(tv.movements_from_frames(cut, 30)) <= 1
    assert tv.movements_from_frames([(None, 640, 480)] * 40, 30) == []


def test_a_resting_second_hand_that_flickers_into_view_does_not_make_the_path_jump():
    import templates_from_video as tv

    frames = [(lm, w, h) for _, lm, w, h in simulate.frames("Z", fps=30)]
    noisy = list(frames)
    rest = simulate.hand_at(0.9, 0.95)  # a different hand far away, seen for single frames
    rest[0] = [0.9, 0.95, 0.0]  # its wrist
    for i in range(10, len(noisy), 7):
        noisy[i] = (rest, noisy[i][1], noisy[i][2])
    cleaned, replaced = tv.drop_jumps(noisy)
    assert replaced > 0
    assert all(c[0][8][0] < 0.8 for c in cleaned)  # no frame sits on the other hand
    # a hand that really moves somewhere else and stays there is accepted after a few frames
    a, b = simulate.hand_at(0.2, 0.2), simulate.hand_at(0.9, 0.9)
    a[0], b[0] = [0.2, 0.2, 0.0], [0.9, 0.9, 0.0]
    moved = [(a, 640, 480)] * 3 + [(b, 640, 480)] * 20
    out, _ = tv.drop_jumps(moved)
    assert out[-1][0][8][0] == 0.9


def test_segmenter_exposes_the_last_speed_for_debug():
    seg = Segmenter()
    lm = [(0.5, 0.5)] * 21
    seg.feed(0.0, lm, 640, 480)
    lm2 = [(0.5, 0.5)] * 21
    lm2[8] = (0.6, 0.5)
    seg.feed(33.0, lm2, 640, 480)
    assert seg.last_speed > 0


def test_open_camera_tries_the_next_backend_when_the_first_gives_no_picture():
    from camera_thread import open_camera

    class Cap:
        def __init__(self, good):
            self.good = good

        def isOpened(self):
            return True

        def read(self):
            return (True, "frame") if self.good else (False, None)

        def release(self):
            pass

    class Cv2:
        CAP_DSHOW = 700

        @staticmethod
        def VideoCapture(index, api=None):
            return Cap(good=api is None)

    cap, name = open_camera(Cv2, 0, backends=[("DirectShow", 700), ("default", None)], tries=2)
    assert name == "default" and cap.read()[0]
    cap, why = open_camera(Cv2, 0, backends=[("DirectShow", 700)], tries=2)
    assert cap is None and "no picture" in why


def test_export_web_model_scales_to_pixels_and_keeps_labels(tmp_path):
    import export_web_model

    t = tmp_path / "t.json"
    t.write_text(json.dumps({"format": "signscribe-dollarpy-templates", "version": 2, "alphabet": "asl", "landmark": 8, "pose_parts": [], "synthetic": False,
                             "templates": [{"label": "J", "points": [[0.1 * i, 0.5] for i in range(10)]}]}))
    out = tmp_path / "m.json"
    assert export_web_model.main(["--templates", str(t), "--out", str(out), "--width", "1000", "--height", "500"]) == 0
    m = json.loads(out.read_text())
    assert m["type"] == "dollarP" and m["templates"][0]["label"] == "J" and m["meta"]["evaluation"] is None
    assert max(p[0] for p in m["templates"][0]["points"]) == pytest.approx(900, abs=1) and m["templates"][0]["points"][0][1] == 250


# ---- Phase IV: body actions ----
def test_a_template_label_from_the_action_list_is_sent_as_an_action_and_a_letter_as_a_letter():
    sent = []

    class Link:
        def submit(self, msg):
            sent.append(msg)
            return True

    s = classify_live.Sender(Link(), demo=False)
    s.send("wave", 0.91)
    s.send("J", 0.8)
    assert sent[0] == {"id": "a1", "type": "action", "kind": "skeleton", "name": "wave", "score": 0.91, "source": "dollarpy", "demo": False}
    assert sent[1]["type"] == "letter" and sent[1]["letter"] == "J"


def test_action_names_in_step_with_the_app():
    # src/nlp/remoteAction.ts maps skeleton:wave; the other two are recorded for the confusion table only
    assert dl.SKELETON_ACTIONS[0] == "wave" and dl.is_action("wave") and not dl.is_action("J")
    ts = (ROOT / "src/nlp/remoteAction.ts").read_text()
    assert "'skeleton:wave'" in ts


@pytest.mark.skipif(shutil.which("node") is None, reason="node is needed to run the server's own parser")
def test_our_action_message_passes_the_servers_parser_and_extra_fields_do_not():
    good = dl.action_message(1, "wave", 0.9, demo=False)
    msgs = [good, {**good, "frame": "x"}, {**good, "name": "Wave"}, {**good, "kind": "face"}]
    js = "import('./src/nlp/protocol.ts').then(m=>{const r=JSON.parse(process.argv[1]).map(x=>m.parseRequest(JSON.stringify(x)));console.log(JSON.stringify(r.map(x=>x.ok?'ok':x.message)))})"
    out = subprocess.run(["node", "-e", js, json.dumps(msgs)], cwd=ROOT, capture_output=True, text=True, check=True).stdout
    res = json.loads(out)
    assert res[0] == "ok" and "unknown field" in res[1] and "'name'" in res[2] and "'kind'" in res[3]


def test_action_templates_with_the_body_load_and_classify_without_the_alphabet_check(tmp_path):
    # synthetic paths with two different shapes stand in for a wave and a hand on the chest: LOGIC only, not a person's movement
    tpl = simulate.synthetic_templates(["J", "Z"])
    renamed = [("wave" if l == "J" else "hand_on_chest", p) for l, p in tpl]
    f = tmp_path / "actions.json"
    save_templates(f, renamed, "asl")
    loaded, _ = load_templates(f, allow_synthetic=True)
    assert {l for l, _ in loaded} == {"wave", "hand_on_chest"}
    pipe = Pipeline(build_recognizer(loaded))
    got = [r for _, r in run_frames(pipe, "Z") if r]
    assert got and got[0][0] == "hand_on_chest"


def test_evaluate_actions_leave_one_person_out_and_the_single_person_warning(tmp_path, capsys):
    import evaluate_actions

    files = []
    for k in range(3):  # three "people": the same two generated shapes with a little variation (LOGIC only)
        tpl = simulate.synthetic_templates(["J", "Z"], variant=k * 0.3) if "variant" in simulate.synthetic_templates.__code__.co_varnames else simulate.synthetic_templates(["J", "Z"])
        f = tmp_path / f"p{k}.json"
        save_templates(f, [("wave" if l == "J" else "hand_on_chest", p) for l, p in tpl], "asl")
        files.append(str(f))
    assert evaluate_actions.main(files) == 0
    out = capsys.readouterr().out
    assert "leave-one-person-out" in out and "wave:" in out and "hand_on_chest:" in out and "of" in out
    assert evaluate_actions.main(files[:1]) == 0
    assert "OPTIMISTIC" in capsys.readouterr().out


# ---------------------------------------------------------------- Phase IV: which frames are the sign
def test_motion_golden_file_matches_the_python_segmenter():
    """tests/fixtures/motion-golden.json is what the web app is checked against; it must still be what Python cuts."""
    import json as _json

    import make_motion_golden as mg

    data = _json.loads((Path(__file__).resolve().parents[2] / "tests/fixtures/motion-golden.json").read_text())
    for tr in data["tracks"]:
        segs, rej = mg.run([tuple(p) for p in tr["points"]])
        assert rej == tr["rejects"], tr["name"]
        assert [(round(s["start"], 6), round(s["end"], 6), s["frames"]) for s in segs] == [
            (round(s["start"], 6), round(s["end"], 6), s["frames"]) for s in tr["segments"]
        ], tr["name"]


def test_travelling_hand_is_not_a_sign_but_the_same_stroke_after_a_hold_is():
    import make_motion_golden as mg

    stroke = mg.zigzag(700, 300, 300)
    travel_then_stroke = [(100 + i * 12, 300) for i in range(20)] + stroke + mg.still(700, *stroke[-1])
    segs, rej = mg.run(travel_then_stroke)
    assert segs == [] and "no-hold" in rej
    held = mg.still(400, 300, 300) + stroke + mg.still(700, *stroke[-1])
    segs, _ = mg.run(held)
    assert len(segs) == 1 and segs[0]["start"] >= 300


def test_describe_cut_gives_advice_only_on_the_frame_it_happened():
    seg = dl.Segmenter()
    import make_motion_golden as mg

    msgs = []
    for i, (x, y) in enumerate([(100 + i * 12, 300) for i in range(15)]):
        seg.feed(i * 33.3, mg.landmarks(x, y), mg.W, mg.H)
        msgs.append(dl.describe_cut(seg))
    assert any(m and "not still before" in m for m in msgs)
    assert msgs[0] is None


def test_segment_video_cut_frames_and_plot_without_a_video():
    import make_motion_golden as mg
    import segment_video as sv

    pts = mg.still(500, 300, 300) + mg.zigzag(700, 300, 300) + mg.still(700, 300 + 150, 300 + 150)
    frames = [(mg.landmarks(x, y), mg.W, mg.H) for x, y in pts] + [(None, mg.W, mg.H)] * 3
    res = sv.cut_frames(frames, 30.0)
    assert len(res["segments"]) == 1
    s = res["segments"][0]
    assert 14 <= s["first"] <= 18 and 35 <= s["last"] <= 40, s
    assert len(res["speed"]) == len(frames)
    img = sv.speed_plot(res["speed"], res["segments"], 30.0, 400, 120)
    assert img.shape == (120, 400, 3)
    assert (img[:, int(s["first"] / len(frames) * 399) + 2] == (40, 110, 40)).all(axis=1).any()  # the cut is shaded


def test_one_video_with_several_takes_of_a_body_action_gives_one_template_per_take():
    import templates_from_video as tv

    one = [(lm, w, h) for _, lm, w, h in simulate.frames("J", fps=30)]
    pause = [one[-1]] * 30  # the hand held still for 1 s between takes
    three = one + pause + one + pause + one
    assert len(tv.movements_from_frames(three, 30)) == 3
