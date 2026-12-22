#!/usr/bin/env python3
"""A STOPGAP card dataset from a few photos: one photo per card -> thousands of labelled training pictures.

    python ml/cards/synth_cards.py --photos "C:/.../HCI project phone photos" --out cards-synth --check
    python ml/cards/synth_cards.py --photos "C:/.../HCI project phone photos" --out cards-synth

The photos folder has one sub-folder per place (clinic/, home/, ...) with photos that each show ONE card, plus a
labels.csv that says which card each photo shows:

    file,class
    clinic/photo_2026-12-20_00-48-29.jpg,Doctor
    ...

(If labels.csv is missing the script writes a template with every photo and an empty class, and stops.)

What it does:
1. Finds the card in every photo by itself: the card is the largest bright four-sided shape. `--check` only does this
   and writes OUT/check_detection.jpg with the outline drawn on every photo: LOOK AT IT before generating.
2. Cuts the card out and flattens it (perspective correction).
3. Makes new pictures (16:9 like a webcam): a background (generated textures, gradients, clutter, blurred bits of your
   photos, and your own pictures with --backgrounds), one card (sometimes two different ones) pasted at a random size,
   rotation and tilt, sometimes partly covered by a finger-like shape, then light, colour, noise, blur and JPEG changes
   and an occasional horizontal flip. The box of every pasted card is known exactly, so no labelling is needed.
   Some pictures have no card at all (they teach the detector what is NOT a card).
4. Adds the original photos themselves (with their detected boxes) to the training set.
5. Writes the YOLO folder the rest of the tools use: OUT/images/{train,val}, OUT/labels/{train,val}, cards.yaml (class
   order from src/data/contexts.json), split.json and DATASET.md.

HONESTY: the validation pictures are generated from the SAME photos as the training pictures, so validation numbers
on this dataset are optimistic and say little about the real camera. Export the model with `--synthetic`; the app then
says so on screen 10. The real dataset is the session photos of docs/CARDS.md (prepare_dataset.py). Needs: numpy,
opencv-python.
"""
from __future__ import annotations

import argparse
import csv
import json
import math
import sys
from collections import Counter
from pathlib import Path

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).parent))
from _common import classes  # noqa: E402

IMG = {".jpg", ".jpeg", ".png"}


# ---------------------------------------------------------------- 1. finding the card in a photo
def order_quad(pts: np.ndarray) -> np.ndarray:
    """4 points -> top-left, top-right, bottom-right, bottom-left."""
    pts = pts.reshape(4, 2).astype(np.float32)
    s, d = pts.sum(1), np.diff(pts, axis=1).ravel()
    return np.array([pts[np.argmin(s)], pts[np.argmin(d)], pts[np.argmax(s)], pts[np.argmax(d)]], dtype=np.float32)


def max_corner_error(q: np.ndarray) -> float:
    """How far (degrees) the worst corner of a quad is from a right angle."""
    worst = 0.0
    for i in range(4):
        a, b, c = q[i - 1], q[i], q[(i + 1) % 4]
        v1, v2 = a - b, c - b
        cos = float(np.dot(v1, v2) / (np.linalg.norm(v1) * np.linalg.norm(v2) + 1e-9))
        worst = max(worst, abs(math.degrees(math.acos(max(-1.0, min(1.0, cos)))) - 90))
    return worst


def find_card(img: np.ndarray):
    """The card's corners (4 x 2, ordered) or None. The card is the largest bright, roughly four-sided region."""
    h, w = img.shape[:2]
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    gray = cv2.GaussianBlur(gray, (5, 5), 0)
    _, mask = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    # fill the dark icon and word inside the card so the card is one solid region
    k = max(3, (min(h, w) // 40) | 1)
    mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_RECT, (k, k)), iterations=3)
    contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    best = None
    for c in sorted(contours, key=cv2.contourArea, reverse=True)[:5]:
        area = cv2.contourArea(c)
        if area < 0.02 * h * w or area > 0.95 * h * w:
            continue
        hull = cv2.convexHull(c)
        quad = None
        for eps in (0.02, 0.03, 0.05, 0.08):
            ap = cv2.approxPolyDP(hull, eps * cv2.arcLength(hull, True), True)
            if len(ap) == 4:
                quad = ap
                break
        if quad is None:
            quad = cv2.boxPoints(cv2.minAreaRect(hull))
        q = order_quad(np.asarray(quad))
        if max_corner_error(q) > 3.5:
            # a bulge of glow bent the outline: the best-fitting rectangle is closer to the card
            q = order_quad(cv2.boxPoints(cv2.minAreaRect(c)))
        # a card is roughly as wide as tall here; refuse thin strips
        wq = np.linalg.norm(q[1] - q[0])
        hq = np.linalg.norm(q[3] - q[0])
        if min(wq, hq) / max(wq, hq) < 0.4:
            continue
        best = q
        break
    return best


def flatten(img: np.ndarray, q: np.ndarray) -> np.ndarray:
    """The card cut out and seen from the front."""
    wq = int(round(max(np.linalg.norm(q[1] - q[0]), np.linalg.norm(q[2] - q[3]))))
    hq = int(round(max(np.linalg.norm(q[3] - q[0]), np.linalg.norm(q[2] - q[1]))))
    dst = np.array([[0, 0], [wq - 1, 0], [wq - 1, hq - 1], [0, hq - 1]], dtype=np.float32)
    return cv2.warpPerspective(img, cv2.getPerspectiveTransform(q, dst), (wq, hq), flags=cv2.INTER_AREA)


def read_labels(photos: Path, names: list) -> list:
    """[(path, class id)] from photos/labels.csv; writes a template and stops when it is missing."""
    csv_path = photos / "labels.csv"
    files = sorted(p for p in photos.rglob("*") if p.suffix.lower() in IMG and p.is_file())
    if not csv_path.is_file():
        with csv_path.open("w", newline="", encoding="utf-8") as f:
            wr = csv.writer(f)
            wr.writerow(["file", "class"])
            for p in files:
                wr.writerow([p.relative_to(photos).as_posix(), ""])
        raise SystemExit(f"wrote {csv_path}: fill in the class of every photo ({', '.join(names)}) and run again")
    out, problems = [], []
    lower = {n.lower(): i for i, n in enumerate(names)}
    with csv_path.open(encoding="utf-8-sig") as f:
        for row in csv.DictReader(f):
            rel, cls = (row.get("file") or "").strip(), (row.get("class") or "").strip()
            if not rel:
                continue
            p = photos / rel
            if not p.is_file():
                problems.append(f"labels.csv: {rel} does not exist")
            elif cls.lower() not in lower:
                problems.append(f"labels.csv: {rel} has class '{cls}', not one of {', '.join(names)}")
            else:
                out.append((p, lower[cls.lower()]))
    if problems:
        raise SystemExit("\n".join(f"error: {p}" for p in problems))
    missing = [n for i, n in enumerate(names) if i not in {c for _p, c in out}]
    if missing:
        print(f"warning: no photo of {', '.join(missing)}: the detector cannot learn these cards", file=sys.stderr)
    return out


# ---------------------------------------------------------------- 2. backgrounds
def gen_background(rng, w: int, h: int, photos: list, extra: list) -> np.ndarray:
    kind = rng.random()
    if extra and kind < 0.35:
        im = extra[rng.integers(len(extra))]
        return random_crop(rng, im, w, h)
    if kind < 0.55 and photos:
        # a blurred, recoloured piece of one of the photos (the card itself is painted out first)
        im = photos[rng.integers(len(photos))]
        bg = random_crop(rng, im, w, h)
        bg = cv2.GaussianBlur(bg, (0, 0), rng.uniform(4, 12))
        return np.clip(bg.astype(np.float32) * rng.uniform(0.4, 1.2) + rng.uniform(-30, 30, 3), 0, 255).astype(np.uint8)
    # generated: a two-colour gradient with noise, then clutter shapes
    c1, c2 = rng.integers(0, 256, 3), rng.integers(0, 256, 3)
    t = np.linspace(0, 1, w if rng.random() < 0.5 else h, dtype=np.float32)
    grad = (c1[None, :] * (1 - t[:, None]) + c2[None, :] * t[:, None]).astype(np.float32)
    bg = np.broadcast_to(grad[None, :, :], (h, w, 3)) if len(t) == w else np.broadcast_to(grad[:, None, :], (h, w, 3))
    bg = bg.copy()
    small = rng.normal(0, rng.uniform(5, 40), (max(2, h // 16), max(2, w // 16), 3)).astype(np.float32)
    bg += cv2.resize(small, (w, h), interpolation=cv2.INTER_CUBIC)
    bg = np.clip(bg, 0, 255).astype(np.uint8)
    for _ in range(rng.integers(0, 12)):
        col = tuple(int(v) for v in rng.integers(0, 256, 3))
        x, y = int(rng.integers(0, w)), int(rng.integers(0, h))
        if rng.random() < 0.5:
            cv2.rectangle(bg, (x, y), (x + int(rng.integers(20, w // 3)), y + int(rng.integers(20, h // 3))), col, -1)
        else:
            cv2.circle(bg, (x, y), int(rng.integers(10, h // 4)), col, -1)
    return cv2.GaussianBlur(bg, (0, 0), rng.uniform(0.5, 3))


def random_crop(rng, im: np.ndarray, w: int, h: int) -> np.ndarray:
    ih, iw = im.shape[:2]
    s = rng.uniform(0.4, 1.0)
    cw, ch = max(16, int(min(iw, ih * w / h) * s)), max(16, int(min(ih, iw * h / w) * s))
    x, y = int(rng.integers(0, iw - cw + 1)), int(rng.integers(0, ih - ch + 1))
    return cv2.resize(im[y : y + ch, x : x + cw], (w, h), interpolation=cv2.INTER_AREA)


# ---------------------------------------------------------------- 3. pasting a card
def card_look(rng, card: np.ndarray) -> np.ndarray:
    """Light, contrast and colour of a printed card under different lamps."""
    c = card.astype(np.float32)
    c = c * rng.uniform(0.6, 1.25) + rng.uniform(-35, 25)
    c = c * rng.uniform(0.85, 1.15, 3)  # colour tint
    gamma = rng.uniform(0.7, 1.4)
    c = 255.0 * (np.clip(c, 0, 255) / 255.0) ** gamma
    return np.clip(c, 0, 255).astype(np.uint8)


def place(rng, canvas: np.ndarray, card: np.ndarray, taken: list):
    """Pastes the card with a random size, rotation and tilt. Returns the box (x0, y0, x1, y1) or None."""
    H, W = canvas.shape[:2]
    ch, cw = card.shape[:2]
    for _ in range(20):
        size = rng.uniform(0.14, 0.6) * H  # card height in the picture
        sx = size * cw / ch
        ang = math.radians(rng.uniform(-25, 25))
        cx, cy = rng.uniform(0.1 * W, 0.9 * W), rng.uniform(0.12 * H, 0.88 * H)
        base = np.array([[-sx / 2, -size / 2], [sx / 2, -size / 2], [sx / 2, size / 2], [-sx / 2, size / 2]])
        base += rng.uniform(-0.09, 0.09, (4, 2)) * np.array([sx, size])  # perspective tilt
        rot = np.array([[math.cos(ang), -math.sin(ang)], [math.sin(ang), math.cos(ang)]])
        dst = (base @ rot.T + [cx, cy]).astype(np.float32)
        x0, y0 = dst.min(0)
        x1, y1 = dst.max(0)
        if x0 < -0.15 * (x1 - x0) or y0 < -0.15 * (y1 - y0) or x1 > W + 0.15 * (x1 - x0) or y1 > H + 0.15 * (y1 - y0):
            continue  # at most a little of the card may leave the picture
        box = (max(0.0, x0), max(0.0, y0), min(W - 1.0, x1), min(H - 1.0, y1))
        if any(iou(box, t) > 0.05 for t in taken):
            continue
        src = np.array([[0, 0], [cw - 1, 0], [cw - 1, ch - 1], [0, ch - 1]], dtype=np.float32)
        M = cv2.getPerspectiveTransform(src, dst)
        warped = cv2.warpPerspective(card_look(rng, card), M, (W, H), flags=cv2.INTER_LINEAR)
        mask = cv2.warpPerspective(np.full((ch, cw), 255, np.uint8), M, (W, H), flags=cv2.INTER_LINEAR)
        mask = cv2.GaussianBlur(mask, (3, 3), 0).astype(np.float32)[..., None] / 255.0
        canvas[:] = (warped * mask + canvas * (1 - mask)).astype(np.uint8)
        return box
    return None


def iou(a, b) -> float:
    ix = max(0.0, min(a[2], b[2]) - max(a[0], b[0]))
    iy = max(0.0, min(a[3], b[3]) - max(a[1], b[1]))
    inter = ix * iy
    u = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter
    return inter / u if u > 0 else 0.0


def finger(rng, canvas: np.ndarray, box) -> None:
    """A skin-coloured rounded bar over one edge of the card (a thumb or fingers holding it), at most about a quarter."""
    x0, y0, x1, y1 = box
    bw, bh = x1 - x0, y1 - y0
    skin = np.array([rng.uniform(60, 140), rng.uniform(90, 170), rng.uniform(130, 230)])  # BGR
    thick = int(max(4, rng.uniform(0.12, 0.25) * min(bw, bh)))
    side = rng.integers(4)
    t = rng.uniform(0.2, 0.8)
    length = rng.uniform(0.25, 0.5) * (bh if side in (0, 1) else bw)
    if side == 0:  # from the left edge
        p, q = (x0 - 0.2 * bw, y0 + t * bh), (x0 + length, y0 + t * bh)
    elif side == 1:  # right
        p, q = (x1 + 0.2 * bw, y0 + t * bh), (x1 - length, y0 + t * bh)
    elif side == 2:  # top
        p, q = (x0 + t * bw, y0 - 0.2 * bh), (x0 + t * bw, y0 + length)
    else:  # bottom
        p, q = (x0 + t * bw, y1 + 0.2 * bh), (x0 + t * bw, y1 - length)
    col = tuple(int(v) for v in np.clip(skin + rng.normal(0, 10, 3), 0, 255))
    cv2.line(canvas, (int(p[0]), int(p[1])), (int(q[0]), int(q[1])), col, thick, cv2.LINE_AA)
    cv2.circle(canvas, (int(q[0]), int(q[1])), thick // 2, col, -1, cv2.LINE_AA)


def camera_look(rng, img: np.ndarray) -> np.ndarray:
    """Whole-picture changes: light, colour, blur (focus or movement), sensor noise, JPEG artefacts."""
    out = img
    if rng.random() < 0.5:
        hsv = cv2.cvtColor(out, cv2.COLOR_BGR2HSV).astype(np.float32)
        hsv[..., 0] = (hsv[..., 0] + rng.uniform(-8, 8)) % 180
        hsv[..., 1] *= rng.uniform(0.6, 1.3)
        hsv[..., 2] *= rng.uniform(0.6, 1.3)
        out = cv2.cvtColor(np.clip(hsv, 0, 255).astype(np.uint8), cv2.COLOR_HSV2BGR)
    r = rng.random()
    if r < 0.25:
        out = cv2.GaussianBlur(out, (0, 0), rng.uniform(0.6, 2.0))
    elif r < 0.4:  # motion blur
        k = int(rng.integers(5, 15))
        kern = np.zeros((k, k), np.float32)
        kern[k // 2, :] = 1.0 / k
        rot = cv2.getRotationMatrix2D((k / 2 - 0.5, k / 2 - 0.5), rng.uniform(0, 180), 1)
        out = cv2.filter2D(out, -1, cv2.warpAffine(kern, rot, (k, k)))
    if rng.random() < 0.6:
        noise = rng.normal(0, rng.uniform(3, 18), out.shape).astype(np.int16)
        out = np.clip(out.astype(np.int16) + noise, 0, 255).astype(np.uint8)
    q = int(rng.integers(35, 95))
    ok, buf = cv2.imencode(".jpg", out, [cv2.IMWRITE_JPEG_QUALITY, q])
    return cv2.imdecode(buf, cv2.IMREAD_COLOR) if ok else out


def make_picture(rng, cards: list, names: list, W: int, H: int, photos: list, extra: list, args, force_cls=None):
    """One generated picture and its labels [(class, cx, cy, w, h) normalised]."""
    img = gen_background(rng, W, H, photos, extra)
    labels, taken = [], []
    if rng.random() >= args.empty_share or force_cls is not None:
        n = 2 if rng.random() < args.two_share else 1
        chosen = [force_cls] if force_cls is not None else []
        while len(chosen) < n:
            c = int(rng.integers(len(names)))
            if c not in chosen and cards[c]:
                chosen.append(c)
        for c in chosen:
            crops = cards[c]
            if not crops:
                continue
            box = place(rng, img, crops[rng.integers(len(crops))], taken)
            if box is None:
                continue
            taken.append(box)
            if rng.random() < args.finger_share:
                finger(rng, img, box)
            labels.append((c, box))
    img = camera_look(rng, img)
    if rng.random() < args.flip_prob:
        img = img[:, ::-1].copy()
        labels = [(c, (W - 1 - b[2], b[1], W - 1 - b[0], b[3])) for c, b in labels]
    norm = [
        (c, (b[0] + b[2]) / 2 / W, (b[1] + b[3]) / 2 / H, (b[2] - b[0]) / W, (b[3] - b[1]) / H)
        for c, b in labels
        if (b[2] - b[0]) > 8 and (b[3] - b[1]) > 8
    ]
    return img, norm


def write_label(path: Path, labels: list) -> None:
    path.write_text("".join(f"{c} {cx:.6f} {cy:.6f} {w:.6f} {h:.6f}\n" for c, cx, cy, w, h in labels), encoding="utf-8")


def check_sheet(items: list, out: Path, names: list) -> None:
    tiles = []
    for p, cid, img, q in items:
        t = img.copy()
        if q is not None:
            cv2.polylines(t, [q.astype(np.int32)], True, (0, 255, 0), max(3, t.shape[1] // 150))
        tag = f"{names[cid]}  {p.parent.name}/{p.name}" + ("" if q is not None else "  NOT FOUND")
        t = cv2.resize(t, (360, int(360 * t.shape[0] / t.shape[1])))
        cv2.rectangle(t, (0, 0), (360, 26), (0, 0, 0), -1)
        cv2.putText(t, tag[:48], (4, 18), cv2.FONT_HERSHEY_SIMPLEX, 0.45, (0, 255, 255) if q is not None else (0, 0, 255), 1)
        tiles.append(t)
    hmax = max(t.shape[0] for t in tiles)
    tiles = [cv2.copyMakeBorder(t, 0, hmax - t.shape[0], 0, 0, cv2.BORDER_CONSTANT) for t in tiles]
    while len(tiles) % 5:
        tiles.append(np.zeros_like(tiles[0]))
    sheet = np.vstack([np.hstack(tiles[i : i + 5]) for i in range(0, len(tiles), 5)])
    out.mkdir(parents=True, exist_ok=True)
    cv2.imwrite(str(out / "check_detection.jpg"), sheet, [cv2.IMWRITE_JPEG_QUALITY, 85])


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--photos", required=True, type=Path, help="folder with place sub-folders and labels.csv")
    ap.add_argument("--out", required=True, type=Path, help="new folder for the YOLO dataset")
    ap.add_argument("--check", action="store_true", help="only find the cards and write OUT/check_detection.jpg")
    ap.add_argument("--per-class", type=int, default=150, help="generated training pictures per card (default 150)")
    ap.add_argument("--val-per-class", type=int, default=25, help="generated validation pictures per card (default 25)")
    ap.add_argument("--backgrounds", type=Path, help="optional folder of pictures WITHOUT cards (your room, desk...)")
    ap.add_argument("--width", type=int, default=960)
    ap.add_argument("--height", type=int, default=540)
    ap.add_argument("--empty-share", type=float, default=0.08, help="share of extra pictures with no card")
    ap.add_argument("--two-share", type=float, default=0.2, help="share of pictures with two different cards")
    ap.add_argument("--finger-share", type=float, default=0.4, help="share of cards partly covered by a finger")
    ap.add_argument("--flip-prob", type=float, default=0.1,
                    help="horizontal flips (mirrored words never appear in the real camera picture: keep it low)")
    ap.add_argument("--seed", type=int, default=0)
    a = ap.parse_args(argv)

    names = classes()
    labelled = read_labels(a.photos, names)
    if not labelled:
        raise SystemExit("error: labels.csv lists no photo")
    # the folder may hold only the picture of an earlier --check
    if not a.check and a.out.exists() and any(p.name != "check_detection.jpg" for p in a.out.iterdir()):
        raise SystemExit(f"error: {a.out} is not empty; choose a new folder (nothing is overwritten)")

    found, checked, photos_small = {i: [] for i in range(len(names))}, [], []
    originals = []
    for p, cid in labelled:
        img = cv2.imread(str(p))
        if img is None:
            raise SystemExit(f"error: cannot read {p}")
        q = find_card(img)
        checked.append((p, cid, img, q))
        if q is not None:
            # as a background the photo must not show the card: paint it (and its glow) with the photo's dark colour
            bg = img.copy()
            grown = (q - q.mean(0)) * 1.25 + q.mean(0)
            dark = np.median(img[: img.shape[0] // 10].reshape(-1, 3), axis=0)
            cv2.fillConvexPoly(bg, grown.astype(np.int32), tuple(int(v) for v in dark))
            photos_small.append(cv2.resize(bg, (img.shape[1] // 2, img.shape[0] // 2), interpolation=cv2.INTER_AREA))
        if q is None:
            print(f"warning: no card found in {p.relative_to(a.photos)}: it is left out", file=sys.stderr)
            continue
        found[cid].append(flatten(img, q))
        originals.append((p, cid, img, q))
    check_sheet(checked, a.out, names)
    print(f"cards found in {len(originals)} of {len(labelled)} photos; outlines drawn in {a.out / 'check_detection.jpg'}")
    if a.check:
        return 0

    extra = []
    if a.backgrounds:
        for p in sorted(a.backgrounds.rglob("*")):
            if p.suffix.lower() in IMG:
                im = cv2.imread(str(p))
                if im is not None:
                    extra.append(im)
    rng = np.random.default_rng(a.seed)
    counts = {"train": Counter(), "val": Counter()}
    pics = {"train": 0, "val": 0}
    empty = {"train": 0, "val": 0}
    for split in ("train", "val"):
        (a.out / "images" / split).mkdir(parents=True, exist_ok=True)
        (a.out / "labels" / split).mkdir(parents=True, exist_ok=True)
    n = 0

    def save(split, img, labels):
        nonlocal n
        n += 1
        stem = f"{split}_{n:06d}"
        cv2.imwrite(str(a.out / "images" / split / f"{stem}.jpg"), img, [cv2.IMWRITE_JPEG_QUALITY, 92])
        write_label(a.out / "labels" / split / f"{stem}.txt", labels)
        pics[split] += 1
        if not labels:
            empty[split] += 1
        for c, *_ in labels:
            counts[split][names[c]] += 1

    # the real photos themselves, with their detected boxes (training only)
    for p, cid, img, q in originals:
        h, w = img.shape[:2]
        x0, y0 = q.min(0)
        x1, y1 = q.max(0)
        save("train", img, [(cid, (x0 + x1) / 2 / w, (y0 + y1) / 2 / h, (x1 - x0) / w, (y1 - y0) / h)])
    for split, per in (("train", a.per_class), ("val", a.val_per_class)):
        for cid in range(len(names)):
            if not found[cid]:
                continue
            for _ in range(per):
                img, labels = make_picture(rng, found, names, a.width, a.height, photos_small, extra, a, force_cls=cid)
                save(split, img, labels)
        for _ in range(int(per * len(names) * a.empty_share)):
            save(split, camera_look(rng, gen_background(rng, a.width, a.height, photos_small, extra)), [])

    yaml = "path: " + str(a.out.resolve()).replace("\\", "/") + "\ntrain: images/train\nval: images/val\nnames:\n" + "".join(
        f"  {i}: {nm}\n" for i, nm in enumerate(names)
    )
    (a.out / "cards.yaml").write_text(yaml, encoding="utf-8")
    info = {
        "kind": "SYNTHETIC stopgap: cards cut from photos and pasted on generated backgrounds",
        "classes": names,
        "source_photos": {names[c]: sum(1 for _p, cc, _i, _q in originals if cc == c) for c in range(len(names))},
        "pictures": pics,
        "no_card_pictures": empty,
        "boxes": {s: {nm: counts[s][nm] for nm in names} for s in counts},
        "settings": {k: (str(v) if isinstance(v, Path) else v) for k, v in vars(a).items()},
        "val_sessions": ["synthetic"],
        "train_sessions": ["synthetic"],
    }
    (a.out / "split.json").write_text(json.dumps(info, indent=2) + "\n", encoding="utf-8")
    rows = [
        f"| {nm} | {info['source_photos'][nm]} | {counts['train'][nm]} | {counts['val'][nm]} |" for nm in names
    ]
    md = "\n".join(
        [
            "# Card dataset: SYNTHETIC stopgap (generated by ml/cards/synth_cards.py)",
            "",
            f"{len(originals)} photos (one card each) of the {len(names)} cards; each card was cut out and pasted on generated "
            "backgrounds with random size, rotation, tilt, finger-like covers, light, colour, blur, noise, JPEG changes and some "
            "flips. The real photos are in the training set too.",
            "",
            "**Validation is generated from the same photos as training: its numbers are optimistic and are NOT a measure of the "
            "real camera.** The model is exported with `--synthetic`, so the app shows that on screen 10.",
            "",
            f"Pictures: train {pics['train']} ({empty['train']} with no card), validation {pics['val']} ({empty['val']} with no card).",
            "",
            "| Class | Source photos | Train boxes | Val boxes |",
            "| --- | --- | --- | --- |",
            *rows,
            "",
        ]
    )
    (a.out / "DATASET.md").write_text(md, encoding="utf-8")
    print(md)
    print(f"wrote {a.out / 'cards.yaml'}, split.json and DATASET.md")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
