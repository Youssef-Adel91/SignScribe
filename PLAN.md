# PLAN – from click-through prototype to camera-driven app

Status: Phase 0 done. Each phase ends with a report and a commit (see section 6).

## 1. What I found

- The current app is the Figma export: 13 screens on a fixed 1440x900 stage scaled with CSS `transform`,
  absolute pixel positions, ~160 generated SVGs keyed by Figma node ids, and generated atomic CSS.
- Input is mouse/keyboard only (`onClick`, arrow keys). All letters, words and sentences are hard-coded.
- Navigation is an if/else chain in `App.tsx` plus a module-level mutable `sessionMethod`.
- `node_modules` was tracked (2,865 files) and `.gitignore` was UTF-16. Fixed in the first commit of this branch.

## 2. Keep / rewrite / delete

| Keep | Rewrite | Delete (after replacement) |
|---|---|---|
| Visual design (colors, spacing, Inter, copy, hierarchy) | Every screen as responsive components (CSS variables + CSS modules) | `tools/gen_css.py`, `src/styles/atomic.css` |
| Screen order, gesture vocabulary, usability rules | `App.tsx` -> state-machine screen host | `tools/build_assets.py`, `tools/hands_data.json`, `tools/svgs_part*.json` |
| `session.tsx` fields (hand, alphabet, place, method) as the start of the settings store | `ui/parts.tsx` -> `ui/*` (HoldRing, HintBar, TopBar/Stepper, Card, Chip, CameraView, CommandZone) | `src/assets/n*-*.svg` (~160 files), `src/ui/assets.ts` |
| Vite + React + TS setup | `nav.tsx` (replaced by machine events) | `src/styles/base.css` fixed-stage rules |
| Hand pose data (21-point layouts) -> reused to draw `<HandGlyph>` | | |

## 3. Target architecture

Exactly the layout in the task (`app/ state/ input/ recognition/ nlp/ output/ study/ screens/ ui/ server/ tests/`).
Single typed FSM in `state/machine.ts` (XState v5): the only owner of "which screen am I on".
Pipeline: camera -> HandLandmarker (2 hands) -> normalise -> gestures / pointer / letters -> events -> FSM -> UI + TTS + aria-live.

## 4. Environment constraints (honest)

I build and test in a cloud sandbox that has **no webcam, no GPU, and blocks downloads from
storage.googleapis.com / huggingface.co**. Consequences:

1. The MediaPipe `hand_landmarker.task` (and a YOLO model) cannot be fetched here. The repo gets
   `npm run models` (downloads the `.task` file on your machine and copies the wasm out of
   `node_modules/@mediapipe/tasks-vision`). `public/models/` is git-ignored except for a README.
2. I cannot run real hand tracking here. Gesture / dwell / FSM / dictionary / context logic is built as
   pure functions and tested on **synthetic landmark fixtures** that are labelled as synthetic.
   The real-camera behaviour must be verified by you on a laptop; I will list exactly what to check.
3. A letter model and a card detector need real data and training (Python, GPU for YOLO). I will ship the
   interfaces, the in-app data-collection mode, the training/export scripts and the evaluation docs,
   plus a k-NN baseline that trains from your exported JSON. **No accuracy number will be written
   into docs until it is measured from real recordings.** Until a model exists the letter/card paths
   show "No model yet" and the facilitator (Wizard-of-Oz, `?woz=1`) panel can drive them.
4. Arabic can be chosen since the ArSL work (no model yet); "More" alphabets are shown as "Coming soon" (disabled) until a label set + model exist.
5. E2E runs in Playwright with a mocked landmark stream (fake video cannot produce landmarks without the
   model). Visual comparison uses the 13 PNG exports in `public/design/` (I will regenerate them from Figma).

## 5. Accessibility fixes (all applied in Phase 1, verified by test in Phase 7)

Contrast tokens (computed, not guessed): command-zone text #CBD5E1/white on #1E293B; inactive #94A3B8;
recognised letter + underline #B45309; detection badge bg #15803D; placeholder #64748B.
Min text 14px (labels 16px); stepper current = bold + underline + `aria-current="step"`; suggested hint =
heavier weight + "Suggested" marker; targets >= 44px (dwell >= 96px); landmarks, headings, `aria-live`,
alt text, `prefers-reduced-motion`, focus styles; high-contrast/large-text as a 3rd question on screen 03.

## 6. Phases (stop + report after each; one commit per phase)

0. Hygiene + plan (this commit set).
1. UI rebuild + FSM + dev-only simulator (`?dev=1`) + a11y fixes + screenshot compare.
2. Camera, tracker, gestures, pointer (One-Euro), dwell, command zone, wake / help / thumbs / hand-lost.
3. Context sensing, settings, adaptive dwell, TTS + aria-live announcer.
4. Letter recognition: collection mode, training scripts, k-NN baseline, 06/07/09 end-to-end.
5. Card detection + tracking (ONNX runtime, SORT tracker, hold-to-add), card packs.
6. Sentence server (Express proxy, `.env.example`), validation, offline fallback, safety rule.
7. Docs, e2e + axe + perf, final README. (Study logger/panel was moved earlier: it comes right after Phase 3, see the comparison-study section.)

## 7. Definition-of-done tracking

I will keep a table in `docs/DONE.md` with each checklist item, the evidence (test name / manual
procedure) and a status of `verified here`, `needs your camera`, or `not met`.

## Phase 1 status
Done: state machine, 13 responsive screens, a11y tokens + tests, `?dev=1` simulator, screenshot comparison (`npm run compare`), old generated assets/tools deleted. See docs/DONE.md.

## Phase 2 status
Done (see docs/PHASE2.md and docs/DONE.md): camera, MediaPipe tracker (needs `npm run models`), rule-based gestures with hysteresis, One-Euro pointer, command zones, dwell engine with adaptive time, controller wired to the machine, live HoldRing / command-zone highlight / hand chip / setup checks, dev-only Vision debug panel, `npm run e2e` and `npm run layout`.
Not verified: real-hand accuracy and real-time speed. They need a webcam (see `docs/PHASE2_CHECKLIST.md`).
Not started: Phase 3 (speech, context sensing), Phase 4 (letters), Phase 5 (cards), Phase 6 (sentence server), Phase 7 (study logger, axe, perf).

## Course requirement: comparison study (added, changes the order of phases)
The course asks us to COMPARE TWO different interaction techniques and evaluate them on User Satisfaction, Engagement, Usability and Surveys.
- Technique 1: camera hand signs (this app).
- Technique 2: **DECIDED (Youssef): keyboard + mouse baseline.** Design: within-subject (every participant does the task in both modes) with the order counterbalanced (half start with camera signs, half with keyboard + mouse). Rejected: touch, pointer-only on-screen keyboard.
- **Study logger moves earlier**: it is built right after Phase 3 (before letter recognition), not in Phase 7. Same task in both modes (write a sentence), log time, errors and the post-task survey answers; export JSON/CSV.
- Surveys follow Lab 3: closed, specific, unbiased questions, balanced equal-range choices, always a neutral middle option; define the problem and target users first.
- Usability grading rules (Lab 2): Navigation, Familiarity, Consistency, Error Prevention, Feedback, Visual Clarity, Flexibility & Efficiency. Every primary action needs a gesture equivalent, immediate feedback and error recovery.
- Course deadlines: Phase 1 week 4, Phase 2 week 6, Phase 3 week 13, Phase 4 week 14. What the course "Phase 2" requires is unconfirmed (Youssef asks the TA); it is not assumed to equal the phases above.
- **DECIDED (Youssef): training in Python.** k-NN for static letters, $1 (dollarpy) for moving signs only. The browser app only consumes an exported model JSON. Tooling stops at the end of Phase 4; then it is handed over to Youssef and the team.
- Still open: what the course's own Phase 2 (week 6) requires. Youssef is asking the TA; nothing is assumed.

## Phase 3 status (branch feat/phase3-context-settings)
Done: context sensing with tips, screen 14 comfort settings (text size, contrast, hold time, voice), adaptive-dwell display, speech synthesis, aria-live for tips. See docs/PHASE3.md and docs/DONE.md. Known gap: Extra large text overflows (KNOWN_ISSUES #3).
Next: study mode (comparison with keyboard + mouse), then Phase 4.

## Study mode status (branch feat/study-mode, stacked on Phase 3)
Done: `?study=1` facilitator console, Latin-square plan, camera trials logged from machine events, keyboard + mouse task, surveys after each method and a comparison, CSV/JSON export. See docs/STUDY.md.
Open: Phase 7 keeps adding polish (axe, performance); the final study report needs real participants.

## Phase 4 status (branch feat/phase4-recognition, stacked on the study mode)
Done: collection mode, dataset format, Python trainers (k-NN, $P), model JSON loader, replaceable recogniser interface, letter hold logic, Wizard-of-Oz panel, honest "no model" notice. See docs/PHASE4.md.
STOP POINT reached as agreed: the model itself is for Youssef and the team. Handoff: docs/MODEL_HANDOFF.md. Phases 5-7 continue without waiting for the model.

## Phase 5 status (branch feat/phase5-cards, stacked on Phase 4)
Done: card list as data (`src/data/contexts.json`), YOLOv8 decoding, SORT tracker, hold-to-add controller, ONNX Runtime Web loader, live overlay, honest notices, printable cards, Python label/export/check tools. See docs/CARDS.md. The detector itself needs photos and training by the team (not started, as agreed for models).

## Phase 6 status (branch feat/phase6-sentence-server, stacked on Phase 5)
Done: sentence server (WebSocket for the app + plain TCP lab-style socket, JSON protocol, rate limit, origin list), Anthropic client behind a provider interface, shared safety rule, offline fallback, app bridge (offline first, server sentence swapped in only when valid), `.env.example`, docs in server/README.md. Fixed on the way: the offline builder dropped a chosen "Hello" in two of three wordings. Not tried against the live API (no key here).

## Phase 7 status (branch feat/phase7-polish, stacked on Phase 6)
Done: study logger final (profile + consent, session record, camera speed per trial, more exports, Python analysis script), axe audit with fixes, performance recording tool and benchmark, `npm run verify`, `docs/WHATS_LEFT.md`. All seven phases are built; what remains needs a real camera, real people and trained models (docs/WHATS_LEFT.md).

## Alphabet pipeline (branch feat/alphabet-tooling, after the merge)
Youssef asked (2026-10-22) for the tooling to recognise a whole static alphabet and to measure it honestly. Done: alphabet as config (ASL ready, ArSL template), `ml/import_images.py`, `ml/evaluate.py` (leave-one-person-out, k-NN vs MLP, augmentation ablation), `train_knn.py --augment`, guided recording and gap view in the collection mode, weak letter guesses hidden, top-2 in the dev panel. Not done, on purpose: choosing the alphabet and dataset, running on real data, any accuracy number (`docs/MODEL_RESULTS.md` is empty until the script writes into it).

## ArSL controls (branch feat/arsl-controls, on top of feat/letter-gating)
The ArSL signing area recognised cancel / delete badly and space / done poorly with the old rule gestures only. Added: controls in `arsl.json` (space, done static; delete, cancel dynamic), the model side (static controls in the letter model, dynamic ones with $1 on the index-fingertip path), a Controls section in the collection page with the person id, a Controls section in the `evaluate.py` report (confusion with letters, false triggers from `none`), and a per-frame "decided by" with its score in the overlay and log. Not done: the recordings, any claim that they work better, any change to the old gesture thresholds (`docs/CONTROLS.md`).

## Letter gating (branch feat/letter-gating, on top of feat/arsl-models-calibration)
The first real-camera test showed that any hand movement produced letters (a closed set of 32 classes calls every pose a letter) and that the feedback repeated. Done: the letter logic is gated by hand stillness, stable hold, release and cooldown, command gestures and the command zone have priority, the thresholds became settings per model type and alphabet, a `none` class (collection mode, tools, loader), a debug overlay with a CSV log (`?letterdebug=1`), and rate-limited sound / vibration / speech with a switch. Not done: choosing the values (needs recordings and the camera), retraining with `none` takes, the unreliable delete gesture itself (`docs/KNOWN_ISSUES.md` #22).

## ArSL stage 2 (branch feat/arsl-models-calibration, on top of feat/arsl-app)
Youssef asked for: documented commands for both ArSL model files and a loader test, the CC BY 4.0 credit, a calibration script, an Arabic helper-word list for the validator, and a note that read-aloud is English only. Done: `ml/export_arsl.py` (+ the two single commands), `ml/calibrate.py`, `docs/CREDITS.md` and the About text on the help screen, `src/nlp/arabicWords.ts` + `docs/ARABIC_WORDS.md`, the notes on screens 12 and 14. Not done, on purpose: choosing thresholds (needs the real tables), Arabic speech, a dictionary.

## ArSL in the web app, stage 1 (branch feat/arsl-app, on top of feat/mlp-and-eval-guards)
Youssef asked for the app to work end to end with the ArSL alphabet, without an Arabic word list or validator. Done: glyphs from the alphabet file (unconfirmed ones shown as marked Latin ids), the alphabet setting on screen 03 and the per-alphabet model files, right-to-left sentence line, control classes only from the alphabet file (none in `arsl.json`), the sentence validator's Arabic mode, the `alphabet` column in the study CSV. Not done: an ArSL model and its thresholds, Arabic words and sentences, the Arabic voice (`docs/KNOWN_ISSUES.md` #15-#19).

## Evaluation guards and the neural-network browser model (branch feat/mlp-and-eval-guards, on top of feat/arsl-datasets)
Youssef ran ArSL21L leave-one-person-out on his machine and saw a 13% cross-source run that was only a class-coverage mismatch. Done: the guard (or `--shared-classes`), a section-aware `results_md.py`, train/test evaluation on his own webcam takes, an opt-in suffix import, `letters-mlp.json` (TS forward pass + parity test, k-NN fallback) and `ml/export_mlp.py`. Not done: tuning `LETTER` for softmax confidence, ArSL in the app.

## ArSL datasets (branch feat/arsl-datasets, on top of the alphabet pipeline)
Youssef checked three local datasets: ArSL21L pictures (flat folder, 50 persons, 32 classes), the ASLAD landmark CSV and ArSL_dataset.csv. Done: flat-folder import by file-name regex, a landmark CSV importer that measures the layout, `arsl.json` with the 32 class names (ambiguous Arabic mappings are TODO, not guessed), evaluation by person with persons under 18 only counted, exact commands in `ml/README.md`. Everything runs on his machine; nothing here ran on the real files.

## Phase II grading rows (branches feat/ble-presence, feat/context-push, feat/dollarpy-demo, feat/demo-all)
The course Phase II sheet scores Bluetooth (UserID + discovery), socket programming, DollarPy on MediaPipe, and "load different content based on context". Order: (1) `tools/bluetooth/scan.py` + a `presence` message on the sentence server; (2) the server pushes context to the web app, which loads the place and the person's saved settings with a visible override; (3) `tools/dollarpy/` record + live classify, letters sent over the socket; (4) `tools/demo-all.md` with a clearly labelled FAKE device; (5) the mapping table in `docs/DONE.md`. No Bluetooth hardware and no webcam were available in the build environment: those rows stay "needs real hardware".

## Profile colours (branch feat/profile-theme, Phase II criterion added by the team)
Screen 03 gets a third question, "Your profile": male = blue and green pages, female = pink pages, not set = the standard teal. It is a setting like the others (saved, and part of a Bluetooth person's profile), the device list can give it for a person seen for the first time (`"gender"` in `devices.json`), and high contrast always wins. Contrast of every theme is tested. Figma: drawn in a separate file because the team file is view-only for the account that made it (docs/DONE.md, last section).


## Course Phase IV, part C: frame bridge, YOLO picture cards and tracking (branch phase4/c-frame-bridge-and-cards)
Person C of the five-person Phase IV split. Done: the card detector has 12 classes (Water, Bag, Email, Food removed; in the study those three task words are spelled only, see docs/STUDY.md); the frame bridge itself is the one already on main (Person D's `/frames` WebSocket, `server/frames.ts`, `tools/common/frame_source.py`); Person C's own first version was dropped when the branches were merged, only the 2.16 frames/s reading from the demo laptop (Person C's report, not re-measured here) stays in the docs; the card tooling for the team's photos (`prepare_dataset.py` splits by session and remaps class ids by name, `val_report.py`, ONNX-vs-PyTorch parity in `check_onnx.py`, a Colab notebook); tracker tests at the app's timing; a Card tracks dev panel (boxes with id and class, id counter, track recorder) and the track feed and file for Person E. Not done (needs the team): card photos and labels, training, the live 10-try test, the tracking recording, the C-2 screen recording. See docs/FRAME_BRIDGE.md and docs/CARDS.md.
## Course Phase 4, Person B (branch phase4/b-ar-context)
AR object, context-aware service from the scenario, heuristic evaluation compile. Done in this branch: (1) `docs/heuristic/template.md` for the five evaluators; (2) AR route decided as a web overlay (three.js 0.187.0, pinned) in `docs/PHASE4.md`, the TA's answer still to be recorded; (3) a 3D word tag on the camera picture that follows the signing hand (or the held card) and scales with hand size, off by default, switched in screen 14 (`docs/AR.md`, `src/ar/`); (4) `docs/CONTEXT_SERVICE.md`: every scenario rule with its signal, code path, test and status, plus the missing case: a place found by Bluetooth during the message is asked about and never switched silently, with refuse and undo. Left for the team or real hardware: the AR recording on a real camera (B-2), the real Bluetooth chain with a phone advertising `SS-CLINIC` (B-4), the five heuristic files and the merged report (B-7).

## Course Phase 4, Person B: Unity AR (branch phase4/b-unity-ar, on top of phase4/b-ar-context)
Person B asked for the AR row to be rebuilt in Unity: when the person finishes a word, it appears in 3D with a picture and a short explanation. The app sends each finished word once (`word` message); the server looks it up on Wikipedia (dictionary as fallback, only while an AR app subscribes, `WORD_INFO=off` to never go online) and pushes it over TCP to subscribers of `word`; `unity/SignScribeAR` shows it on a Vuforia marker (lab route) or over a webcam picture. Checked here: the chain in a real browser (`npm run e2e:words`), the lookup with a fake Wikipedia, the C# helpers with Mono. Not checked here: the project opened in Unity (no editor in the build environment), Vuforia, real pictures.


## Course Phase IV, part A: gaze, heatmap, adaptive interface, moving signs and body actions (branch phase4/a-gaze)
Person A of the five-person Phase IV split. Done: heatmap tool that reproduces Lab 7; gaze estimate in the browser (MediaPipe FaceLandmarker iris + 9-dot ridge calibration, leave-one-dot-out) and the same in Python (`tools/gaze/run_gaze.py`, `gaze` message through the server); `/?gaze=1` panel with the live heatmap per screen, PNG/CSV export, a 9-dot 3 s accuracy test per participant code and `accuracy_table.py`; an eye dot and an opt-in eye pointer (choose by evidence over time, tint on the button, offset learned from the hand, the hand wins; first version kept behind a tick box; when it cannot tell close buttons apart it numbers them, shows them big and is picked by looking: "ask when unsure"), switchable from the gaze panel on every screen; six eye helpers on screen 14, all off by default: outline, still there (4/6/10 s), the live highlight "You look here most", and the adaptive layout (buttons looked at most grow live (limited so they never touch the next one) and are first next time; an empty place that took a lot of the looking gets a shortcut next time; a note that is the undo, off forgets); the "you moved" guard; the hold-move-hold cutter for moving signs and body actions in both languages with `segment_video.py`; body actions (`wave` opens help, also in the gesture guide); a heuristic evaluation draft of S01-S03. Measured on a real camera (one person, three sessions): about 140-340 px at the calibration seat, much worse after moving; the distance correction helped closer and hurt farther, so it is off by default. Not done: 2 more people for A-3, real heatmap and rule recordings, body-action and moving-letter recordings from 2+ people, the camera pass of the heuristic evaluation, one experiment participant. See docs/GAZE.md.
## Course Phase IV, part E: content by context, study, ANOVA, actions
Person E of the five-person Phase IV split. Done: "My words" (create, read, update, delete, hide, reorder, undo per place and user; server file store with an offline queue; docs/CONTENT.md); the study protocol for 5 participants with a facilitator script (docs/STUDY.md, docs/STUDY_SCRIPT.md); repeated-measures and mixed ANOVA checked against two textbook examples (`ml/analysis/anova_report.py`); object actions with $P on the path of a picture card (`src/cards/trackActions.ts`, recorder `/?objects=1`); a heuristic evaluation draft of S13 and S14. Not done (needs people and a camera): the five sessions and docs/RESULTS.md, body-action and card-movement recordings from 2+ people with their confusion tables and live tries, the camera pass of the heuristic evaluation.

## Phase IV shared camera

Use one opt-in browser stream for Python subscribers. The local socket and `tools/common/frame_source.py` are documented in [FRAME_BRIDGE.md](docs/FRAME_BRIDGE.md). Check throughput with the actual camera and all consumers before the demo.

## Phase IV face identification and adaptive spelling (D)

Keep face ID suggestions separate from Bluetooth context. Route short validated results only to the consenting tab, then connect local enrollment, opt-in monitoring and reversible spelling assistance. Keep face templates out of Git.

The face worker reads only opted-in frames. It compares normalized FaceNet vectors, smooths optional expression guesses and sends results through the stream-specific channel. Calibrate with separate known and unknown examples before a live evaluation.

Camera choices belong to the current session. Keep Bluetooth settings independent from a proposed face ID. Offer calm mode only when a sustained expression estimate coincides with a spelling difficulty. Test opt-in, correction, dismissal, undo and recovery before evaluating these choices with people.

Check first use with a clean home directory. Reading an empty gallery and cancelling enrollment must leave the filesystem untouched.

- Accounts (Supabase): Sign up / Log in cards on screen 01, optional, by face only (no e-mail or password), see docs/ACCOUNT.md.
