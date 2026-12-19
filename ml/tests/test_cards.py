"""Card tooling checks. Uses made-up folders and the test-only fixture; says nothing about a real detector."""
import importlib.util
import json
import subprocess
import sys
from pathlib import Path

import pytest

ML = Path(__file__).parent.parent
ROOT = ML.parent
CARDS = ML / "cards"
CLASSES = json.loads((ROOT / "src/data/contexts.json").read_text())["classes"]


def run(script, *args):
    return subprocess.run([sys.executable, str(CARDS / script), *args], capture_output=True, text=True)


def make_dataset(root: Path, bad_label=None, skip_classes=()):
    for split in ("train", "val"):
        (root / "images" / split).mkdir(parents=True)
        (root / "labels" / split).mkdir(parents=True)
        for i, name in enumerate(CLASSES):
            if i in skip_classes:
                continue
            stem = f"{name}-{i}"
            (root / "images" / split / f"{stem}.jpg").write_bytes(b"x")
            (root / "labels" / split / f"{stem}.txt").write_text(f"{i} 0.5 0.5 0.3 0.4\n")
    if bad_label:
        (root / "labels" / "train" / "Doctor-0.txt").write_text(bad_label)


def test_yaml_is_written_in_class_order(tmp_path):
    make_dataset(tmp_path)
    r = run("make_data_yaml.py", "--root", str(tmp_path))
    assert r.returncode == 0, r.stderr
    yaml = (tmp_path / "cards.yaml").read_text()
    for i, n in enumerate(CLASSES):
        assert f"  {i}: {n}\n" in yaml


@pytest.mark.parametrize(
    "bad,msg",
    [("99 0.5 0.5 0.3 0.4\n", "class 99 does not exist"), ("0 1.5 0.5 0.3 0.4\n", "between 0 and 1"), ("zero 0.5\n", "not '<class>")],
)
def test_bad_labels_are_reported_with_file_and_line(tmp_path, bad, msg):
    make_dataset(tmp_path, bad_label=bad)
    r = run("make_data_yaml.py", "--root", str(tmp_path))
    assert r.returncode == 1 and msg in r.stderr and "Doctor-0.txt line 1" in r.stderr
    assert not (tmp_path / "cards.yaml").exists()


def test_missing_classes_are_warned_about(tmp_path):
    make_dataset(tmp_path, skip_classes=(3,))
    r = run("make_data_yaml.py", "--root", str(tmp_path))
    assert r.returncode == 0 and f"no train examples of: {CLASSES[3]}" in r.stdout


def test_missing_images_and_labels_are_errors(tmp_path):
    assert run("make_data_yaml.py", "--root", str(tmp_path)).returncode == 1
    make_dataset(tmp_path)
    (tmp_path / "labels" / "val" / "Pain-1.txt").unlink()
    r = run("make_data_yaml.py", "--root", str(tmp_path))
    assert r.returncode == 1 and "no label file for images/val/Pain-1.jpg" in r.stderr


def test_export_says_what_is_missing_instead_of_crashing(tmp_path):
    if importlib.util.find_spec("ultralytics"):
        pytest.skip("ultralytics is installed")
    r = run("export_onnx.py", "--weights", "x.pt", "--dataset", str(tmp_path), "--out", str(tmp_path / "c.onnx"))
    assert r.returncode == 2 and "ultralytics is not installed" in r.stderr


def test_the_fixture_passes_check_onnx_and_a_wrong_class_list_does_not(tmp_path):
    pytest.importorskip("onnxruntime")
    fx = ROOT / "tests/fixtures"
    r = run("check_onnx.py", str(fx / "const-yolo.onnx"), str(fx / "const-yolo.cards.json"))
    assert r.returncode == 0 and "OK" in r.stdout, r.stdout + r.stderr
    meta = json.loads((fx / "const-yolo.cards.json").read_text())
    meta["classes"] = meta["classes"][:-1]
    bad = tmp_path / "bad.json"
    bad.write_text(json.dumps(meta))
    r = run("check_onnx.py", str(fx / "const-yolo.onnx"), str(bad))
    assert r.returncode == 1 and "differ" in r.stdout


# ---------- Phase IV (Person C): prepare_dataset.py, check_onnx.py parity, val_report.py ----------
def load(name):
    spec = importlib.util.spec_from_file_location(name, CARDS / f"{name}.py")
    mod = importlib.util.module_from_spec(spec)
    sys.path.insert(0, str(CARDS))
    spec.loader.exec_module(mod)
    return mod


def make_session(folder: Path, classes_here, n_per_class=2, tool_names=None, layout="nested", empty=1):
    """A photo session as a labelling tool exports it. tool_names = the tool's own class list (written as data.yaml)."""
    img = folder / "images" if layout == "nested" else folder
    lab = folder / "labels" if layout == "nested" else folder
    img.mkdir(parents=True, exist_ok=True)
    lab.mkdir(parents=True, exist_ok=True)
    order = tool_names or CLASSES
    if tool_names is not None:
        (folder / "data.yaml").write_text("names: [" + ", ".join(f"'{n}'" for n in tool_names) + "]\n")
    for name in classes_here:
        for k in range(n_per_class):
            stem = f"{name.replace(' ', '_')}_{k}"
            (img / f"{stem}.jpg").write_bytes(b"x")
            (lab / f"{stem}.txt").write_text(f"{order.index(name)} 0.5 0.5 0.3 0.4\n")
    for k in range(empty):
        (img / f"empty_{k}.jpg").write_bytes(b"x")
        (lab / f"empty_{k}.txt").write_text("")


def test_prepare_maps_tool_ids_to_contexts_order_and_splits_by_session(tmp_path):
    alphabetical = sorted(CLASSES)  # what a labelling tool usually does
    assert alphabetical != CLASSES
    src = tmp_path / "photos"
    for i in range(5):
        make_session(src / f"s0{i}", CLASSES, tool_names=alphabetical, layout="nested" if i % 2 else "flat")
    (src / "s00" / "notes.txt").write_text("living room, daylight, 0.5-1.5 m\n")
    out = tmp_path / "ds"
    r = run("prepare_dataset.py", "--sessions", str(src), "--out", str(out))
    assert r.returncode == 0, r.stderr
    split = json.loads((out / "split.json").read_text())
    assert set(split["val_sessions"]).isdisjoint(split["train_sessions"])
    assert len(split["val_sessions"]) >= 1
    # every label now uses the contexts.json id of its class
    for f in (out / "labels").rglob("*.txt"):
        for line in f.read_text().splitlines():
            cid = int(line.split()[0])
            assert f.name.split("__")[1].startswith(CLASSES[cid].replace(" ", "_"))
    # no picture of a val session in train
    for v in split["val_sessions"]:
        assert not list((out / "images" / "train").glob(f"{v}__*"))
    md = (out / "DATASET.md").read_text()
    assert "living room, daylight" in md and "fewer than 100" in md
    assert (out / "cards.yaml").read_text().count("\n  ") == len(CLASSES)


def test_prepare_refuses_unknown_names_missing_labels_and_ids_without_yaml(tmp_path):
    src = tmp_path / "a"
    make_session(src / "s1", CLASSES[:2], tool_names=CLASSES[:2] + ["Water"])
    make_session(src / "s2", CLASSES[:2], tool_names=CLASSES[:2])
    r = run("prepare_dataset.py", "--sessions", str(src), "--out", str(tmp_path / "o1"))
    assert r.returncode == 1 and "'Water'" in r.stderr
    src2 = tmp_path / "b"
    make_session(src2 / "s1", CLASSES[:2])
    make_session(src2 / "s2", CLASSES[:2])
    r = run("prepare_dataset.py", "--sessions", str(src2), "--out", str(tmp_path / "o2"))
    assert r.returncode == 1 and "no data.yaml" in r.stderr
    assert run("prepare_dataset.py", "--sessions", str(src2), "--out", str(tmp_path / "o3"), "--assume-contexts-ids").returncode == 0
    (src2 / "s1" / "images" / "lonely.jpg").write_bytes(b"x")
    r = run("prepare_dataset.py", "--sessions", str(src2), "--out", str(tmp_path / "o4"), "--assume-contexts-ids")
    assert r.returncode == 1 and "no label file for lonely.jpg" in r.stderr


def test_prepare_explicit_val_and_never_overwrites(tmp_path):
    src = tmp_path / "p"
    for i in range(3):
        make_session(src / f"s{i}", CLASSES, tool_names=CLASSES)
    out = tmp_path / "ds"
    assert run("prepare_dataset.py", "--sessions", str(src), "--out", str(out), "--val", "s2").returncode == 0
    assert json.loads((out / "split.json").read_text())["val_sessions"] == ["s2"]
    r = run("prepare_dataset.py", "--sessions", str(src), "--out", str(out))
    assert r.returncode == 2 and "not empty" in r.stderr
    r = run("prepare_dataset.py", "--sessions", str(src), "--out", str(tmp_path / "x"), "--val", "nope")
    assert r.returncode == 2


def test_read_names_formats(tmp_path):
    pd = load("prepare_dataset")
    for text in ("names: ['a', 'b']\n", "names:\n  0: a\n  1: b\nnc: 2\n", "names:\n  - a\n  - b\n"):
        (tmp_path / "data.yaml").write_text(text)
        assert pd.read_names(tmp_path / "data.yaml") == ["a", "b"]


def test_compare_outputs_parity_logic():
    np = pytest.importorskip("numpy")
    co = load("check_onnx")
    nc = len(CLASSES)
    a = np.zeros((1, 4 + nc, 50), dtype=np.float32)
    a[0, :4, 3] = [320, 320, 100, 150]
    a[0, 4 + 2, 3] = 0.9
    same = co.compare_outputs(a, a.copy(), nc, 1.0, 0.01)
    assert same["ok"] and same["sure_anchors"] == 1
    b = a.copy()
    b[0, 0, 3] += 3  # box 3 px off
    assert not co.compare_outputs(a, b, nc, 1.0, 0.01)["ok"]
    c = a.copy()
    c[0, 4 + 5, 3] = 0.95  # another class wins
    r = co.compare_outputs(a, c, nc, 1.0, 0.1)
    assert not r["same_top_class"] and not r["ok"]
    assert co.compare_outputs(a, a.transpose(0, 2, 1), nc, 1.0, 0.01)["ok"]  # transposed layout is fine


def test_letterbox_tensor_matches_the_app():
    np = pytest.importorskip("numpy")
    pytest.importorskip("cv2")
    co = load("check_onnx")
    x = co.letterbox_tensor(np.zeros((360, 640, 3), dtype=np.uint8), 640)
    assert x.shape == (1, 3, 640, 640) and x.dtype == np.float32
    assert abs(float(x[0, 0, 0, 0]) - 114 / 255) < 1e-6  # grey bar on top
    assert float(x[0, 0, 320, 320]) == 0.0  # the black picture in the middle


def test_val_report_table():
    vr = load("val_report")
    per = {CLASSES[0]: {"precision": 0.95, "recall": 0.9, "map50": 0.93, "map50_95": 0.7},
           CLASSES[1]: {"precision": 0.8, "recall": 0.6, "map50": 0.7, "map50_95": 0.5}}
    boxes = {n: 30 for n in CLASSES}
    md, m = vr.build(per, {"precision": 0.9, "recall": 0.8, "map50": 0.85, "map50_95": 0.6}, boxes, CLASSES, 0.8,
                     {"weights": "w", "data": "d", "date": "2026-12-17"})
    assert "validation photos, not live" in md
    assert f"| {CLASSES[0]} | 30 | 0.950 | 0.900 | 0.930 | 0.700 | ok |" in md
    assert f"| {CLASSES[1]} | 30 | 0.800 | 0.600 | 0.700 | 0.500 | WEAK |" in md
    assert m["weak"][0] == CLASSES[1] and CLASSES[2] in m["weak"]  # no val boxes counted as weak
    assert m["kind"] == "validation photos, not live"


def test_prepare_from_one_roboflow_style_export(tmp_path):
    exp = tmp_path / "export"
    alphabetical = sorted(CLASSES)
    (exp).mkdir()
    (exp / "data.yaml").write_text("train: ../train/images\nnc: %d\nnames: [%s]\n" % (len(CLASSES), ", ".join(f"'{n}'" for n in alphabetical)))
    k = 0
    for split in ("train", "valid", "test"):
        (exp / split / "images").mkdir(parents=True)
        (exp / split / "labels").mkdir(parents=True)
    for s in range(1, 5):
        for name in CLASSES:
            split = ("train", "valid", "test")[k % 3]  # the tool's own split is ignored
            k += 1
            stem = f"s0{s}_IMG_{k:04d}_jpg.rf.abc{k}"
            (exp / split / "images" / f"{stem}.jpg").write_bytes(b"x")
            (exp / split / "labels" / f"{stem}.txt").write_text(f"{alphabetical.index(name)} 0.5 0.5 0.2 0.2\n")
    notes = tmp_path / "notes.txt"
    notes.write_text("s01: kitchen, lamp, 1 m\ns02: lab, window\n")
    out = tmp_path / "ds"
    r = run("prepare_dataset.py", "--export", str(exp), "--notes", str(notes), "--out", str(out))
    assert r.returncode == 0, r.stderr
    split = json.loads((out / "split.json").read_text())
    assert sorted(split["train_sessions"] + split["val_sessions"]) == ["s01", "s02", "s03", "s04"]
    assert "kitchen, lamp, 1 m" in (out / "DATASET.md").read_text()
    for f in (out / "labels").rglob("*.txt"):
        cid = int(f.read_text().split()[0])
        assert 0 <= cid < len(CLASSES)
    assert split["boxes"]["train"][CLASSES[0]] + split["boxes"]["val"][CLASSES[0]] == 4
    # a picture without the session prefix is refused, never guessed
    (exp / "train" / "images" / "IMG_9999.jpg").write_bytes(b"x")
    (exp / "train" / "labels" / "IMG_9999.txt").write_text("")
    r = run("prepare_dataset.py", "--export", str(exp), "--out", str(tmp_path / "ds2"))
    assert r.returncode == 1 and "must start with its session" in r.stderr


# ---------- synth_cards.py (stopgap: a few photos -> generated, labelled pictures)
def fake_card_photo(path: Path, word_dark: int = 40):
    np = pytest.importorskip("numpy")
    cv2 = pytest.importorskip("cv2")
    img = np.full((640, 480, 3), 25, np.uint8)
    pts = np.array([[120, 180], [360, 170], [370, 430], [110, 440]], np.int32)  # a slightly tilted bright card
    cv2.fillConvexPoly(img, pts, (235, 235, 235))
    cv2.circle(img, (240, 270), 50, (word_dark,) * 3, 18)
    cv2.putText(img, "Card", (170, 400), cv2.FONT_HERSHEY_SIMPLEX, 1.2, (word_dark,) * 3, 3)
    cv2.imwrite(str(path), img)
    return pts


def test_synth_finds_the_card_and_writes_a_labelled_yolo_folder(tmp_path):
    pytest.importorskip("cv2")
    photos = tmp_path / "photos"
    (photos / "clinic").mkdir(parents=True)
    pts = fake_card_photo(photos / "clinic" / "a.jpg")
    fake_card_photo(photos / "clinic" / "b.jpg", 80)
    # no labels.csv yet: a template is written and the run stops
    r = run("synth_cards.py", "--photos", str(photos), "--out", str(tmp_path / "o0"))
    assert r.returncode != 0 and (photos / "labels.csv").is_file()
    (photos / "labels.csv").write_text(f"file,class\nclinic/a.jpg,{CLASSES[0]}\nclinic/b.jpg,{CLASSES[3]}\n")
    sc = load("synth_cards")
    import cv2

    q = sc.find_card(cv2.imread(str(photos / "clinic" / "a.jpg")))
    assert q is not None and abs(q[:, 0].min() - pts[:, 0].min()) < 12 and abs(q[:, 1].max() - pts[:, 1].max()) < 12
    out = tmp_path / "ds"
    assert run("synth_cards.py", "--photos", str(photos), "--out", str(out), "--check").returncode == 0
    r = run("synth_cards.py", "--photos", str(photos), "--out", str(out), "--per-class", "4", "--val-per-class", "2")
    assert r.returncode == 0, r.stderr
    assert (out / "check_detection.jpg").is_file()
    info = json.loads((out / "split.json").read_text())
    assert info["source_photos"][CLASSES[0]] == 1 and info["source_photos"][CLASSES[3]] == 1
    assert info["pictures"]["train"] >= 2 + 2 * 4 and info["pictures"]["val"] >= 2 * 2
    seen = set()
    for f in (out / "labels").rglob("*.txt"):
        for line in f.read_text().splitlines():
            c, *v = line.split()
            seen.add(int(c))
            assert all(0 <= float(x) <= 1 for x in v) and len(v) == 4
    assert seen == {0, 3}  # only cards that have a photo
    assert "NOT a measure of the real camera" in (out / "DATASET.md").read_text()
    assert (out / "cards.yaml").read_text().count("\n  ") == len(CLASSES)


def test_synth_refuses_unknown_classes_and_never_overwrites(tmp_path):
    pytest.importorskip("cv2")
    photos = tmp_path / "p"
    photos.mkdir()
    fake_card_photo(photos / "a.jpg")
    (photos / "labels.csv").write_text("file,class\na.jpg,Water\n")
    r = run("synth_cards.py", "--photos", str(photos), "--out", str(tmp_path / "o"))
    assert r.returncode != 0 and "'Water'" in r.stderr
    (photos / "labels.csv").write_text(f"file,class\na.jpg,{CLASSES[0]}\n")
    (tmp_path / "full").mkdir()
    (tmp_path / "full" / "x").write_text("x")
    r = run("synth_cards.py", "--photos", str(photos), "--out", str(tmp_path / "full"))
    assert r.returncode != 0 and "not empty" in r.stderr
