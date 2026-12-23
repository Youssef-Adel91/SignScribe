# SignScribe

A camera-controlled interface that turns hand signs into written sentences. No keyboard, mouse or touch
once it is running: you raise a hand to start, point and hold to choose, and use thumbs, a fist and an
open palm for yes / no / delete / space.

Status: all 7 phases are built (plus Phase II additions: the person's profile sets the page colours, male = blue and green, female = pink, from screen 03 or the Bluetooth device list): camera and gestures, comfort settings and speech, a comparison study (camera vs keyboard and mouse), letter and picture-card tooling, a sentence server, an accessibility audit and performance tools. **Not done yet:** trained letter and card models, a test on a real camera, a study with people, a try with the live language model. See `docs/WHATS_LEFT.md`, `PLAN.md`, and `docs/DONE.md` for what is proven and what still needs a real camera.

## Run it

    npm ci
    npm run models     # once, needs internet: copies the MediaPipe and ONNX Runtime wasm and downloads the hand model (about 8 MB)
    npm run dev        # http://localhost:5173  (allow the camera when the browser asks)

Without `npm run models` the app still starts and tells you "Hand model not found". Use Chrome or Edge on a laptop
with a webcam. `localhost` counts as a secure origin, so no https is needed for development.

## Accounts (optional)

Sign up / Log in cards on the welcome screen, by face only (no e-mail, no password), with name, settings, words and last place saved in Supabase: see [docs/ACCOUNT.md](docs/ACCOUNT.md). Needs the sentence server and the face tool running. Off unless `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` are set; run `supabase/schema.sql` and allow anonymous sign-ins first. Browser check: `npm run e2e:account`.

## Sentence server (optional)

    npm run server     # see server/README.md; then open /?server=ws://localhost:8787

Without it the app writes sentences with simple offline rules. With it, a language model suggests a nicer one that must pass a safety rule (only your words plus helper words).

## Developer switches (all need `?dev=1`; without it the app takes only camera input)

| URL                     | What it does                                                                                       |
| ----------------------- | -------------------------------------------------------------------------------------------------- |
| `/?dev=1`               | real camera + two panels: the **Dev simulator** (jump to any screen, send gestures) and **Vision debug** (fps, inference ms, gesture + confidence, pointer, dwell, command progress) |
| `/?dev=1#7`             | jump to screen 7                                                                                   |
| `/?dev=1&vision=off`    | no camera at all (layout work, screenshots)                                                        |
| `/?study=1`             | comparison study console (facilitator): camera vs keyboard + mouse, surveys, CSV export. See `docs/STUDY.md` |
| `/?study=1&second=eyes` | the same study without a keyboard: pointing by hand vs choosing by looking (docs/STUDY_SCRIPT.md) |
| `/?collect=1`           | data collection for the letter model (researcher tool): guided run (5 takes per letter by default, automatic), per-letter gaps. See `docs/MODEL_HANDOFF.md` |
| `/?woz=1`               | Wizard of Oz: a facilitator types the letters (no model needed) |
| `/?perf=1`              | record 30 s of fps / model time / stalls on the real camera (`docs/PERF.md`) |
| `/?server=ws://localhost:8787` | use the sentence server (localhost only) |
| `/?cards=print`         | printable sheet of the picture cards |
| `/?objects=1`           | record picture-card movements (swipe right, circle, shake) and count live hits; tools/dollarpy/README.md |
| `/?actions=1` | record and test the body actions (wave, hand on chest, raise hand) with live guidance; the files are data, never in git |
| `/?actions=1&letters=1` | the same page for the moving letters J and Z; `/?jz=1` then uses these recordings on the spelling screens of this browser |
| `/?body=1` | a wave opens and closes help, recognised by the app with the recordings made at `/?actions=1` in this browser |
| `/?dev=1&tracks=1#10`   | screen 10 with the **Card tracks** panel: boxes with id and class, id counter, track recorder (`docs/CARDS.md`) |
| `/?content=1`           | words by place and user (keyboard + mouse editor; with `&server=...` stored on the server). See `docs/CONTENT.md` |
| `/?dev=1&vision=mock`   | no camera; `window.__signscribe.play(hands, ms)` feeds synthetic landmarks (used by `npm run e2e`) |

## Checks

The whole project in one document (architecture, features with their tests, models and what is NOT trained, known issues): `docs/PROJECT_STATUS.md`.

Running the Phase II demo on real hardware (Bluetooth band/beacon, DollarPy with a webcam): `docs/REAL_HARDWARE.md`. State for coding agents: `docs/AGENT_HANDOFF.md`.

Phase IV, Person B: the Unity AR app that shows each finished word in 3D with a picture and an explanation (`unity/README.md`, `docs/AR.md`), the optional in-app AR tag (screen 14), the context-aware service table (`docs/CONTEXT_SERVICE.md`) and the heuristic evaluation template (`docs/heuristic/template.md`).

Phase II submission (every grading row, where it is, how to show it; team and links): `docs/PHASE2_SUBMISSION.md`. Scenario, PACT and the needs survey: `docs/phase1/`. Survey critical analysis: `docs/SURVEY_CRITIQUE.md`. Training the letter models on Kaggle: `notebooks/kaggle/`.

    npm run verify     # runs every check below and prints one table (needs `npm run models` once)

    npm run check      # typecheck, lint, unit tests, production build
    npm run e2e        # needs a build: whole flow driven by synthetic hands, no mouse or keyboard; camera error messages
    npm run e2e:ar-off # needs a build: the same flow with the AR word tag off (npm run e2e runs it with the tag on)
    npm run e2e:words  # needs a build: finished words go from the app through the server to an AR subscriber (TCP)
    npm run unity:check # needs mcs (Mono): C# tests of the Unity helpers, and every Unity script compiled against a stand-in
    npm run layout     # needs a build: no scrolling or overflow on any screen at 1280x720, 1440x900, 1920x1080 (fails on any Normal or Large text overflow; Extra large is only counted, KNOWN_ISSUES #3)
    npm run axe        # needs a build: axe-core (WCAG A / AA) on 62 pages and states
    npm run bench      # CPU time of our own code per frame (no camera)
    npm run e2e:server # needs a build: the app with a real sentence server, a dead one and a hostile one
    npm run e2e:cards  # needs `npm run models` and a build: card path incl. ONNX Runtime Web with a test-only model
    npm run e2e:collect # needs a build: collection mode and Wizard of Oz with synthetic hands
    npm run ml:test    # Python: dataset, trainers, $P vs dollarpy, card dataset/validation tools (needs ml/requirements.txt)
    python ml/analysis/anova_report.py --dir exports/ --out docs/RESULTS.md --team P01 P02 P03 --notes docs/STUDY_SESSIONS.md   # repeated-measures ANOVA on the five study sessions (docs/STUDY.md)
    npm run e2e:study  # needs a build: a whole study session in the browser, then the CSV is checked
    npm run compare    # needs a build: each screen next to its Figma export (tools/compare/out/)
    npm run demo         # everything for the Phase II demo in FAKE mode (--real for hardware, --check to test it): tools/demo-all.md
    npm run e2e:gaze     # needs a build; /?gaze=1 panel, the five eye-helper tiles, ask-when-unsure big choices, heatmap layer, highlight spot, adaptive layout (growth limit, shortcut live and on a second visit), a body action opens help, run_gaze.py --simulate reaching the app (synthetic, no face model)
    python tools/gaze/run_gaze.py --simulate --send            # Python gaze estimate (also --video / --camera with a calibration model): docs/GAZE.md
    python tools/gaze/accuracy_table.py gaze-trials-P1.csv ... # accuracy table, one row per participant code
    python tools/dollarpy/segment_video.py --video J.mp4 --plot cut.png   # which frames of a video are the moving sign
    npm run e2e:context  # needs a build; fake Bluetooth scanner -> server -> app in a browser (PYTHON=… if python3 is not the one to use)
    npm run e2e:content  # needs a build; "My words" driven by synthetic hands + the ?content=1 editor (docs/CONTENT.md)

## Layout of the code

    src/state/     XState v5 machine: the only thing that decides which screen is shown
    src/vision/    camera, MediaPipe, landmark features, gestures, pointer, dwell, zones, controller
    src/screens/   the 14 screens (S01 ... S13 from Figma, S14 comfort settings), driven by the machine
    src/ui/        shared components (HandGlyph, HoldRing, HintBar, CommandZone, CameraView ...)
    src/recognition/ letters: k-NN, $P, model loader, hold logic    src/collect/  data collection mode
    ml/            Python training tools (k-NN, $P), tests
    src/cards/     picture cards: YOLO decode, SORT tracker, hold-to-add, ONNX loader
    src/data/      contexts.json (card packs + detector classes)
    server/        sentence server (Node, WebSocket + TCP), see server/README.md
    src/nlp/       word lists, safety rule, protocol, sentence client, edit distance, offline sentence builder
    src/perf/      performance recording (?perf=1)
    src/dev/       developer panels, mounted only with ?dev=1
    tests/         unit tests (machine, gestures, controller, dwell, pointer, contrast, dictionary ...)
    tools/         models download, screenshot compare, e2e and layout checks; tools/bluetooth (BLE presence scanner), tools/dollarpy (moving letters, body actions, the hold-move-hold cutter), tools/gaze (gaze estimate, heatmap, accuracy table, Phase IV), tools/common (socket client)
    docs/          DONE.md (evidence), KNOWN_ISSUES.md, PHASE3.md, STUDY.md, PHASE4.md, DATASET.md, MODEL_FORMAT.md, MODEL_HANDOFF.md, MODEL_RESULTS.md (only numbers written by ml/evaluate.py), CARDS.md, PERF.md, WHATS_LEFT.md, A11Y.md, PHASE2.md (how the gesture layer works), PHASE2_CHECKLIST.md (what to measure on your camera)

## Shared camera for Python tools

Choose **Camera tools** in comfort settings to opt into [local frame sharing](docs/FRAME_BRIDGE.md). The browser keeps the webcam. Local Python tools can use `from tools.common.frame_source import frames` without opening it again. Sharing starts off and is disabled during studies and collection.

## Phase IV face results

The [local server](server/README.md#private-face-results-phase-iv-person-d) accepts session-scoped face ID suggestions and expression estimates over TCP. The Bluetooth scanner continues to supply place and device context independently.

### Local face tools

See [Face identification and expression guesses](docs/FACE.md) for the separate Python 3.11 environment, model preparation, consent and deletion. Keep the gallery and all calibration photos off GitHub.

In **Camera tools**, point and hold to choose **Share locally**. Lower your hand between choices. Face ID, expression estimates and calm offers each start off. The app asks again before saving or deleting profiles. See the [screen 14 instructions](docs/FACE.md#using-the-camera-controls) and the [screen 10–12 inspection](docs/heuristic/S10-S12.md).

The face worker creates the private gallery directory automatically on the first successful enrollment. There is no need to make a folder or put any photos in the project.
