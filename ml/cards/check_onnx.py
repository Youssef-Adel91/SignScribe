#!/usr/bin/env python3
"""Opens a card detector and checks it against what the app expects. Needs: pip install onnxruntime numpy

    python ml/cards/check_onnx.py public/models/cards.onnx [cards.json]
        shape check: classes equal contexts.json, input 3 x 640 x 640, output [1, 4 + classes, N]
    python ml/cards/check_onnx.py public/models/cards.onnx --weights runs/detect/train/weights/best.pt --images cards-dataset/images/val
        also: the ONNX file gives the same raw output as the PyTorch weights on real validation pictures (check C-4).
        Needs ultralytics (and torch) and opencv-python. Both get the same letterboxed input the app builds
        (grey 114 bars, RGB, 0..1). Prints the largest differences and PASS / FAIL with the tolerance used.
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from _common import classes  # noqa: E402


def check(onnx_path: Path, meta_path: Path) -> list:
    import numpy as np
    import onnxruntime as ort

    problems = []
    meta = json.loads(meta_path.read_text(encoding="utf-8"))
    names = classes()
    if meta.get("classes") != names:
        problems.append("cards.json classes differ from src/data/contexts.json")
    if meta.get("format") != "signscribe-cards" or meta.get("output") != "yolov8":
        problems.append("cards.json: format must be 'signscribe-cards' and output 'yolov8'")
    size = meta.get("inputSize")
    sess = ort.InferenceSession(str(onnx_path), providers=["CPUExecutionProvider"])
    inp = sess.get_inputs()[0]
    if list(inp.shape[1:]) != [3, size, size]:
        problems.append(f"model input is {inp.shape}, cards.json says {size}x{size}")
    out = sess.run(None, {inp.name: np.zeros((1, 3, size, size), dtype=np.float32)})[0]
    c = 4 + len(names)
    if out.ndim != 3 or out.shape[0] != 1 or c not in (out.shape[1], out.shape[2]):
        problems.append(f"model output is {list(out.shape)}, expected [1, {c}, N] or [1, N, {c}]")
    return problems


def letterbox_tensor(bgr, size: int):
    """The app's input (src/cards/onnx.ts): fit without changing the shape, grey 114 bars, RGB, CHW, 0..1."""
    import cv2
    import numpy as np

    h, w = bgr.shape[:2]
    scale = min(size / w, size / h)
    nw, nh = round(w * scale), round(h * scale)
    canvas = np.full((size, size, 3), 114, dtype=np.uint8)
    x0, y0 = (size - nw) // 2, (size - nh) // 2
    canvas[y0 : y0 + nh, x0 : x0 + nw] = cv2.resize(bgr, (nw, nh), interpolation=cv2.INTER_LINEAR)
    rgb = canvas[:, :, ::-1].astype(np.float32) / 255.0
    return np.ascontiguousarray(rgb.transpose(2, 0, 1)[None])


def channels_first(out, nc: int):
    """[1, 4 + nc, N] whatever the layout ([1, N, 4 + nc] is transposed)."""
    import numpy as np

    out = np.asarray(out)
    if out.shape[1] != 4 + nc and out.shape[2] == 4 + nc:
        out = out.transpose(0, 2, 1)
    return out


def compare_outputs(a, b, nc: int, tol_box: float, tol_score: float, min_score: float = 0.25) -> dict:
    """Raw YOLO outputs of the same picture from two runtimes. Boxes are compared in pixels of the 640 input, only where
    either model is fairly sure (some class score >= min_score), so the thousands of empty anchors do not hide a
    difference; class scores are compared everywhere. Also: does the most confident anchor give the same class?"""
    import numpy as np

    a, b = channels_first(a, nc)[0], channels_first(b, nc)[0]
    if a.shape != b.shape:
        return {"ok": False, "why": f"different shapes {a.shape} and {b.shape}"}
    sa, sb = a[4:], b[4:]
    score_diff = float(np.max(np.abs(sa - sb))) if sa.size else 0.0
    sure = (sa.max(axis=0) >= min_score) | (sb.max(axis=0) >= min_score)
    box_diff = float(np.max(np.abs(a[:4, sure] - b[:4, sure]))) if sure.any() else 0.0
    top_a, top_b = int(np.argmax(sa.max(axis=0))), int(np.argmax(sb.max(axis=0)))
    same_top = int(np.argmax(sa[:, top_a])) == int(np.argmax(sb[:, top_b]))
    ok = score_diff <= tol_score and box_diff <= tol_box and same_top
    return {"ok": ok, "score_diff": score_diff, "box_diff_px": box_diff, "sure_anchors": int(sure.sum()), "same_top_class": same_top}


def parity(onnx_path: Path, weights: Path, images: Path, n: int, tol_box: float, tol_score: float) -> list:
    """Runs both models on up to n pictures; returns one result dict per picture."""
    import cv2
    import onnxruntime as ort

    try:
        import torch
        from ultralytics import YOLO
    except ImportError:
        raise SystemExit("error: --weights needs ultralytics and torch (pip install ultralytics)")
    names = classes()
    meta = json.loads(onnx_path.with_name("cards.json").read_text(encoding="utf-8"))
    size = int(meta.get("inputSize", 640))
    sess = ort.InferenceSession(str(onnx_path), providers=["CPUExecutionProvider"])
    inp = sess.get_inputs()[0].name
    model = YOLO(str(weights)).model.float().eval()
    pics = sorted(p for p in images.rglob("*") if p.suffix.lower() in {".jpg", ".jpeg", ".png"})[:n]
    if not pics:
        raise SystemExit(f"error: no pictures in {images}")
    results = []
    for p in pics:
        bgr = cv2.imread(str(p))
        if bgr is None:
            continue
        x = letterbox_tensor(bgr, size)
        o_onnx = sess.run(None, {inp: x})[0]
        with torch.no_grad():
            o_pt = model(torch.from_numpy(x))
        o_pt = (o_pt[0] if isinstance(o_pt, (list, tuple)) else o_pt).cpu().numpy()
        r = compare_outputs(o_pt, o_onnx, len(names), tol_box, tol_score)
        r["picture"] = p.name
        results.append(r)
    return results


def main(argv) -> int:
    import argparse

    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("model", type=Path)
    ap.add_argument("meta", type=Path, nargs="?")
    ap.add_argument("--weights", type=Path, help="best.pt: also compare ONNX with PyTorch on --images")
    ap.add_argument("--images", type=Path, help="validation pictures for the comparison")
    ap.add_argument("--n", type=int, default=10, help="pictures to compare (default 10)")
    ap.add_argument("--tol-box", type=float, default=1.0, help="largest allowed box difference, pixels of the 640 input")
    ap.add_argument("--tol-score", type=float, default=0.01, help="largest allowed class score difference")
    a = ap.parse_args(argv[1:])
    meta_path = a.meta or a.model.with_name("cards.json")
    problems = check(a.model, meta_path)
    for p in problems:
        print(p)
    print("OK" if not problems else f"{len(problems)} problem(s)")
    if problems or not a.weights:
        return 1 if problems else 0
    if not a.images:
        print("error: --weights needs --images", file=sys.stderr)
        return 2
    res = parity(a.model, a.weights, a.images, a.n, a.tol_box, a.tol_score)
    for r in res:
        print(
            f"{r['picture']}: score diff {r['score_diff']:.5f}, box diff {r['box_diff_px']:.3f} px over {r['sure_anchors']} sure anchors, "
            f"same top class {r['same_top_class']} -> {'ok' if r['ok'] else 'DIFFERENT'}"
        )
    worst_s = max(r["score_diff"] for r in res)
    worst_b = max(r["box_diff_px"] for r in res)
    passed = all(r["ok"] for r in res)
    print(
        f"{'PASS' if passed else 'FAIL'}: ONNX vs PyTorch on {len(res)} pictures, largest score difference {worst_s:.5f} "
        f"(tolerance {a.tol_score}), largest box difference {worst_b:.3f} px (tolerance {a.tol_box} px)"
    )
    return 0 if passed else 1


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
