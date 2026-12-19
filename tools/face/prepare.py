"""Download the two Lab 6 models once. No pictures leave the computer."""

import hashlib
import os
import shutil
import tempfile
from pathlib import Path
from urllib.request import urlopen

BASE = "https://github.com/serengil/deepface_models/releases/download/v1.0/"
WEIGHTS = Path(os.getenv("DEEPFACE_HOME", Path.home())) / ".deepface" / "weights"
FILES = {
    "facenet_weights.h5": "90659cc97bfda5999120f95d8e122f4d262cca11715a21e59ba024bcce816d5c",
    "facial_expression_model_weights.h5": "e8e8851d3fa05c001b1c27fd8841dfe08d7f82bb786a53ad8776725b7a1e824c",
}


def check(path, digest):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest() == digest


def prepare(download=False):
    for name, digest in FILES.items():
        path = WEIGHTS / name
        if path.exists():
            if not check(path, digest):
                raise RuntimeError(
                    f"Unexpected weights. Move {path} aside and run prepare.py again."
                )
            continue
        if not download:
            raise RuntimeError(
                "Run python prepare.py with internet access before starting."
            )
        print("Downloading", name, flush=True)
        WEIGHTS.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=WEIGHTS) as folder:
            temp = Path(folder) / name
            with urlopen(BASE + name, timeout=120) as response, temp.open("wb") as f:
                shutil.copyfileobj(response, f)
            if not check(temp, digest):
                raise RuntimeError(f"Download failed verification for {name}.")
            temp.replace(path)


if __name__ == "__main__":
    prepare(download=True)
    print("Both models are ready.")
