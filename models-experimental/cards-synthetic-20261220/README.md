# EXPERIMENTAL card detector (synthetic stopgap, 2026-12-20)

**Not for the study and not a result for the report.** A first YOLO11n card detector so the team can try the picture
card path (screen 10) on a real camera and say what works. Person C (Phase IV). Feedback and better data welcome.

## What it is
- 12 classes, in the order of `src/data/contexts.json`: Doctor, Pain, Medicine, Help, Thank you, Price, Size, Pay,
  Meeting, Break, Question, Family.
- Trained on **generated** pictures: 19 phone photos (one card each, the cards shown on a screen, not printed) were cut
  out and pasted on generated backgrounds with random size, angle, tilt, finger-like covers, light, colour, blur, noise,
  JPEG quality and some flips (`ml/cards/synth_cards.py`, settings in `run/split.json`). 1,963 training and 324 validation
  pictures. Command in `run/train_command.txt` (Colab T4, `notebooks/cards/train_cards_colab.ipynb`).
- `cards.json` says `"synthetic": true`, so screen 10 shows "trained on generated test data".
- ONNX equals PyTorch: `run/check_onnx.txt` (PASS, 20 pictures).

## Read the validation numbers with care
`run/VALIDATION.md` shows about 1.00 for every class. **That number means nothing about the real camera**: the
validation pictures were generated from the same 19 photos as the training pictures (the sentence in that file about
"photo sessions not used for training" does not apply to this dataset; it is the template of the real procedure).
The only meaningful test is the live one below.

## Try it (Windows PowerShell, in the repository folder)
```powershell
git fetch origin
git checkout phase4/c-cards-experimental
copy models-experimental\cards-synthetic-20261220\cards.onnx public\models\
copy models-experimental\cards-synthetic-20261220\cards.json public\models\
npm run dev
```
Open `http://localhost:5173/?dev=1&tracks=1#10`, allow the camera, print the cards (`/?cards=print`, landscape) or show
them on a phone. The **Card tracks** panel (top right) draws each detected card with `#id`, word and score; holding a
card still adds its word to the message (Clinic is the default place: a card of another place is explained, not added).

While the model is in `public/models`:
- `npm run check` fails on purpose (a synthetic model must not ship). Set `$env:ALLOW_SYNTHETIC_MODEL = "1"` first.
- **Do not commit `public/models/cards.onnx` or `cards.json`** (check `git status` before every commit).
- To remove it: delete those two files from `public/models`.

## Feedback we need (send it to Person C)
For each card: hits out of 10 when held in front of the camera (take it out of view between tries), the room light
(the "light" value in the Vision debug panel), distance, and printed or phone screen. Also: wrong words, cards never
found, the overlay "hand lost" appearing while a card is in view, and how it feels.

| Card | Hits / 10 | Light | Distance | Printed / phone | Notes |
| --- | --- | --- | --- | --- | --- |
| Doctor | | | | | |
| ... | | | | | |

## Help improve it
- More photos make the biggest difference: **printed** cards, several rooms, lights and people holding them. One photo
  per card per sitting is enough for the stopgap script: add them to the photos folder with a line in its `labels.csv`
  and run `python ml/cards/synth_cards.py --photos <folder> --out <new folder>` (see `docs/CARDS.md`, "Stopgap").
- Photos of your room **without** cards help it ignore backgrounds: pass them with `--backgrounds <folder>`.
- The proper dataset (whole photo sessions, labelled boxes, split by session) is described in `docs/CARDS.md` and uses
  `ml/cards/prepare_dataset.py`; the same notebook trains it.
- Photos of people stay on the team drive, never in git.
