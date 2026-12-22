# Gaze tracking, heatmap, adaptive interface and moving signs / body actions (Phase IV, Person A)

Course rubric rows: **Gaze Tracking Heatmap & Adaptive interface (2)** and the skeleton half of **Action Recognition using $1 (1)**.
Status: everything below is built and tested with generated data. **Measured on a real camera so far: one person (Youssef), one
laptop**, the gaze error at three distances (tables below). Everything else that needs people is listed in "What does not work / is not known" and "How to measure the rest".

## What it is
| Part | Where | What it does |
|---|---|---|
| Heatmap tool | `tools/gaze/heatmap.py` | points (CSV) + a screenshot -> a heatmap picture. Reproduces Lab 7 (`data-6.csv`, `bg-image.png`) |
| Gaze estimate (browser) | `src/gaze/core.ts`, `faceTracker.ts`, `GazeProvider.tsx` | MediaPipe FaceLandmarker **in the browser** (the picture never leaves the page): iris inside the eye + head turn -> a screen position, after a 9-dot calibration |
| Gaze estimate (Python) | `tools/gaze/run_gaze.py`, `gaze_core.py` | the same maths for a video file or a free camera; writes a CSV for the heatmap tool or sends `gaze` messages to the server -> the app |
| Heatmap in the app | `src/gaze/GazeUI.tsx`, `heat.ts` | live translucent layer, one heatmap per screen (S01..S14) or all, save PNG, save CSV, clear |
| **Live highlight "You look here most"** | `rules.ts` `HighlightRule`, `heat.ts` `hottest()`, `GazeUI.tsx` `GazeSpot` | while the app is used, after about 10 s of gaze on a screen the area looked at most lights up for 4 s (and the button under it glows), then not again for 30 s |
| **Adaptive layout (next visit)** | `attention.ts`, `GazeUI.tsx` `GazeAdapt` / `AdaptNote`, CSS `[data-adapt]` | adds up how long the eyes rest on each button, per screen, in this browser; the next time the app is opened those buttons are bigger and, in unordered lists, first |
| **Eye dot** | `GazeUI.tsx` `GazeCursor` | a small blue dot where the eyes are estimated to be, on by default once calibrated, so the person sees what the app sees |
| **Eye pointer (choose by looking)** | `rules.ts` `EyeDwell`, `GazeProvider.tsx` | opt-in: rest the eyes on a button for 1.5 s, a ring on the eye dot fills and the button is chosen, like point-and-hold with the hand. **The hand wins** whenever it points |
| Gaze helper: outline | `rules.ts` `HintRule` | the button the eyes rest on for 0.8 s gets a dashed outline. Feedback only, never chooses |
| Gaze helper: "still there?" | `rules.ts` `AwayRule` | while spelling, if the eyes stay off the screen for N s (4, 6 or 10, a setting) a calm note shows for 6 s |
| Calibration, accuracy test | `calib.ts`, `session.ts` | 9 dots to calibrate (1.5 s each), **9 other dots, 3 s each** to measure the error; per-person table with `tools/gaze/accuracy_table.py` |
| Distance guard | `core.ts` `faceScale()`, `rules.ts` `MoveGuard` | knows how far the head is compared with the calibration; switches the estimate off when it is too far from it |
| **Moving signs: which frames are the sign** | `src/recognition/motionSegment.ts`, `tools/dollarpy/dollar_logic.py` `Segmenter`, `segment_video.py` | hold, move, hold: cuts out exactly the frames of the movement before $1/$P judges them (letters J, Z and body actions) |
| Body actions | `tools/dollarpy/`, `src/nlp/remoteAction.ts`, `server/actions.ts` | wave / hand on chest / raise hand recognised with `dollarpy` ($P) on the Lab 5 skeleton; a wave opens help |

Why the face model runs in the browser: the browser already owns the webcam (the overview's "one camera, one program") and the frame
bridge of Person C is not merged. `run_gaze.py` is the Python version the person file asks for (A1): it reads a video file or a free
camera and gives the same numbers. Two golden files prove the browser and Python agree: `tests/fixtures/gaze-golden.json` (features
from made-up faces, the ridge fit, the distance correction; `tools/gaze/make_golden.py`) and `tests/fixtures/motion-golden.json`
(which frames are cut from made-up fingertip tracks; `tools/dollarpy/make_motion_golden.py`).

## Turn it on
    npm run models          # also downloads face_landmarker.task (about 4 MB)
    npm run dev             # open http://localhost:5173/?gaze=1   (add &dev=1 for the developer panels)
Without `?gaze=1` nothing of this exists (no panel, no model load, no toggles). Every eye helper is **off by default**, except the
eye dot (on once calibrated). Two places to switch them:
- the **gaze panel** (bottom left, tick boxes: eye dot, eye pointer, outline, still there?, where I look, adapt layout): works on
  **every screen from the first one**, for the facilitator;
- screen 14, "Eye helpers (experimental, each one on or off)", six tiles chosen by pointing and holding like every other setting:
  **Outline**, **Still there?**, **Wait N s** (4 -> 6 -> 10 s, the delay of "still there?"), **Where I look**, **Adapt layout**,
  **Eye pointer**.
They are saved with the other settings (per person when Bluetooth knows who), so once on they are on from screen 01 next time.
Screens 01 and 02 still need a hand (raise it to start, show it for the camera check): they have nothing to choose.

## Privacy
- Gaze points show what a person looked at. They live in memory only until someone presses "Save points CSV".
- The adaptive layout keeps **only** button names (the action a button sends, for example `{"type":"CHOOSE_CONTEXT","place":"Home"}`)
  and milliseconds, per screen, in this browser's storage (`signscribe.gaze-attention.v1`). No points, no pictures, nothing sent.
  Switching "Adapt layout" off, or pointing and holding on the note "N buttons are bigger…", **forgets it at once**; the panel has
  "Forget adaptive layout data" too.
- `gaze` messages from `run_gaze.py` are passed on by the server and never stored (only counts are logged).
- The calibration is not saved between visits. `.gitignore` covers `/gaze/`, `tools/gaze/out/` and `tools/gaze/*.csv`;
  `npm run check:staged` before every commit.

## How the estimate works (so it can be explained)
1. Face mesh gives 478 points. For each eye: the iris centre, the two corners, the lids.
2. Features `[u, v, yaw, pitch]`: `u`, `v` = iris offset from the eye centre as a part of the eye width (mean of both eyes); `yaw`, `pitch`
   = where the nose sits between the cheeks / between forehead and chin. A blink (lids closer than 12% of the eye width) is skipped.
3. Calibration: 9 dots (0.8 s to settle, 1.5 s collected each). Ridge regression written from scratch (normal equations, Gaussian
   elimination) from z-scored features to the dot position. λ and "linear or with u², v², uv" are chosen by **leave-one-dot-out
   error**, so a setting that only memorises the nine dots does not win. A dot with too few rows is shown again, then the run fails.
4. Live: predict, smooth with the One-Euro filter used for the pointer (min cutoff 1.0, beta 0.5: first guesses, not tuned).
5. Distance: the face size at the calibration is kept (next section). Too far from it and the estimate is not used at all.

## Measured on a real camera (one person, one laptop, 2026-12-16; screen 1536x791)
The panel's default geometry (34 cm, 60 cm) was left as it was, so **only the pixel numbers are true**; the degrees assume 60 cm.

**Session 1 and 2, before the distance correction existed** (5-dot test, one calibration per session, no new calibration between tests):

| Where the head was | Samples | Mean error | Median error | Share of the screen width |
|---|---|---|---|---|
| usual seat (session 1) | 118 | 167 px | 169 px | about 11% |
| closer | 117 | 1142 px | 1138 px | about 74% |
| usual seat (session 2) | 119 | 193 px | 184 px | about 13% |
| farther | 117 | 492 px | 492 px | about 32% |

Leave-one-dot-out error of the two calibrations: 12.0% and 11.8% of the screen width.

**Session 3, with the distance correction measured side by side** (one calibration, leave-one-dot-out 15.2%; each test printed the
error without and with the correction and the distance ratio; the same three places done twice):

| Where the head was | Distance vs calibration | Without correction (mean / median) | With correction (mean / median) |
|---|---|---|---|
| usual seat | 102% | 216 / 137 px | 220 / 141 px |
| closer | 74% | 1871 / 1945 px | 1377 / 1421 px |
| farther | 116% | 664 / 645 px | 765 / 759 px |
| usual seat, again | 105% | 296 / 342 px | 306 / 350 px |
| closer, again | 71% | 1970 / 1899 px | 1393 / 1360 px |
| farther, again | 125% | 1692 / 1704 px | 2105 / 2085 px |

**What this says (one person only, not a result about people in general):**
- At the seat of the calibration the error is about 140 to 340 px (9 to 22% of the screen width). Enough to tell left from right
  and top from bottom, **not** enough to tell two neighbouring buttons apart. So the gaze only ever gives soft feedback.
- The error grows fast when the head moves: at 116% of the calibration distance it was already about three times the usual one.
- The distance correction (scale the estimate's offset by the distance ratio) helped when closer (about 26 to 29% less error, still
  useless) and made it **worse** when farther (15 to 24% more). The idea that "farther = the estimate falls short" is not supported;
  the head's position, not only its distance, changes. So the correction is **off by default** and stays in the panel only as a tick
  box for comparison.
- What works instead: calibrate with the person in their own seat (about 20 s; nobody has to stand at a fixed distance), and the
  **"you moved" guard**: if the distance ratio stays outside **0.9..1.1** for 1 s the gaze is switched off (no outline, no note, no
  highlight, no heatmap points, no adaptive-layout time) and the panel says to sit as before or calibrate again. It clears inside
  0.93..1.07. In session 3 the warning appeared when Youssef moved away and the text was the expected one. The limits come from this
  one person (heuristic).

## Eye dot and eye pointer
The person file (A3) first said the gaze is "feedback only, never trigger the action". Youssef changed that on 2026-12-16: the eyes may
choose, as an **opt-in** mode, because without a visible dot and a way to act the gaze felt like nothing happened. Rules:
- **Eye dot**: where the estimate is (blue dot, smoothed). Hidden when there is no calibration or the "you moved" guard is on.
- **Eye pointer** (`EyeDwell`): the estimate must be on a button or within **40 px** of it (much less than the outline's reach, so a
  guess near a button does not choose it) for **1.5 s** (longer than the hand's 0.8 s, because the eyes also read); a blink up to
  0.25 s keeps the progress; another button starts again; after a choice the same button needs the eyes to leave it for 0.6 s first.
  A ring on the eye dot fills and the button gets a solid outline while it fills. It sends exactly the event the hand's
  point-and-hold sends, so every screen behaves the same and every choice can be undone the same way.
- **The hand wins**: while the hand points, the eyes choose nothing. The eye pointer is off while calibrating and while the guard is on.
### Smart choosing (2026-12-16, after the first camera test of the eye pointer)
First camera test of the eye pointer (Youssef, one person): the dot followed the eyes but "the accuracy is very bad", sometimes the dot
went to a completely different place while he looked at one tile. The first version needed the point to rest on ONE button
for 1.5 s, which a guess that jumps by a few hundred pixels almost never does. Changes (all heuristics, tick box "smart choosing" in the
panel switches back to the first version so the two can be compared on the same seat):
- **Evidence chooser** (`TileChooser`): every estimate gives every button a share of evidence (a Gaussian of the distance to the
  button, 1 when the guess is on it, spread 0.6 x the person's own measured error, between 60 and 200 px); evidence fades with
  a time constant of 2 s; a button is chosen when it has the evidence of about 0.8 s of steady looking AND at least 1.5x the runner-up;
  another button takes the lead only with 1.3x the current leader's evidence (no flicker). A wild guess adds a little to one
  neighbour and takes nothing away from the right button; a blink only lets the evidence fade. After a choice nothing gathers
  until the eyes leave that button for 0.8 s (otherwise its neighbours would win at once). Steady looking at one tile chooses it after about a second.
- **Tint** (`data-gaze-heat`): while the pointer or the outline is on, every button gets a teal wash that grows with its evidence,
  so you see what the app thinks and can move your eyes to fix it before it chooses. The outline now shows the leading button once
  it has 60% of what choosing needs.
- **Drift correction from the hand** (`DriftLearner`, tick box "learn from my hand"): while the hand rests on a button the eyes are
  almost always on it too, so an estimate outside that button says how far it is off; a small offset (at most 150 px, rate 5% per
  estimate) moves toward putting the estimate inside the button. An estimate already inside changes nothing. It is reset at every
  calibration and shown in the panel.
- Synthetic proof only (made-up tracks, 4 tiles, noise 110 px + a fixed offset + 8% jumps to other tiles): the first version chose
  the right tile far less often than the evidence chooser, which chose it in 80 of 80 tries. **This says the logic works, not
  that it works on a real face.** Needs my camera: how many of 4 tiles are chosen right, with and without "smart choosing".
- **Live mark, no button (2026-12-16):** Youssef: a normal user will not press anything, and what the eyes rest on is not always a button. The
  "Show where I look now" button is gone; the panel has a tick box "show my marks live (also on empty places)" (`marks`): the most
  looked-at place of the last 40 s (`liveHot`, at least 30 points) is marked all the time, refreshed twice a second, on a button
  or on an empty part of the page. The heatmap never depended on buttons (it adds up every point); only the adaptive layout does,
  because it can only enlarge and reorder buttons. Estimates from another program (`run_gaze.py`) now also drive the highlight and the mark.
  Limit: the estimate is off by roughly 150 to 300 px, so a hot empty place next to a button may really be that button.
- "Where I look" / heatmap were not seen working on the camera. Cause found: every helper is OFF until ticked (the heatmap tick box,
  "where I look", "outline", "adapt layout"), and the live highlight needs about 10 s of looking on one screen and then not again for
  30 s. The panel now has a button "Show where I look now" for testing.

- Honest limit: with an error of about 140 to 340 px, big tiles (the places on 04, about 320 px wide) can work; small buttons (the
  hint bar, the command zone) will often not. Not measured yet: how often it chooses the right button. Numbers are heuristics.


### More calibration dots and cleaner rows (2026-12-16)
After the smart choosing Youssef said the accuracy was "much better" (an impression, not a measurement) and asked how to get more.
- **9, 16 or 25 calibration dots** (panel: "dots", `calibGrid`: 3x3, 4x4, 5x5 from 10% to 90% of the screen; 9 is the same nine as
  before). More dots = more data and a better fit, but a longer calibration: 2.3 s a dot, about 21, 37, 58 and 83 s (the 36-dot grid is 6x6, asked for on 2026-12-17: its six positions per side are 0.10, 0.30, 0.42, 0.58, 0.70, 0.90 so that no calibration dot sits on a corner dot of the accuracy test). The default stays 9.
  The accuracy test keeps its fixed nine dots, so tests are comparable between calibrations; the centre test dot is also a calibration
  dot in every size (as it was with nine), the other eight are at least 0.04 of the screen away from all calibration dots. The test line
  in the panel says how many dots the calibration had. Needs my camera: the same person, the same seat, 9 vs 16 vs 25 dots, one
  accuracy test each; write only what the report says.
- **Outlier rows** (`keepIndexes`): the rows of one dot are cleaned before the fit: a row is thrown away if ANY feature is more than
  3 robust spreads (1.4826 x the median absolute deviation) from that dot's median, and nothing is thrown away if too few would be
  left. The panel shows how many rows were kept and dropped. This is the browser calibration only: the Python tools read the CSV
  as it is, so `calibrate.py` on a saved CSV will not drop rows.

### Ask when unsure: numbers, then big choices, picked by looking (2026-12-17)
Why: even with smart choosing, two or three small buttons that sit close together cannot be told apart by a webcam guess that is off by 150 to 350 px. Youssef's idea: do not guess, number the candidates and show them big, then pick by looking. Eyes only, no hand gesture needed.
- `TileChooser.snapshot()` says when somebody has real evidence (at least 0.5) but no button leads clearly (the same 1.5x rule that stops the chooser from firing), and which buttons are still in the running (within 0.45 of the best, at most 3).
- `EyeSelector` (`src/gaze/ask.ts`) wraps the chooser. After that "unsure" state has lasted 1 s: the candidates get dashed outlines with the numbers 1, 2, 3 (left to right, as they sit on the screen) for 0.7 s, then the same choices come up big side by side in the middle of the screen (`zoomLayout`: 6% side margins, 4% gaps, half the screen high; about 600 px wide for two, 360 for three on a 1366 px screen, far wider than the guess error).
- Picking: the big choices use the same evidence rule as the real buttons, so looking at one for about a second picks it, and it runs the real button's action. The first 0.6 s after they appear nothing gathers evidence (the eyes are still travelling from the old place).
- Closing with nothing chosen: nobody picks within 8 s, or the eyes stay more than 120 px from every big choice for 3 s, or the real buttons disappear (screen changed), or the hand starts pointing, or the tick box is turned off. After any close it does not ask again for 2.5 s.
- Panel: tick box "ask when unsure" (on by default, needs the eye pointer) and a line that counts how many times it asked and how each ask ended (picked, timed out, looked away, cancelled). These counts are for the report; no number is recorded in the docs.
- All the numbers above are heuristics, not measured. Needs my camera: how often it asks when it should not and does not ask when it should; whether big choices are picked right the first time; whether 1 s of unsure time feels too short or too long; whether 120 px / 3 s for "looking away" is too strict with a real error of 150 px or more. Not met: nothing measured on a real face yet.

### Adapt layout, general and stronger (2026-12-17)
Why: on the camera test Youssef only noticed the adapting on "Where are you today?" (screen 04). Reasons found in the code: it counted only buttons, needed 5 s on the screen and 1.5 s / 20% on a button, changed at most two buttons by 6%, reordered only in a few lists and only on the NEXT visit. An empty place that took a lot of the looking was ignored.
- **Live growth on every screen** (`growScales`, `GROW`): while the app is open a button the eyes rest on grows from 1.06 to at most 1.18 times (full size after about 12 s of resting), up to four buttons per screen, after 3 s of looking on the screen, 1 s and 12% on the button. Transform only, with a half-second transition, so nothing around it moves. The ring and the ORDER in the lists still come only from earlier visits (frozen when the app opens). Growing makes the button's box bigger, so the eyes land on it a bit more easily and it grows a bit more: a small feedback loop that the top size limits.
- **Empty places** (`addEmpty`, `emptyHotspot`, `EMPTY`): when the estimate rests on a part of the screen with no button within the reach, the time is added to one of 16x9 cells of that screen (milliseconds per cell only, kept in this browser next to the button times, never the gaze points; switching "adapt layout" off forgets it too). The next time the screen is ENTERED (not only the next time the app is opened: see below), if the 3x3 cells around the best cell hold at least 5 s and at least 25% of all the looking on that screen, a **shortcut** appears there (`GazeShortcut`): a big card (280x104 px) with the title of the button the eyes rested on most on this screen. It is a normal point-and-hold target with the same action (hand or eye pointer). `placeChip` keeps it inside the window and off every button and the note, moving to the nearest free place, or showing nothing if there is none. It is placed once per visit of a screen and does not wander.
- **Growth limit** (`limitScale`, `limitByNeighbours`, `GROW.maxPx` 20, `GROW.minGap` 8): a grown button adds at most 20 px on each side (a long tile stays close to its own size), never reaches past the window edge, and never touches the next button: the free gap between two buttons is shared, so each uses at most half of what is free beyond 8 px and two growing neighbours never meet. Buttons only diagonal to it do not limit it. Where the gap is already under 8 px the button does not grow (the ring still shows). Cost: on screens with big tiles and a small gap (screen 04: 24 px) the growth is only a few percent; that is the room there is. Youssef's camera test: a growing button stuck to its neighbour.
- **Chosen while it grows**: the evidence for choosing is now relative to the nearest button (`CHOOSER.minBest` 0.2), the same "nearest button" the growth uses. Before, a guess about one reach from a button made it grow but gave too little evidence to fire (Youssef: "it grows but is never chosen"). The big choices of "ask when unsure" still need the eyes on them (`minBest` 1), so a guess between two big tiles picks nothing. Verified here: unit tests with made-up guesses 60-150 px from a button; browser check on screen 04. Needs my camera: whether it now chooses with the real, off-by-150-px guess without choosing the neighbour by mistake.
- **Shortcut sooner and live**: an empty place now counts when it is more than 80 px from every button (`EMPTY.near`), needs 3 s and 20% of the looking on the screen (was 5 s and 25%), and the chip appears while the screen is open (no need to leave it); the panel line shows the progress ("empty place: X s of 3 s").
- **Why "adapt layout" switched itself off (camera test, 2026-12-18)**: the note that undoes the feature was a normal target, so the eye pointer chose it when the eyes drifted to the top right: the feature turned itself off and the note (the "button on top") disappeared. The note is now hand-only: the eye chooser never sees it (`GAZE_ADAPT_OFF` is filtered out in `GazeProvider`). Eye-only people switch the feature off on the comfort screen.
- **"often" badge** (`OftenMarks`): every button that grows or got the ring carries a small teal "often" badge with an eye in its top-right corner, live, on its own fixed layer (moves nothing, takes no click). So a place the eyes keep resting on is marked even when the button cannot grow much (small gaps).
- **Shortcut easier**: an empty place needs 2 s and 12% of the looking on the screen (was 3 s / 20%). Where the eyes rest on a button the badge marks it; where they rest on an empty place the shortcut appears. All thresholds are heuristics, not measured.
- **Easier growth, numbered badges, shortcut for a favourite card (camera test, 2026-12-18)**: growth starts after 2 s of looking on the screen, 0.6 s and 10% on the button, from 1.08 to at most 1.22 times, still limited by the window, 20 px a side and the neighbours. A neighbour that does not grow gives its whole free gap (twice as much room as when both grow, the gap is only shared when both grow): on screen 04 (24 px gaps) a button now reaches about 1.10 instead of 1.03. The "often" badges carry a number, `#1 often` for the button the eyes rested on most, then `#2`, and so on (`data-often`, listed in that order). A card that gets most of the looking on a screen (`HEAVY`: 4 s and 35% of the screen's looking) now also gets the shortcut, at the empty place the eyes rested on most (any amount) or, with none yet, at the free bottom-right corner. Heuristics, not measured.
- What a screen changes into (order, ring, shortcut) is decided when the screen is entered (`gazeStore.freezeFor`) and does not move while it is used; leaving it and coming back shows what the eyes did since. First version of this froze it only when the app opened, so a shortcut needed a page reload: Youssef's camera test did not see it for that reason (and the tick box "Adapt layout" on the comfort screen, off by default, must be on).
- The shortcut is the button LOOKED at most, not the button USED most: there is no single place that counts choices, and looking time is what the profile already has.
- The note now says what changed (bigger buttons and/or a shortcut) and is still the way back (point and hold = off and forget). The panel line "adapt layout: N buttons bigger now, shortcut ..." shows it for the demo.
- Verified here: unit tests with made-up numbers (`tests/gaze-adapt-general.test.ts`) and a browser check (live growth after resting on "Shop", then a second visit with a seeded profile where a shortcut for "Home" appears near the empty corner, covers no button, and choosing it by point-and-hold chooses Home). Needs my camera: whether the growth is noticed and feels right, whether the shortcut lands where the eyes really rest (the estimate is off by 150 to 350 px), how often it appears for the wrong reason (reading, thinking), and whether the numbers (3 s, 12%, 5 s, 25%, 1.18) are good. Not met: nothing measured on a real face.

## The adaptive parts (rubric: "Adaptive interface")
**1. Live highlight, "Where I look".** While the app is open, after `150` estimates on the open screen (about 10 s) the point where the
estimates are densest (`hottest()`, the peak of the same blurred density as the heatmap) gets a soft orange spot with "You look here
most"; if a button is within the measured error of it, that button glows too. It goes after 4 s and comes again at most every 30 s;
a new screen starts counting again. It never takes a click (`pointer-events: none`) and never moves anything. Off while calibrating,
while the "you moved" guard is on, or with no calibration.

**2. Adaptive layout, "Adapt layout" (between visits).** While the app is open, every estimate that falls on a button (within the
measured error) adds its time to that button, per screen. The total is written to this browser every 5 s and when the page closes.
When the app is opened **the next time**, what was remembered is frozen (nothing moves while the person works) and on each screen the
buttons that got at least 20% of that screen's looking time (and 1.5 s; the screen needs 5 s in all) are made easier to choose:
- at most 2 per screen, marked `data-adapt="1"` / `"2"`;
- **bigger** (6%, with a stronger border): a bigger target is quicker to hit by pointing, and `transform` moves nothing around it;
- in lists without an order of their own (the places on 04, the picture cards on 10, marked `data-adapt-list`) they also come
  **first**. Lists with an order (text sizes, the command zone) never change order;
- a note under the header says "N buttons are bigger because your eyes rested there on your last visits. Point and hold here to switch
  this off." It is a point-and-hold target (event `GAZE_ADAPT_OFF`, works on every screen) and is the undo: everything goes back and
  what was remembered is forgotten.
Thresholds are heuristics (`ADAPT` in `attention.ts`). One long stare is capped at 30 minutes per button.

**3. The two helpers** (from before): Outline (reach = the person's measured error, 24..220 px; 0.8 s; 0.3 s grace) and "Still
there?" (spelling screens, face seen, more than 12% of the screen outside it for N s, shown 6 s, once per time away, any app event
clears it). Both off by default, both undone on screen 14, neither changes the layout, neither chooses anything.

## Moving signs: which frames are the sign (rubric: "Action Recognition using $1")
Some letters (J, Z) and the body actions are movements, not hand shapes. $1/$P compares a path with templates, so the path must be
exactly the movement: not the hand travelling into place before it, not the rest after it. The cutter follows the
**movement-hold model** of sign phonology (a sign's movement sits between two holds):
1. The fingertip, smoothed with the median of its last 3 positions (one jumpy landmark frame disappears), and its speed in palm sizes
   per second (so it does not matter how far the hand is from the camera).
2. **Hold, then move:** a movement may start only right after the hand was still (under 0.5 palms/s) for 150 ms, and it must get fast
   (1.2 palms/s) within 400 ms of that hold. The hand travelling into place has no hold first and is never taken for a sign.
3. The path starts at the **last still frame** (the start of the stroke is kept) and ends at the first frame of the closing hold
   (still for 250 ms; the hold itself is not in the path).
4. Kept only if 300 ms to 2 s long and at least 0.8 palm sizes of path; longer = more than one sign, dropped, not judged.
The same rules in the browser (`motionSegment.ts`, used by the letter controller for J and Z) and in Python (`Segmenter`, used by the
live classifier, the recorder and the video tools). `tests/fixtures/motion-golden.json` has made-up tracks (one letter, two letters
with a pause, the hand travelling, a jumpy frame, a tremor, a twitch, too short, too long) and both must cut the same frames.

See it on a video: `python tools/dollarpy/segment_video.py --video J_take.mp4 --plot cut.png --strip frames.png` prints the first and
last frame of every sign found and why other movements were not taken; `cut.png` is the speed over time with the cut frames in green,
`frames.png` small pictures with a green border on the frames of the sign (shows a person: do not commit). `classify_live.py` prints
"sign cut from x s to y s: n frames" for every movement it judges, and with `--debug` why a movement was not taken. The recorder says
"hold still, starting in 3" and "now! (then hold still)", so the templates are cut exactly like live movements.
All the numbers are heuristics, not measured on people.

## Body actions
Same machinery as the moving letters (`tools/dollarpy/README.md`): the fingertip path plus the 12 Lab 5 pose landmarks (shoulders,
elbows, wrists, pinky, index, hips), cut by the rules above, matched with `dollarpy` ($P). Names: `wave`, `hand_on_chest`,
`raise_hand`. In the app `skeleton:wave -> help` (the same as both hands up, for someone who cannot make the two-hand sign; the gesture
guide says so); the other two are recorded to test whether the three can be told apart. An action below 0.6 is shown but ignored; the
same action twice within 2.5 s is one movement. Every action shows a line of feedback ("Body action: wave (done)").

    python tools/dollarpy/record_templates.py --actions wave hand_on_chest raise_hand --per-letter 5 --out ana_actions.json   # one file per person
    python tools/dollarpy/evaluate_actions.py ana_actions.json bea_actions.json                                           # leave-one-person-out
    python tools/dollarpy/classify_live.py --templates ana_actions.json      # live; needs `npm run server` and the app open (close its camera tab)
    # easier than live recording: film one video per action (Windows Camera app), the action 5 times with a 1 s still pause
    # between, hand always in the picture; each movement becomes one take (fingertip only, so classify with --no-pose)
    python tools/dollarpy/templates_from_video.py --video wave=wave.mp4 --video hand_on_chest=chest.mp4 --video raise_hand=raise.mp4 --out ana_actions.json
    python tools/dollarpy/classify_live.py --templates ana_actions.json --no-pose

## Python gaze tool and the `gaze` message
    python tools/gaze/calibrate.py fit gaze-calibration.csv --out gaze-model.json        # from the panel's "Calibration CSV"
    python tools/gaze/run_gaze.py --model gaze-model.json --video face.mp4 --csv points.csv --screen 1536x791
    python tools/gaze/run_gaze.py --model gaze-model.json --camera 0 --send             # browser tab closed: one camera, one program
    python tools/gaze/run_gaze.py --simulate --send                                    # no camera: a made-up path, marked as a demo
    python tools/gaze/heatmap.py --csv points.csv --bg screenshot.png --out heat.png
`gaze` message: `{"id":"g1","type":"gaze","x":0.4,"y":0.6,"source":"run_gaze","demo":false}` (x, y as parts of the screen, -1..2),
limit `GAZE_RATE_LIMIT` (300 per 10 s). The app uses it only in gaze mode and only when it has no calibration of its own; it then
drives the same heatmap, highlight, adaptive layout and helpers.

## Scripted checks for the adaptive rules (A-4)
Do each with the camera, `/?gaze=1`, after a calibration at the person's seat. Record 40 s of each for the evidence.
0. **Eye dot and eye pointer.** After the calibration a blue dot follows your eyes (if not: tick "eye dot" in the panel). Tick
   "eye pointer" in the panel (any screen) or the tile on 14. On 04 look at one tile and keep looking: the ring on the dot fills in
   1.5 s and the tile is chosen (tick appears). Point with the hand while looking: the eyes stop choosing. Untick: no choosing.
1. **Outline.** Screen 14: Outline on (tick appears). Go to 04. Look at "Home" without pointing for 1 s: a dashed outline appears on a
   tile near where you look (it may be the neighbour: the error is about 150 to 350 px). Look elsewhere: it goes. Screen 14: Outline
   off: no outline any more. Pass = it reacts, goes away, and switching it off restores the screen.
2. **Still there?** Screen 14: Still there on, Wait 4 s. Go to 06. Look away from the screen (to the side) for 5 s: the calm note
   appears; look back: it goes. Look away again and make any gesture: it goes at once. Off on 14: never again.
3. **Where I look.** Screen 14: Where I look on. Go to 04, look mostly at one tile for 15 s: an orange spot "You look here most"
   appears on it for 4 s. It does not come back within 30 s. Off on 14: no spot.
4. **Adapt layout.** Screen 14: Adapt layout on. Go to 04 and look mostly at "Work" (and a little at "Shop") for 30 s, do not choose.
   Close the tab, open `/?gaze=1` again, go to 04: "Work" (and maybe "Shop") is bigger and first, and the note says why. Point and hold
   on the note: everything goes back and on the next visit nothing is changed (forgotten).
5. **You moved.** After calibrating, lean back clearly for 2 s: the panel shows the red-brown warning, the outline and highlight stop;
   sit as before: the warning goes.
6. **Distance (A-3b).** Optional, already done once (session 3 above).

## How to measure the rest (needs real faces, people)
1. **Gaze accuracy (A-3), at least 3 people.** Per person: type a code (P1, P2…; never a name) in the panel's "person" box, the
   screen width in cm and the measured eye distance in cm. Calibrate, then "Accuracy test (9 dots, 3 s each)" without moving.
   "Test CSV" saves `gaze-trials-P1.csv`. Then `python tools/gaze/accuracy_table.py gaze-trials-P1.csv gaze-trials-P2.csv
   gaze-trials-P3.csv --out accuracy.md` gives one row per person (samples, mean and median px, share of the width, degrees at the
   typed distance). Glasses noted. If the mean error is more than half a button, the helpers stay feedback only (they are).
2. **Heatmap of a real 30 s session.** Tick "heatmap", use the app for 30 s, "Save heatmap PNG". For one screen: pick it in the list,
   "Save points CSV" + a screenshot of the same window -> `heatmap.py --csv … --bg … --out …`.
3. **Skeleton actions (A-6).** 5 takes per action from at least 2 people (`--actions`, one file each, kept on the team drive);
   `evaluate_actions.py` (leave-one-person-out; with two people say so); then 10 live tries per action, hits out of 10.
4. **Wave in the app (A-7).** `npm run server`, the app open (`/?server=…`), `classify_live.py` with the action templates: one wave
   opens help once, the notice says "done", a second wave within 2.5 s is ignored.
5. **Moving letters.** `segment_video.py` on a few takes of J and Z of each person: does the green part cover exactly the letter?

## Evidence to hand in (person file, section 4)
| Evidence | State | How |
|---|---|---|
| Heatmap PNG from Lab 7 `data-6.csv` | made (generated with `heatmap.py` from the lab's data) | `python tools/gaze/heatmap.py --csv data-6.csv --bg bg-image.png --out lab7.png` |
| Heatmap PNG from a real 30 s session on your screen | **to do (camera)** | "How to measure" 2 |
| Accuracy table, raw numbers per person | 1 person measured (tables above); **2 more people to do** | `accuracy_table.py` |
| 40 s recording of each adaptive rule | **to do (camera)** | "Scripted checks" 1 to 5 |
| Skeleton confusion table | **to do (people)** | `evaluate_actions.py` |
| List of what does not work | below | |

## What does not work / is not known
- The gaze is too coarse to choose anything (150 to 350 px at the seat, far worse after moving). It only gives feedback.
- The distance correction does not help overall (session 3); it is off by default.
- Only one person has been measured, with the panel's default cm (so no true degrees). A-3 needs 3 people.
- The live highlight, the adaptive layout and the moving-sign cutter are verified with generated data only. How they feel and how
  often the adaptive layout picks the "right" buttons for a real person is not known.
- No wave or other body action has been recognised on a real person yet; no confusion table.
- A pointing hand can also be read as the letter D (`docs/KNOWN_ISSUES.md` #25).

## Verified here (generated data, tests) and not
Verified here: heatmap maths and the Lab 7 reproduction (`tools/gaze/test_gaze.py`, `tests/gaze-heat.test.ts`); features from made-up
faces and the TypeScript/Python agreement for features, the ridge fit and the distance correction (`tests/gaze-core.test.ts`,
golden file); the calibration walk and the 9-dot 3 s test (`tests/gaze-calib.test.ts`, `tests/gaze-session.test.ts`); the rules
(outline reach, still there, highlight, move guard: `tests/gaze-rules.test.ts`, `tests/gaze-attention.test.ts`); the adaptive-layout
store (`tests/gaze-attention.test.ts`); "ask when unsure" with made-up tracks (`tests/gaze-ask.test.ts`); live growth, empty places and the shortcut placement (`tests/gaze-adapt-general.test.ts`); the settings and `GAZE_ADAPT_OFF` (`tests/gaze-settings.test.ts`); the `gaze` and `action`
messages and server relays (`tests/gaze-message.test.ts`, `tests/action-relay.test.ts`); `run_gaze.py`, `accuracy_table.py` and the
Python features (`tools/gaze/test_gaze.py`); the moving-sign cutter in both languages (`tests/motion-segment.test.ts`,
`tools/dollarpy/test_dollarpy.py`, golden file); and in a browser (`npm run e2e:gaze`, synthetic hands, no face model): the five
tiles chosen by point-and-hold, the panel, the heatmap layer, the highlight spot, the adaptive layout on a second visit (bigger,
first, the note, undo by point-and-hold, forgotten), a wave opening help, and `run_gaze.py --simulate` reaching the app's heatmap.
**Measured on a real camera (one person):** the gaze error at three distances, with and without the correction (tables above), and
the "you moved" warning appearing. **Needs my camera / not met until measured:** everything in "What does not work / is not known" above.
