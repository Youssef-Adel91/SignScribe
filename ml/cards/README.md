# Picture card detector (Python side)

The browser runs a **YOLOv8-style ONNX detector** (`public/models/cards.onnx` + `cards.json`). The model is trained here, by the team, on photographs of the printed cards. Nothing in this folder trains a model by itself and no result exists yet. Full procedure and contract: `docs/CARDS.md`.

| Script | Does |
| ------ | ---- |
| `prepare_dataset.py` | **Phase IV:** builds the training folder from photo sessions: maps the labelling tool's class ids onto contexts.json by name, checks labels, splits train/val by whole session, writes `cards.yaml`, `split.json`, `DATASET.md` |
| `synth_cards.py` | **Phase IV stopgap:** one photo per card -> thousands of generated, labelled pictures (card cut out and pasted on backgrounds with random size, angle, tilt, fingers, light, noise, blur, flips). Validation comes from the same photos, so a model trained on it is exported with `--synthetic` |
| `val_report.py` | **Phase IV:** per-class precision, recall, mAP50 on the held-out sessions ("validation photos, not live"), `VALIDATION.md` + `metrics.json` for `export_onnx.py --metrics` |
| `make_data_yaml.py` | checks a YOLO-format photo folder against the class list in `src/data/contexts.json`, counts images and boxes per class, writes `cards.yaml` for training |
| `export_onnx.py` | turns trained weights (`best.pt`) into `cards.onnx` + `cards.json` in the layout the app reads |
| `check_onnx.py` | opens an ONNX file and checks input size, output layout and class count against `cards.json`; with `--weights best.pt --images <val pictures>` also checks that ONNX gives the same output as PyTorch (PASS/FAIL with the tolerance) |
| `make_fixture.py` | writes the tiny **test-only** ONNX used by the browser tests (always answers "Doctor card"). Not a detector |

    pip install -r ml/requirements.txt          # plus, for training only:  pip install ultralytics
    python ml/cards/prepare_dataset.py --sessions cards-photos --out cards-dataset
    yolo detect train data=cards-dataset/cards.yaml model=yolo11n.pt imgsz=640 epochs=100 patience=20 seed=0   # or notebooks/cards/train_cards_colab.ipynb
    python ml/cards/val_report.py --weights runs/detect/train/weights/best.pt --data cards-dataset/cards.yaml --out cards-run
    python ml/cards/export_onnx.py --weights runs/detect/train/weights/best.pt --dataset cards-dataset --out public/models/cards.onnx --metrics cards-run/metrics.json
    python ml/cards/check_onnx.py public/models/cards.onnx --weights runs/detect/train/weights/best.pt --images cards-dataset/images/val

The class list and its ORDER come from `src/data/contexts.json`. If you add or rename a card, retrain: the app refuses a model whose classes differ.
