# Picture cards: detection and tracking

A person holds a printed card in front of the camera; holding it still for 1 s adds its word to the message. Cards are found by a **YOLOv8-style detector** run in the browser with ONNX Runtime Web, followed by a **SORT** tracker and a **hold-to-add** rule. **No detector has been trained yet**, so on a real camera the screen says so and the cards in the list on screen 10 can still be pointed at. The detector is for the team to train (procedure below).

## Pipeline (screen 10)
    camera video --(every 100 ms, own timer)--> letterbox 640x640 --> ONNX model --> decodeYolo + NMS --> boxes
    boxes --> SortTracker (Kalman + Hungarian) --> tracks with a class vote --> CardController --> CARD_CANDIDATE / CARD_ADDED / CARD_LOST --> state machine

| Piece | File | Notes |
| ----- | ---- | ----- |
| Card list and detector classes | `src/data/contexts.json` | one file for the app and Python; **the order of `classes` is the class id** |
| Decode, letterbox, NMS | `src/cards/yolo.ts` | YOLOv8 output `[1, 4 + classes, N]` (or transposed). Tested with made-up tensors |
| Tracker | `src/cards/sort.ts` | SORT: constant-velocity Kalman filter + Hungarian matching on overlap, class vote over the last 8 updates, speed of the box |
| Hold-to-add | `src/cards/controller.ts` | constants `CARD` (below) |
| Model loading | `src/cards/onnx.ts` | `models/cards.onnx` + `models/cards.json`; wasm-only ONNX Runtime, 1 thread (no special server headers) |
| Live box / ring / notice | `LiveCardOverlay`, `CardNotice` | the design's drawn card is shown only without a camera |

`CARD` constants (heuristics until real data exists): a track needs mean score ≥ 0.5 and ≥ 60% of the class votes; a candidate shows after 300 ms; the card is added after being held 1000 ms moving slower than 0.35 picture heights per second (moving it restarts the hold); it is dropped 500 ms after it disappears; the same card can be added again only after it has been out of view 600 ms. One card at a time (the largest of this place's pack); a card from another place is explained on screen, not added.

**Hand lost vs. cards:** a hand holding a card may not be detected by the hand model. On screen 10 a card in view counts as presence: the "hand lost" notice does not appear while a card is seen, and closes by itself when one appears. Since 2026-12-20 (`src/cards/presence.ts`) "seen" means the hold-to-add box, any tracked card (of any place), or any detection in the last 1.5 s, so a flickering first detector does not open the notice. With neither a hand nor a card in view for 1 s it still opens, as on the other screens that need a hand.

## Printing the cards
Open `/?cards=print`, print landscape (one place per page), cut along the dashed lines. Photograph **these** cards: a detector only knows what it was shown.

## Classes (Phase IV decision, 2026-12-17)
**12 classes**, in this order (the order is the class id): Doctor, Pain, Medicine, Help, Thank you, Price, Size, Pay,
Meeting, Break, Question, Family. Water, Bag, Email and Food were removed from the detector and from the place packs
(Clinic 5 cards, Shop 5, Work 5, Home 4). In the study they stay task words but are spelled only (`docs/STUDY.md`).

## How to train and install (Person C, Phase IV)
The photos, labels, runs and weights never go into git (`.gitignore` and the pre-commit hook refuse `cards-photos/`,
`cards-dataset/`, `card-tracks/`, `runs/detect/` and `*.pt`).

1. **Print** the cards: `/?cards=print`, landscape, cut along the dashed lines. Photograph **these** printed cards.
2. **Photograph in sessions.** One session = one sitting (one room, one light, one person, one day). Put each in its own
   folder: `cards-photos/s01-<room>-<light>/`. In every session: each card held in one hand and in two hands, near and far,
   tilted, partly covered by fingers, with other cards in view, plus some pictures with **no card**. At least 100 boxes per
   class in total over at least 5 sessions (more people and rooms is better). Write one line in `notes.txt` per session
   (room, light, distance, who held the cards: a code, not a name). Photos with faces stay on the team drive only.
3. **Label** with YOLO boxes (Roboflow: one project, classes named exactly like the list above; export each session as
   "YOLOv8"/"YOLO11" format, which includes `data.yaml`; or Lab 8's flow). A picture with no card gets an empty `.txt`.
   With **one** Roboflow project for all sessions, start every photo's file name with its session (`s01_IMG_0001.jpg`)
   before uploading, and use `--export <the unzipped export> --notes session-notes.txt` in step 4 instead of `--sessions`
   (Roboflow's own train/valid/test split is ignored; turn off its augmentations and resizing when you generate the version).
4. **Build the training folder:** `python ml/cards/prepare_dataset.py --sessions cards-photos --out cards-dataset`
   (`--val s03-...,s07-...` to choose the validation sessions yourself). It maps the labelling tool's class ids onto the
   contexts.json order **by name** (the classic silent bug), checks every label, splits **by session** and writes
   `cards.yaml`, `split.json` and `DATASET.md` (the dataset description for the report).
5. **Train** on a free GPU: `notebooks/cards/train_cards_colab.ipynb` (Colab; upload `cards-dataset.zip` to Drive). Same
   command on any machine: `yolo detect train data=cards-dataset/cards.yaml model=yolo11n.pt imgsz=640 epochs=100 patience=20 seed=0`
   (YOLO11 as in Lab 8; `yolov8n.pt` works too: the output layout is the same). Keep the command, `results.csv` and the split.
6. **Per-class validation (C-5):** `python ml/cards/val_report.py --weights .../best.pt --data cards-dataset/cards.yaml --out <run folder>`
   writes `VALIDATION.md` ("validation photos, not live", precision, recall, mAP50, weak classes named) and `metrics.json`.
7. **Export:** `python ml/cards/export_onnx.py --weights .../best.pt --dataset cards-dataset --out public/models/cards.onnx --metrics <run>/metrics.json`.
8. **ONNX equals PyTorch (C-4):** `python ml/cards/check_onnx.py public/models/cards.onnx --weights .../best.pt --images cards-dataset/images/val --n 20`
   prints PASS/FAIL with the tolerance (default: class scores within 0.01, boxes within 1 px of the 640 input, same top class).
9. **Commit or host the model:** a nano model is about 10 MB as ONNX. `public/models/cards.onnx` and `cards.json` are
   allowed in git by `.gitignore`, but the model was trained on photos of people's hands (and maybe faces): the team
   decides (overview, "Data that must never be committed": a model built on people's data). If not committed, host it on
   the team drive and add a download step to `npm run models`.
10. **Hand the run to Person C's assistant:** put the run folder (everything the notebook saved except `best.pt`) in
    `cards-run/run-<date>/` inside the repository folder: it is git-ignored and refused by the pre-commit hook.
11. **Live check (C-6) and tracking check (C-7)** with the tables below; tune `CARD` / `SORT_DEFAULTS` only with a failing
    test first and note every change here.

### Stopgap: a first model from one photo per card (2026-12-20)
To show the YOLO path working before the real photo sessions exist: one phone photo of each card (19 photos, the cards
shown on a screen) in `HCI project phone photos/<place>/`, with a `labels.csv` (`file,class`).
`python ml/cards/synth_cards.py --photos "<folder>" --out cards-synth --check` finds every card's outline and draws it in
`cards-synth/check_detection.jpg` (check it); without `--check` it writes the YOLO folder: each card cut out, flattened and
pasted on generated backgrounds (gradients, clutter, blurred pieces of the photos with the card painted out, and your own
card-free pictures with `--backgrounds`), with random size, rotation, tilt, finger-like covers, light, colour, blur, noise,
JPEG quality and a few flips, plus the original photos and some pictures with no card. Train it with the Colab notebook
(`SYNTHETIC = True`), so `cards.json` says `"synthetic": true` and screen 10 shows "trained on generated test data".
The first such model (2026-12-20) is on branch `phase4/c-cards-experimental` in
`models-experimental/cards-synthetic-20261220/` (outside `public/models`, so nothing ships it by accident), with a README
for teammates who want to try it. **Its validation pictures come from the same 19 photos: the numbers are optimistic and are not a result for the report.**
Only the live 10-try test (C-6) says something about the real camera, and the real dataset is still the session photos
above.

### C-6: live detection sheet (real camera, real room)
Open `/?dev=1#10` with the model installed. Each card held in front of the camera 10 times (take it out of view between
tries). A hit = the right word is shown within about 2 s.

| Card | Hits / 10 | Light (lamp, window, evening...) | Distance | Notes (wrong word shown, never found...) |
| --- | --- | --- | --- | --- |
| Doctor | | | | |
| Pain | | | | |
| Medicine | | | | |
| Help | | | | |
| Thank you | | | | |
| Price | | | | |
| Size | | | | |
| Pay | | | | |
| Meeting | | | | |
| Break | | | | |
| Question | | | | |
| Family | | | | |

Report it as "hits out of 10 in this room and light"; no percentage beyond that.

### C-7: tracking sheet
`/?dev=1&tracks=1#10`, the **Card tracks** panel (top right) shows every box with `#id`, word and score, and counts the different
ids since "Reset count". Record the screen. Move one card around for 20 s, pass the other hand over it twice.

| Run | Card | Ids counted (should be 1) | Id switches seen on the recording | Hand passes | Notes |
| --- | --- | --- | --- | --- | --- |
| 1 | | | | | |
| 2 | | | | | |
| 3 | | | | | |

The tracker's timing limits on generated boxes (`tests/card-tracks.test.ts`): a gap of up to `maxMissed` = 5 detector
runs (about 0.5 s at one run every 100 ms) keeps the id; a longer one starts a new id; a box moving 0.05 of the picture per
run (half the picture a second) keeps its id. Whether real detections behave like that is what C-7 measures.

## Card tracks (for Person E's object actions, C-8)
- **Live:** `subscribeCardTracks((tracks, t) => ...)` in `src/cards/trackFeed.ts` gets every tracker update (about 10 a
  second while screen 10 runs the detector): `{id, classId, word, box, score, share, speed}` per confirmed track.
  `latestCardTracks()` gives the last one. Numbers only, no picture.
- **Recorded:** the Card tracks dev panel's **Record track (5 s)** follows the largest card and **Save JSON** downloads
  `signscribe-card-track-<label>-<time>.json`:
  `{format:"signscribe-card-track", version:1, trackId, classId, word, recordedAt, label, gaps, points:[{t, x, y, w, h}]}`;
  `t` = ms since the start, `x, y` = box centre, `w, h` = box size, all 0..1 of the un-mirrored camera picture (y down).
  Checked by `parseCardTrack` (TypeScript) and `tools/common/card_track.py` (`load_card_track`, `to_dollar_points` for
  dollarpy `Point(x, y, 1)`). Track files are a person's movement: keep them on the team drive (`card-tracks/` is ignored).

## Verified and not verified
Verified here: decode / letterbox / NMS maths, SORT (identity kept, gaps, class vote, speed; Phase IV: 20 s of movement, a hand passing over, the removal after maxMissed, two crossing cards, at the app's timing), Hungarian, hold-to-add rules (hold, no repeat while in view, passing card ignored, another place's card, largest card), the label tooling (`npm run ml:test`; Phase IV: `prepare_dataset.py` remaps ids by name and splits by session, `check_onnx.py` parity logic, `val_report.py` table), the track feed, recorder and file checks (`tests/card-tracks.test.ts`, `tools/common`), and the whole path in Chromium: onnxruntime-web loading and running a **test-only ONNX file** that always answers "Doctor", through decoding, tracking and the state machine (`npm run e2e:cards`).
Not verified: **everything about real cards and a real detector** (no photos taken, no model trained on 2026-12-17): whether a trained model finds the printed cards, its accuracy, its speed in the browser, whether the hold feels right. No such number exists.
