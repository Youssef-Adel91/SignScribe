"""Enroll one consenting person from 3–5 local photos."""

from argparse import ArgumentParser
from pathlib import Path

from identify import Models, decode
from profiles import Profiles


def photos(folder):
    return sorted(
        path
        for path in folder.iterdir()
        if path.is_file() and path.suffix.lower() in {".jpg", ".jpeg", ".png"}
    )


def enroll(models, store, uid, images):
    if not 3 <= len(images) <= 5:
        raise ValueError("Use 3 to 5 photos of the same person.")
    if len(set(images)) != len(images):
        raise ValueError("Use different photos for each sample.")
    samples = []
    for index, data in enumerate(images, 1):
        try:
            samples.append(models.embedding(models.crop(decode(data))))
        except ValueError as exc:
            raise ValueError(f"Photo {index}. {exc}") from exc
    store.add(uid, samples)


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("user_id")
    parser.add_argument("folder", type=Path)
    parser.add_argument(
        "--consent",
        required=True,
        action="store_true",
        help="The person agreed to store their face vectors locally.",
    )
    args = parser.parse_args()
    files = photos(args.folder)
    if not 3 <= len(files) <= 5:
        parser.error("Put 3 to 5 photos in this folder.")
    try:
        enroll(
            Models(), Profiles(), args.user_id, [path.read_bytes() for path in files]
        )
    except ValueError as error:
        parser.error(str(error))
    print("Enrolled locally.")
