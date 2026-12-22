# Card detector: validation photos, not live

Weights `/content/runs/cards/weights/best.pt`, data `/content/cards-dataset/cards.yaml`, run 2026-12-20. Validation = whole photo sessions that were not used for training (`split.json`). These are **photos**, not the live camera: the live check is C-6 (10 tries per card).

All classes: precision 0.997, recall 1.000, mAP50 1.000, mAP50-95 0.998.

| Class | Val boxes | Precision | Recall | mAP50 | mAP50-95 | Check |
| --- | --- | --- | --- | --- | --- | --- |
| Doctor | 32 | 0.997 | 1.000 | 1.000 | 1.000 | ok |
| Pain | 30 | 0.999 | 1.000 | 1.000 | 0.995 | ok |
| Medicine | 29 | 0.996 | 1.000 | 1.000 | 1.000 | ok |
| Help | 28 | 0.997 | 1.000 | 1.000 | 0.996 | ok |
| Thank you | 28 | 0.996 | 1.000 | 1.000 | 1.000 | ok |
| Price | 30 | 0.996 | 1.000 | 1.000 | 1.000 | ok |
| Size | 30 | 0.997 | 1.000 | 1.000 | 1.000 | ok |
| Pay | 29 | 0.997 | 1.000 | 1.000 | 1.000 | ok |
| Meeting | 29 | 0.996 | 1.000 | 1.000 | 1.000 | ok |
| Break | 32 | 0.997 | 1.000 | 1.000 | 0.995 | ok |
| Question | 29 | 0.997 | 1.000 | 1.000 | 0.988 | ok |
| Family | 28 | 0.996 | 1.000 | 1.000 | 1.000 | ok |

Weak classes (recall or mAP50 under 0.8, or under 20 validation boxes): none.
