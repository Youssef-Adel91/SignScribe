import cv2
import numpy as np
import pytest
from emotion import Smoother
from enroll import enroll
from evaluate import table, tune
from identify import UNKNOWN, FaceError, classify, cutoff, decode, nearest
from profiles import Profiles
from service import Session, presence, status

A, B = np.eye(128, dtype=np.float32)[:2]


class FakeModels:
    """Deterministic vectors for logic tests. No trained model is used."""

    def crop(self, image):
        if image is None:
            raise FaceError("No face.")
        return image

    def embedding(self, image):
        return A if image.mean() < 100 else B

    def expression(self, image):
        return "happy", 0.86


@pytest.fixture
def store(tmp_path):
    return Profiles(tmp_path / ".signscribe" / "faces")


def test_matching_and_forget(store):
    assert classify(nearest(A, store.read()), 0.4) == UNKNOWN
    store.add("D01", [A] * 3)
    assert classify(nearest(A, store.read()), 0.4) == "D01"
    assert classify(nearest(B, store.read()), 0.4) == UNKNOWN
    store.add("file", [B] * 3)
    assert classify(nearest(B, store.read()), 0.4) == "file"
    store.forget()
    assert not list(store.path.parent.iterdir())
    assert classify(nearest(A, store.read()), 0.4) == UNKNOWN


def test_cutoff_and_ties():
    assert classify((0.4, "D01"), 0.4) == UNKNOWN
    assert classify(nearest(A, {"X": A[None, :], "Y": A[None, :]}), 0.4) == UNKNOWN
    with pytest.raises(ValueError):
        cutoff("nan")


@pytest.mark.parametrize(
    "uid", ["../bad", "unknown", "UNKNOWN", " ", "", "a" * 33, None]
)
def test_bad_id(store, uid):
    with pytest.raises(ValueError):
        store.add(uid, [A] * 3)
    assert not store.path.exists()


def test_no_partial_write(store):
    store.add("D01", [A] * 3)
    with pytest.raises(ValueError):
        store.add("d01", [B] * 3)
    with pytest.raises(ValueError):
        store.add("D02", [B] * 2)
    with pytest.raises(ValueError):
        store.add("D02", [B * np.nan] * 3)
    assert np.array_equal(store.read()["D01"][0], A)


def test_majority_and_flicker():
    smoother = Smoother()
    labels = ["happy"] * 4 + ["sad", "happy", "sad", "sad", "sad"]
    results = [smoother.update(label, 0.8, t, "D") for t, label in enumerate(labels)]
    assert results[:2] == [None, None]
    assert [r["label"] for r in results[2:]] == ["happy"] * 5 + ["sad"] * 2
    assert smoother.update("sad", 0.91, 9, "B") is None


def test_weak_votes_and_gap():
    smoother = Smoother()
    for i in range(5):
        assert smoother.update("sad", 0.3, i, "D") is None
    assert smoother.update("sad", 0.9, 5, "D") is None
    assert smoother.update("sad", 0.9, 6, "D") is None
    assert smoother.update("sad", 0.9, 12, "D") is None


def test_tune_and_count_failures():
    rows = [("D", (0.17, "D")), ("D", (0.26, "D")), (UNKNOWN, (0.25, "D")), ("D", None)]
    threshold = tune(rows)
    assert threshold == 0.18
    counts = table(rows, threshold)
    assert (
        counts["D", "D"] == counts[UNKNOWN, UNKNOWN] == counts["D", "[unreadable]"] == 1
    )
    assert sum(counts.values()) == 4
    with pytest.raises(ValueError):
        tune(rows[:2])


def test_photos(store):
    with pytest.raises(FaceError):
        decode(b"bad")
    samples = [
        cv2.imencode(".jpg", np.full((32, 32, 3), v, np.uint8))[1].tobytes()
        for v in (1, 2, 3)
    ]
    with pytest.raises(ValueError):
        enroll(FakeModels(), store, "D", [samples[0]] * 3)
    enroll(FakeModels(), store, "D", samples)
    assert set(store.read()) == {"D"}


def feed(
    session, store, t, action="watch", brightness=1, identify=True, expressions=True
):
    image = None if brightness is None else np.full((4, 4, 3), brightness)
    meta = {
        "face": {"identify": identify, "expressions": expressions, "action": action},
        "t": t,
    }
    return session.process(image, meta, FakeModels(), store, 0.4)


def test_live_and_forget(store):
    s = Session()
    assert feed(s, store, 0, "enroll") == [status("first")]
    assert feed(s, store, 500, "enroll") == []
    assert feed(s, store, 1000, "enroll") == [status("second")]
    assert not store.path.exists()
    events = feed(s, store, 2000, "enroll")
    uid = next(iter(store.read()))
    assert events == [presence(uid), status("enrolled")]
    assert feed(s, store, 3000, "enroll") == []
    s = Session()
    assert feed(s, store, 0) == [presence(uid), status("ready")]
    assert feed(s, store, 1000) == [status("ready")]
    assert feed(s, store, 2000) == [
        {"type": "emotion", "label": "happy", "confidence": 0.86, "t": 2000}
    ]
    assert feed(s, store, 3000)[0] == presence(uid)
    assert feed(s, store, 4000, brightness=None) == [presence(None), status("noFace")]
    assert feed(s, store, 5000, brightness=200) == [status("ready")]
    assert feed(Session(), store, 6000, "forget", brightness=None) == [
        status("forgotten")
    ]
    assert feed(Session(), store, 7000)[0] == presence(None)


def test_enroll_resets_on_missing_face_and_refuses_mixed_samples(store):
    s = Session()
    assert feed(s, store, 0, "enroll") == [status("first")]
    assert feed(s, store, 1000, "enroll", None)[-1] == status("noFace")
    assert feed(s, store, 2000, "enroll") == [status("first")]
    assert feed(s, store, 5000, "enroll") == [status("first")]
    assert feed(s, store, 6000, "enroll", 200) == [status("failed")]
    assert not store.read()


def test_permissions(store, monkeypatch):
    def forbidden(*args):
        raise AssertionError("unrequested analysis")

    store.add("D", [A] * 3)
    with monkeypatch.context() as patch:
        patch.setattr(FakeModels, "embedding", forbidden)
        patch.setattr(store, "read", forbidden)
        s = Session()
        for i in range(3):
            events = feed(s, store, i * 1000, identify=False)
            assert len(events) == 1
        assert events[0]["type"] == "emotion"
    monkeypatch.setattr(FakeModels, "expression", forbidden)
    assert feed(Session(), store, 0, expressions=False) == [
        presence("D"),
        status("ready"),
    ]


def test_first_run_creates_gallery_only_after_consent_and_three_samples(store):
    s = Session()
    assert not store.path.parent.parent.exists()
    store.forget()
    assert not store.path.parent.parent.exists()
    for t in (0, 1000):
        feed(s, store, t, "enroll")
        assert not store.path.parent.parent.exists()
    feed(s, store, 2000, "enroll")
    assert list(store.path.parent.iterdir()) == [store.path]
    assert len(store.read()) == 1
