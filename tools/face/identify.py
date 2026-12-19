"""FaceNet matching for a BGR image, whether from a file or a camera bridge."""

import os
from argparse import ArgumentParser
from pathlib import Path

import cv2
import numpy as np
from prepare import prepare

# DeepFace 0.0.93's FaceNet cosine starting point. Calibrate before the study.
DEFAULT_THRESHOLD = 0.40
UNKNOWN = "unknown"
os.environ.setdefault("TF_CPP_MIN_LOG_LEVEL", "3")
os.environ.setdefault("TF_NUM_INTRAOP_THREADS", "2")
os.environ.setdefault("TF_NUM_INTEROP_THREADS", "1")


class FaceError(ValueError):
    pass


def decode(data):
    image = (
        cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR) if data else None
    )
    if image is None:
        raise FaceError("Please use a readable JPEG or PNG.")
    height, width = image.shape[:2]
    if max(height, width) > 960:
        scale = 960 / max(height, width)
        image = cv2.resize(
            image, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA
        )
    return image


class Models:
    def __init__(self):
        prepare()
        from deepface import DeepFace

        self.api = DeepFace
        DeepFace.build_model("Facenet")
        DeepFace.build_model("Emotion", task="facial_attribute")

    def crop(self, bgr):
        try:
            faces = self.api.extract_faces(
                bgr, detector_backend="opencv", align=True, normalize_face=False
            )
        except ValueError as exc:
            raise FaceError("No face found. Look toward the camera.") from exc
        if len(faces) != 1:
            raise FaceError("Keep just one face in view.")
        return faces[0]["face"]

    def embedding(self, rgb):
        # With 'skip', represent treats the input as an already extracted RGB face.
        result = self.api.represent(rgb, model_name="Facenet", detector_backend="skip")
        vector = np.asarray(result[0]["embedding"], dtype=np.float32)
        length = np.linalg.norm(vector)
        if not np.isfinite(length) or not length:
            raise FaceError("Try again in brighter light.")
        return vector / length

    def expression(self, rgb):
        # analyze still expects OpenCV's BGR order, even with detection skipped.
        result = self.api.analyze(
            cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR),
            actions=["emotion"],
            detector_backend="skip",
            silent=True,
        )[0]
        label = result["dominant_emotion"]
        return label, float(np.clip(result["emotion"][label] / 100, 0, 1))


def nearest(vector, profiles):
    # All stored rows and the query have unit length, so dot product = cosine.
    distances = [
        (max(0.0, 1 - float(np.max(rows @ vector))), uid)
        for uid, rows in profiles.items()
    ]
    distances.sort()
    if not distances or (len(distances) > 1 and distances[0][0] == distances[1][0]):
        return float("inf"), UNKNOWN
    return distances[0]


def classify(match, threshold):
    distance, uid = match
    return uid if distance < threshold else UNKNOWN


def cutoff(value):
    number = float(value)
    if not 0 < number < 2:
        raise ValueError("Cosine cutoff must be between 0 and 2.")
    return number


if __name__ == "__main__":
    from profiles import Profiles

    parser = ArgumentParser(description="Check a single photo locally.")
    parser.add_argument("photo", type=Path)
    parser.add_argument("--threshold", type=cutoff, default=DEFAULT_THRESHOLD)
    args = parser.parse_args()
    profiles = Profiles().read()
    if not profiles:
        print(UNKNOWN)
    else:
        model = Models()
        try:
            face = model.crop(decode(args.photo.read_bytes()))
            print(classify(nearest(model.embedding(face), profiles), args.threshold))
        except FaceError as error:
            print(UNKNOWN, "-", error)
