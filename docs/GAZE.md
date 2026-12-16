# Gaze tracking, heatmap, gaze helpers and body actions (Phase IV, Person A)

Course rubric rows: **Gaze Tracking Heatmap & Adaptive interface (2)** and the skeleton half of **Action Recognition using $1 (1)**.
Status: built and tested with generated data. **Nothing here has been measured on a real face yet** (see "How to measure it").

## What it is
| Part | Where | What it does |
|---|---|---|
| Heatmap tool | `tools/gaze/heatmap.py` | points (CSV) + a screenshot -> a heatmap picture. Reproduces Lab 7 (`data-6.csv`, `bg-image.png`) |
| Gaze estimate | `src/gaze/core.ts` (+ `tools/gaze/gaze_core.py`, same maths, golden file) | iris position inside the eye + head turn -> a screen position, after a 9-dot calibration |
| Face model feed | `src/gaze/faceTracker.ts`, `GazeProvider.tsx` | MediaPipe FaceLandmarker **in the browser** (the camera picture never leaves the page); reads the same camera stream as the hand tracker, so there is no camera clash on Windows |
| Heatmap in the app | `src/gaze/GazeUI.tsx`, `heat.ts` | live translucent layer, one heatmap per screen (S01..S14) or all, save PNG, save CSV, clear |
| Calibration and accuracy test | `src/gaze/calib.ts`, `session.ts` | 9 dots to calibrate, 5 different dots to measure the error, pixels and degrees |
| Gaze helper 1: outline | `src/gaze/rules.ts` `HintRule` | the button the eyes rest on for 0.8 s gets a dashed outline. **Feedback only**, never chooses |
| Gaze helper 2: "still there?" | `src/gaze/rules.ts` `AwayRule` | while spelling, if the eyes stay off the screen for 6 s a calm note shows for 6 s |
| Body actions | `tools/dollarpy/`, `src/nlp/remoteAction.ts`, `server/actions.ts` | a recorded movement of the upper body (wave) is recognised with `dollarpy` ($P) and sent as an `action` message; a wave opens help |

Why the face model runs in the browser: the browser already owns the webcam (the overview's "one camera, one program"), and a Python
service would need the frame bridge. The calibration maths is also in Python (`tools/gaze/calibrate.py`) so the files the panel exports
can be re-fitted and the accuracy re-computed offline for the report. A golden file (`tests/fixtures/gaze-golden.json`, made by
`tools/gaze/make_golden.py`) makes both implementations produce the same numbers.

## Turn it on
    npm run models          # also downloads face_landmarker.task (about 4 MB; optional)
    npm run dev             # open http://localhost:5173/?gaze=1   (add &dev=1 for the developer panels)
Without `?gaze=1` nothing of this exists (no panel, no model load, no toggles). The two helpers are OFF by default; they are switched on
screen 14 ("Eye helpers (experimental)"), by pointing and holding, and saved with the other settings (per person when Bluetooth knows who).

## Privacy
Gaze points show what a person looked at. They live in memory only until someone presses "Save points CSV". Nothing is sent anywhere.
`.gitignore` covers `/gaze/`, `tools/gaze/out/` and `tools/gaze/*.csv`; `npm run check:staged` before every commit. The calibration is
not saved between visits.

## How the estimate works (so it can be explained)
1. Face mesh gives 478 points. For each eye: the iris centre, the two corners, the lids.
2. Features `[u, v, yaw, pitch]`: `u`, `v` = iris offset from the eye centre as a part of the eye width (mean of both eyes); `yaw`, `pitch` =
   where the nose sits between the cheeks / between forehead and chin. A blink (lids closer than 12% of the eye width) is skipped.
3. Calibration: look at 9 dots (0.8 s to settle, 1.5 s collected each). Ridge regression (written from scratch: normal equations, Gaussian
   elimination) from z-scored features to the dot position. λ and "linear or with u², v², uv" are chosen by **leave-one-dot-out error**, so a
   setting that only memorises the nine dots does not win. A dot with too few rows is shown again, then the run fails instead of guessing.
4. Live: predict, smooth with the One-Euro filter already used for the pointer (min cutoff 1.0, beta 0.5: first guesses, not tuned).
5. Distance (see the next section): the face size at the calibration is kept, and later estimates are corrected by how much closer or farther
   the head is now. If the head is far from where it was calibrated, the estimate is not used at all.

## Distance between the head and the screen
**Measured on a real camera (one person, one laptop, 2026-12-16, before any correction existed; screen 1536x791, the panel's default 34 cm / 60 cm):**
a calibration at the usual seat, then the 5-dot accuracy test three times WITHOUT calibrating again.

| Where the head was | Samples | Mean error | Median error | Share of the screen width |
|---|---|---|---|---|
| usual seat (first session) | 118 | 167 px | 169 px | about 11% |
| closer | 117 | 1142 px | 1138 px | about 74% |
| usual seat (second session, same calibration) | 119 | 193 px | 184 px | about 13% |
| farther | 117 | 492 px | 492 px | about 32% |

The leave-one-dot-out error of the two calibrations was 12.0% and 11.8% of the screen width. The distances for "closer" and "farther" were not
measured in cm, so the degrees the panel printed for those two (22.85°, 10.28°) are NOT true degrees (they assume 60 cm): use pixels.
One person, one session, one laptop: not a result about people in general.

**What this means:** a calibration is only good near the distance it was made at. Moving closer by a small amount is enough to make the
estimate useless for choosing anything, which is why gaze is only used for soft feedback.

**What the app does about it (heuristics, all of it needs to be measured again on a real camera, see "How to measure" step 5):**
- *Distance correction (a hypothesis).* The same eye turn covers more of the screen when the head is farther, so a model fitted at one
  distance overshoots when the head comes closer. The face size (distance between the two outer eye corners, in 3D so a turned head does not
  look farther) is kept at the calibration; the estimate's offset from the screen centre is multiplied by `distance now / distance at the
  calibration`. At the same distance nothing changes. The panel has a tick box "distance correction" and the accuracy test prints both
  numbers (without and with it) and the distance ratio of the test, so it is easy to see whether it helps. With generated data the correction
  removes the simulated overshoot exactly (`tests/gaze-core.test.ts`, `tests/gaze-session.test.ts`); that proves the formula and the wiring, not
  that real eyes and a real mesh behave that way.
- *"You moved".* If the distance ratio stays outside 0.8..1.25 for 1 s the panel says the gaze is switched off and what to do (sit as you
  did, or calibrate again). While it is on, the outline helper, the "still there?" helper and the heatmap do not use the estimate (they would be
  wrong). It clears when the ratio is back inside 0.85..1.2. The limits are guesses, not measured.
- *The outline reach follows the measured error.* The reach around a button is the median error of the last accuracy test (corrected one if
  the correction is on), else the calibration's leave-one-dot-out error in pixels, else 24 px; always between 24 and 220 px.
- *For a demo with a new person:* press Calibrate (about 20 s) with that person in their own seat. Nobody has to stand at a fixed distance.

## Gaze helper rules (heuristics, to be tuned on real eyes)
- Outline: the gaze must be within the reach of a button (24 px by default, then the measured error of this person, 24..220 px) for 0.8 s; a gap in the estimate of up to 0.3 s does not flicker it off; looking at another
  button removes the outline at once.
- Still there?: needs a calibration and a face in the picture (no face = the person left, not "looking away"); the eyes must be more than 12% of
  the screen outside it for 6 s; shown for 6 s; goes away by itself, when the eyes return, or when the person does anything (any app event);
  shown once per time away.
- Both have an undo (switch the helper off on screen 14), neither changes the layout, neither chooses anything.

## Body actions
Same machinery as the moving letters (`tools/dollarpy/README.md`): the fingertip path plus the 12 Lab 5 pose landmarks, cut into movements by
fingertip speed, matched with `dollarpy` ($P). Names: `wave`, `hand_on_chest`, `raise_hand`. In the app only `skeleton:wave -> help` has a
function (the same as both hands up, for someone who cannot make the two-hand sign); the other two are recorded to test whether the three can be
told apart. An action below 0.6 is shown but ignored; the same action twice within 2.5 s is one movement. Every action shows a line of feedback
("Body action: wave (done)").

    python tools/dollarpy/record_templates.py --actions wave hand_on_chest raise_hand --per-letter 5 --out ana_actions.json   # one file per person
    python tools/dollarpy/evaluate_actions.py ana_actions.json bea_actions.json                                           # leave-one-person-out
    python tools/dollarpy/classify_live.py --templates ana_actions.json      # live; needs `npm run server` and the app open
Limit: movements are found from the fingertip speed, so the hand must be in the picture during the movement.

## How to measure it (needs a real face, a real screen, people)
1. **Gaze accuracy (A-3).** `npm run dev`, open `/?gaze=1`, sit at your usual distance, face lit from the front. Panel: Calibrate (9 dots), then
   Accuracy test (5 dots), type the screen width in cm and the eye-to-screen distance in cm (measure them). Write the panel's line (samples, mean
   px, median px, degrees) per person; at least 3 people, glasses noted. "Calibration CSV" / "Test CSV" can be re-checked with
   `python tools/gaze/calibrate.py fit gaze-calibration.csv` and `... accuracy gaze-trials.csv --width W --height H --screen-cm C --distance-cm D`.
   If the mean error is more than half the size of a button, the outline helper is feedback only and the report says so.
2. **Heatmap.** Tick "heatmap", look around for 30 s, "Save heatmap PNG". For one screen: pick it in the list. "Save points CSV" + a screenshot
   of the same window size -> `python tools/gaze/heatmap.py --csv gaze-6-1440x900.csv --bg screenshot.png --out out.png`.
3. **Helpers.** Screen 14 -> choose "Both"; follow the checks in the person file (A-4).
4. **Distance sensitivity (A-3b).** Calibrate once at the usual seat. Then run the Accuracy test at the usual seat, clearly closer and clearly
   farther, without calibrating again, and keep the panel's whole line each time (it shows the error without and with the distance correction
   and the distance ratio). Measure the real eye-to-screen distance for each (a ruler) if the degrees are wanted. Repeat with the tick box
   "distance correction" off for comparison. Say honestly in the report whether the correction helped.
5. **Body actions (A-6).** Each person records 5 takes per action; `evaluate_actions.py` on the files; then 10 live tries per action.

## Verified here (generated data) and not
Verified here: heatmap maths and the Lab 7 reproduction (`tools/gaze/test_gaze.py`, `tests/gaze-heat.test.ts`), the features from made-up face points
(`tests/gaze-core.test.ts`), the ridge fit and the TypeScript/Python golden agreement, the calibration walk (`tests/gaze-calib.test.ts`), both
rules with made-up gaze and clocks (`tests/gaze-rules.test.ts`), the settings (`tests/gaze-settings.test.ts`), the `action` message, server relay
and app mapping (`tests/action-relay.test.ts`, `tools/dollarpy/test_dollarpy.py`), and in a browser the panel, comfort toggles chosen by
point-and-hold, heatmap layer, calm note and a wave opening help (`npm run e2e:gaze`, synthetic hands, no face model).
Also verified here: the distance maths and its golden file (`tests/gaze-core.test.ts`, `tools/gaze/test_gaze.py`), the face size kept at the
calibration and the corrected report (`tests/gaze-session.test.ts`), the move guard and the reach of the outline (`tests/gaze-rules.test.ts`).
**Measured on a real camera (one person):** the gaze error at the usual seat and its collapse when the head moves (the table above).
**Needs my camera / not measured:** whether the distance correction helps on a real face (the table above is from before it existed), the
face-size reading itself on a real mesh, the "you moved" limits, whether the helpers feel right, any real wave recognition rate. Not met until
measured.
