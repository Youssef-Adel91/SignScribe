# Local face tools

The browser owns the webcam. The [bridge](FRAME_BRIDGE.md) sends a small copy of each shared image to local tools. The Python worker subscribes separately so it only receives images from tabs that requested a face feature.

## First run on Windows

Use 64-bit Python 3.11 and the Node version from the main README. From the project root, create a separate environment for TensorFlow. This avoids changing the dependencies of the other Python tools.

```powershell
npm ci
npm run models
py -3.11 -m venv ..\.venv-face
..\.venv-face\Scripts\python.exe -m pip install -r tools/face/requirements.txt
..\.venv-face\Scripts\python.exe tools/face/prepare.py
```

Preparation needs internet access once. It checks both model files against SHA-256 digests. The worker checks them again on startup. Start one worker only. Keep each of the following commands running in its own terminal.

```powershell
npm run server
npm run dev
..\.venv-face\Scripts\python.exe tools/face/service.py
```

## Data and consent

Use a trusted computer and get permission from everyone in view. Sharing is off at startup. Local TCP clients can receive the unredacted image and send results. Close other camera clients first. The loopback service assumes a trusted local account. The browser, bridge and worker do not write camera images or expression logs to disk.

Only enrollment writes a gallery. It contains short IDs and normalized vectors in `~/.signscribe/faces/gallery.embeddings.npz`, outside the app and the web server. Treat vectors as biometric data. The file is local and unencrypted. Exclude it from backups and cloud sync. The app never sends vectors through the server. Keep source images and evaluation files outside the checkout as well.

To delete the entire local gallery without a camera, run `python tools/face/forget.py --forget` in the face environment and type `FORGET`. This removes the gallery file, including every enrolled ID. It cannot erase separate photos you supplied, backups or unrelated Bluetooth settings.

## Calibration and a separate test

With consent, use 3–5 distinct JPEG or PNG photos from one person per enrollment folder. Give each a short pseudonymous ID. For example, in an activated face environment, run the following for one person.

```powershell
python tools/face/enroll.py D01 ..\private\enroll\D01 --consent
python tools/face/identify.py ..\private\check.jpg
```

Enroll the five team members. Make separate calibration and test folders. Each needs one subfolder per ID plus an `unknown` folder with pictures of people outside the gallery. Include five consenting non-enrolled people, vary the lighting and keep enrollment, calibration and test images disjoint. Prefer different outsiders for the final test. Keep the trial order and counts privately.

```powershell
python tools/face/evaluate.py ..\private\calibration --tune
$cutoff = Read-Host "Enter the cutoff printed by calibration"
python tools/face/evaluate.py ..\private\test --threshold $cutoff
python tools/face/service.py --threshold $cutoff
```

The OpenCV detector in DeepFace locates and aligns one face. FaceNet returns 128 values per crop. For unit vectors, cosine distance is one minus their dot product. The closest enrolled sample wins only below the cutoff. A tie between IDs or a distance at the cutoff counts as unknown. The initial 0.40 is a provisional library default. The calibration script tries 0.01 to 1.00 in steps of 0.01. Among cutoffs with at least one correct identification, it minimizes wrong accepted IDs, maximizes correct matches and then takes the smallest cutoff. Freeze that value before opening the test results. Report the whole table, including unknown and unreadable cases. Do not infer performance from generated tests.

## Automated checks

Run `python -m pytest tools/common tools/face` in the face environment. These tests run without a camera, trained weights or a personal gallery.
