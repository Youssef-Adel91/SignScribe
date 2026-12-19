"""One local file for the entire gallery. Updating it never writes raw images."""

import re
import tempfile
from pathlib import Path

import numpy as np

ROOT = Path.home() / ".signscribe" / "faces"


def valid_id(uid):
    return (
        isinstance(uid, str)
        and uid.lower() != "unknown"
        and re.fullmatch(r"[A-Za-z0-9_-]{1,32}", uid) is not None
    )


class Profiles:
    def __init__(self, directory=ROOT):
        self.path = directory / "gallery.embeddings.npz"

    def read(self):
        if not self.path.exists():
            return {}
        with np.load(self.path, allow_pickle=False) as gallery:
            return {key[3:]: gallery[key] for key in gallery.files}

    def add(self, uid, samples):
        if not valid_id(uid):
            raise ValueError(
                "Choose a short ID using letters, digits, hyphens or underscores."
            )
        if not 3 <= len(samples) <= 5:
            raise ValueError("Use 3 to 5 photos.")
        gallery = self.read()
        if uid.lower() in {name.lower() for name in gallery}:
            raise ValueError("ID already enrolled. Choose another ID.")
        vectors = np.stack(samples).astype(np.float32)
        if vectors.shape != (len(samples), 128) or not np.allclose(
            np.linalg.norm(vectors, axis=1), 1, atol=1e-4
        ):
            raise ValueError("Invalid FaceNet samples.")
        gallery[uid] = vectors
        self.path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=self.path.parent) as staging:
            temp = Path(staging) / "new.npz"
            # Prefix user IDs so they cannot collide with np.savez arguments.
            np.savez(temp, **{"id_" + key: value for key, value in gallery.items()})
            temp.replace(self.path)

    def forget(self):
        self.path.unlink(missing_ok=True)
