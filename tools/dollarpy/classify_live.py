#!/usr/bin/env python3
"""Classify moving letters live from a webcam with DollarPy and send each recognised letter to the sentence server.

    python tools/dollarpy/classify_live.py                    # webcam + your recorded templates.json
    python tools/dollarpy/classify_live.py --no-send          # only print
    python tools/dollarpy/classify_live.py --simulate J --synthetic-templates     # DEMO without a webcam (generated paths)

The server relays the letter to the web app, which shows "dollarpy: J" and adds it when you point at it and hold.
Templates recorded with `record_templates.py --actions wave` are sent as body ACTIONS instead (a wave opens the help screen)."""
from __future__ import annotations

import argparse
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))

from dollar_logic import (  # noqa: E402
    DEFAULT_POSE_PARTS,
    describe_cut,
    MOTION,
    POSE_PARTS,
    Pipeline,
    ServerLink,
    TemplateError,
    action_message,
    build_recognizer,
    is_action,
    letter_message,
    load_alphabet,
    load_templates,
    pose_keys,
)
from camera_thread import LatestFrame, open_camera  # noqa: E402
from server_link import BackgroundLink  # noqa: E402
from simulate import SIM_BANNER, SHAPES, frames, frames_with_pose, synthetic_templates  # noqa: E402

DEFAULT_TEMPLATES = Path(__file__).parent / "templates.json"


class Sender:
    """Sends a recognised letter; never lets a missing server stop the recognition."""

    def __init__(self, link, demo: bool, log=print):
        self.link, self.demo, self.log, self.seq = link, demo, log, 0

    def send(self, letter: str, score: float) -> bool | str:
        """True = sent and accepted, False = not sent, "queued" = handed to the sender thread (BackgroundLink)."""
        if self.link is None:
            return False
        self.seq += 1
        # a label from SKELETON_ACTIONS (wave ...) is an action, every other label a letter
        message = action_message(self.seq, letter, score, self.demo) if is_action(letter) else letter_message(self.seq, letter, score, self.demo)
        if hasattr(self.link, "submit"):  # Lab 4: the camera loop never waits for the network
            return "queued" if self.link.submit(message) else False
        try:
            ans = self.link.send(message)
        except OSError as e:
            self.log(f"server not reachable ({type(e).__name__}): the letter was recognised but not sent")
            return False
        if not ans.get("ok"):
            self.log(f"server refused the letter: {ans.get('error')}: {ans.get('message')}")
            return False
        return True


def handle(result, sender: Sender, log=print) -> None:
    if result == "unknown":
        log("a movement was seen but it did not match any template well enough")
    elif result:
        letter, score = result
        sent = sender.send(letter, score)
        note = "  -> queued for the server (sender thread)" if sent == "queued" else "  -> sent to the server" if sent else ""
        log(f"recognised {'action ' if is_action(letter) else ''}{letter}  (score {score:.2f}){note}")


def run_simulation(letters, pipe: Pipeline, sender: Sender, realtime: bool, log=print, keys=()) -> list:
    log(SIM_BANNER)
    found = []
    for k, letter in enumerate(letters):
        last = 0.0
        src = frames_with_pose(letter, keys, variant=k + 0.25) if keys else ((*f, None) for f in frames(letter, variant=k + 0.25))
        for t, lm, w, h, pose in src:
            if realtime:
                time.sleep(max(0.0, (t - last) / 1000))
                last = t
            _, res = pipe.feed(t + k * 10_000, lm, w, h, pose)
            if res:
                handle(res, sender, log)
                found.append(res)
    return found


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--templates", default=str(DEFAULT_TEMPLATES))
    ap.add_argument("--alphabet", help="config/alphabets/<name>.json (default: the active one)")
    ap.add_argument("--min-score", type=float, default=MOTION["min_score"], help="dollarpy score needed to accept a letter (same default as the web app)")
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=8788)
    ap.add_argument("--no-send", action="store_true", help="do not talk to the server")
    ap.add_argument("--camera", type=int, default=0)
    ap.add_argument("--model", help="hand_landmarker.task (default: public/models)")
    ap.add_argument("--pose", action=argparse.BooleanOptionalAction, default=True, help="use the body (MediaPipe Pose) next to the hand when the templates have it (default on; --no-pose for the fingertip alone)")
    ap.add_argument("--pose-parts", nargs="+", default=list(DEFAULT_POSE_PARTS), choices=list(POSE_PARTS), help="pose landmarks for --simulate / --synthetic-templates (real templates carry their own list); default: all twelve of Lab 5")
    ap.add_argument("--pose-min-visibility", type=float, default=0.0, help="drop the pose of a frame when a landmark is less visible than this (default 0: use every landmark as MediaPipe gives it, like Lab 5)")
    ap.add_argument("--pose-model", help="pose_landmarker_lite.task (default: public/models)")
    ap.add_argument("--no-window", action="store_true")
    ap.add_argument("--save-frame", metavar="PNG", help="write one picture from the camera to this file after 2 seconds (to see what the camera really gives: black, upside down, the wrong camera)")
    ap.add_argument("--debug", action="store_true", help="twice a second print: hand seen or not, the fingertip speed peak, and the start threshold (why nothing is recognised)")
    ap.add_argument("--simulate", nargs="+", metavar="LETTER", help=f"DEMO: feed generated paths instead of a webcam ({', '.join(SHAPES)})")
    ap.add_argument("--synthetic-templates", action="store_true", help="DEMO: use generated templates instead of a recorded file")
    ap.add_argument("--fast", action="store_true", help="with --simulate: do not wait in real time")
    a = ap.parse_args(argv)
    try:
        alphabet = load_alphabet(a.alphabet)
        sim_keys = pose_keys(a.pose_parts) if a.pose else []
        if a.synthetic_templates:
            letters = sorted(set(a.simulate or SHAPES))
            templates = synthetic_templates(letters, pose_keys=sim_keys)
            print("*** SYNTHETIC TEMPLATES: generated shapes" + (" and a simulated body" if sim_keys else "") + ", not a person's movement ***")
            raw = {"pose_parts": list(a.pose_parts) if sim_keys else []}
        else:
            templates, raw = load_templates(a.templates)
            if a.simulate and a.pose and raw.get("pose_parts"):
                sim_keys = pose_keys(raw["pose_parts"])
        unknown = sorted({l for l, _ in templates if l not in alphabet.letters and not is_action(l)})
        if unknown:
            raise TemplateError(f"templates for {' '.join(unknown)} are not letters of the alphabet '{alphabet.id}'")
    except (TemplateError, ValueError) as e:
        print(f"error: {e}", file=sys.stderr)
        return 2
    pipe = Pipeline(build_recognizer(templates), a.min_score)
    link = None if a.no_send else ServerLink(a.host, a.port)
    sender = Sender(link, demo=a.simulate is not None or a.synthetic_templates)
    try:
        if a.simulate:
            found = run_simulation(a.simulate, pipe, sender, not a.fast, keys=sim_keys)
            return 0 if found else 1
        # live: three threads (Lab 4): the camera reader, this loop (MediaPipe + dollarpy), and the sender
        if link is not None:
            def answered(msg, ans):
                if not ans.get("ok"):
                    print(f"server refused the letter: {ans.get('error')}: {ans.get('message')}", flush=True)

            def unreachable(msg, e):
                print(f"server not reachable ({type(e).__name__}): the letter was recognised but not sent", flush=True)

            link = BackgroundLink(link, on_answer=answered, on_error=unreachable)
            sender.link = link
        import cv2
        from hand_tracker import DEFAULT_MODEL, DEFAULT_POSE_MODEL, HandTracker, PoseTracker

        tracker = HandTracker(a.model or DEFAULT_MODEL)
        # the body is tracked only when the templates were recorded with it (otherwise the fingertip alone is compared)
        have_keys = pose_keys(raw.get("pose_parts") or []) if a.pose else []
        pose_tracker = PoseTracker(have_keys, a.pose_model or DEFAULT_POSE_MODEL, min_visibility=a.pose_min_visibility) if have_keys else None
        if a.pose and not have_keys:
            print("these templates have no pose (recorded with --no-pose): comparing the fingertip alone")
        cap, how = open_camera(cv2, a.camera)
        if cap is None:
            print(f"error: {how}", file=sys.stderr)
            return 2
        print(f"camera {a.camera}: {how} backend")
        print(f"tracker: {tracker.describe()}")
        print(pose_tracker.describe() if pose_tracker else "pose: off")
        print("Draw a moving letter in the air with your index finger. q quits.")
        camera = LatestFrame(cap)
        t0 = time.monotonic()
        dbg = {"t": 0.0, "peak": 0.0, "seen": 0, "n": 0, "bright": 0.0, "saved": a.save_frame is None}
        try:
            while True:
                ok, frame = camera.read()
                if not ok:
                    print("the camera gave no picture")
                    return 2
                h, w = frame.shape[:2]
                rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
                lm = tracker.track(rgb)
                pose = pose_tracker.track(rgb) if pose_tracker else None
                _, res = pipe.feed((time.monotonic() - t0) * 1000, lm, w, h, pose)
                if res:
                    cut = pipe.segmenter.last_segment
                    if cut:
                        print(f"sign cut from {cut['start_ms'] / 1000:.2f} s to {cut['end_ms'] / 1000:.2f} s: {cut['frames']} frames, "
                              f"{cut['length_palms']:.1f} palm sizes of path", flush=True)
                    handle(res, sender)
                why = describe_cut(pipe.segmenter)
                if why and a.debug:
                    print(why, flush=True)
                if not dbg["saved"] and time.monotonic() - t0 >= 2.0:
                    ok_w = cv2.imwrite(a.save_frame, frame)
                    print(f"saved one camera picture ({w}x{h}) to {a.save_frame}" if ok_w else f"could not write {a.save_frame}", flush=True)
                    dbg["saved"] = True
                if a.debug:
                    dbg["bright"] = max(dbg["bright"], float(frame.mean()))
                    now = time.monotonic()
                    dbg["n"] += 1
                    dbg["seen"] += lm is not None
                    dbg["peak"] = max(dbg["peak"], pipe.segmenter.last_speed if lm is not None else 0.0)
                    if now - dbg["t"] >= 0.5:
                        print(f"debug: hand seen in {dbg['seen']}/{dbg['n']} pictures, fingertip speed peak {dbg['peak']:.2f} (a movement starts at {pipe.segmenter.cfg['start_speed']}), picture {w}x{h}, brightness {dbg['bright']:.0f}/255 (under 20 = a black picture), state {_}", flush=True)
                        dbg.update(t=now, peak=0.0, seen=0, n=0, bright=0.0)
                if not a.no_window:
                    cv2.imshow("classify live", cv2.flip(frame, 1))
                    if cv2.waitKey(1) & 0xFF == ord("q"):
                        break
        except KeyboardInterrupt:
            pass
        finally:
            camera.stop()
            print(f"camera pictures skipped while busy: {camera.skipped}"
                  + (f"; sender thread: {link.counts()}" if hasattr(link, 'counts') else ""))
            cap.release()
            tracker.close()
            if pose_tracker:
                pose_tracker.close()
            if not a.no_window:
                cv2.destroyAllWindows()
        return 0
    finally:
        if link:
            link.close()


if __name__ == "__main__":
    raise SystemExit(main())
