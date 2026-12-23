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

## Using the camera controls

Open http://localhost:5173 (or http://localhost:4173 for preview). With accounts on, face recognition, expressions and calm offers start by themselves at log in and the switches below are not shown (docs/ACCOUNT.md). Without accounts, open **Camera tools** from **Make it comfortable** during setup. Choose **Share locally** to enable the bridge. Lower your pointing hand between choices. Sharing alone sends no frames to the face worker. “No subscribers” is normal until a tool is selected. You can enable a different local subscriber, such as an object detector, independently.

1. Choose **Enroll my face** and read the prompt. **Cancel** leaves the gallery alone. After **I agree**, face the camera alone. Three consistent samples create a short random ID and turn on Face ID. If a sample fails, improve the light and try again. With an existing gallery just choose **Face ID**.
2. A suggestion appears at the top of the screen. **That’s me** confirms it for this session during setup. **Not me** clears the choice and suppresses that suggestion. **Ignore face** switches off identification until you turn it back on. A new guess while spelling never changes the message or applies settings.
3. **Expressions** enables the optional estimate. **Show guess** hides or shows the label here and in the developer panel. Turning it off hides the estimate but leaves analysis running. Turn off **Expressions** to stop processing expressions and clear calm offers. **Calm offers** is a separate opt-in.
4. Choose **Back to welcome** and raise an open hand to start, or **Back to comfort** if you entered from settings. **Stop sharing** is available in the header. Changing tabs, finishing a session or reloading resets sharing and all face choices. Before handing the laptop to another person, stop sharing.
5. For permanent removal choose **Forget all faces** and then **Delete all**. This affects every person in the gallery. Wait for the deletion message before closing the app. If the camera or worker is unavailable, use the deletion command above. No app can undo a deletion that the worker already processed.

For Bluetooth and face together, use the local server link in the main README. Bluetooth can load saved preferences because the owner paired a device with an ID. A face match can be wrong, so it remains a separate suggestion. Conflicting IDs prompt the signer to check the device and block face confirmation. Ignore the Bluetooth detection during setup to proceed with a different face ID. A confirmed face never writes to a Bluetooth profile or the browser’s global settings.

## What can trigger a calm offer

The expression model estimates a visible expression. Someone concentrating on a difficult letter might frown. The estimate cannot tell us how the person feels, and the feature has no medical or diagnostic purpose.

The worker aims for one observation per second per consenting stream. It calls only the requested models after detecting a single face. A guess needs at least three votes among the five latest readings. A score below 0.55 contributes no vote. The result carries the average score of the winning votes. A missing face, a change of recognized ID or a gap over 2.5 seconds clears the voting history. The model labels are neutral, happy, sad, angry, fear, surprise and disgust.

During spelling, at least six continuous seconds of sad, angry or fear guesses can trigger an offer only if the person lost hand tracking or had a letter rejected during that period and within the last eight seconds. A gap over 2.5 seconds breaks continuity. The app waits until a hold or overlay ends. It explains the guess and offers **Try it** or **Dismiss**. These thresholds are design choices pending a user test.

With calm mode on, Space and Delete become large pointing targets. Pointing takes 1.6 seconds, static letter confirmation takes half a second longer than the current model setting, and only the leading letter appears. The original gestures still work. **Undo calm mode** restores the normal view. A dismissal prevents another offer until eight seconds of other estimates. The same recovery period ends active mode between holds. Leaving spelling clears the rule’s timers. Manual comfort settings stay intact.

## Implementation and limits

Lab 6 introduces OpenCV face detection, comparing encodings with known examples, and DeepFace expression estimates. Here the two tasks share a single aligned crop. The live loop lives in `service.py`. Matching is in `identify.py`, voting in `emotion.py` and gallery access in `profiles.py`. Each feature change opens a fresh, randomly named channel. Face events return only to the requesting tab. Only matching changes and periodic reminders send a presence event. The server discards replies to a closed channel.

The gallery is a convenience feature. A photograph can fool this system. Never use it to secure an account. Small faces, shadows, glasses, camera position and masks may affect results. Test under different conditions and document any observed disparities, including across skin tones, without drawing general conclusions from a small sample. Unrecognized people share the unknown state. Stop sharing between sessions. A delayed or missing reply can interrupt enrollment. Wait for the worker’s ready message and keep other heavy camera applications closed.

Study and collection modes keep the bridge off. The live evaluation needs consent and the designated team study build. No identification accuracy, usability improvement or real-camera timing has been established here.

## Evidence checklist

- Test each of five enrolled people ten times. Log correct, wrong, unknown and unreadable outcomes with the lighting. Keep failed attempts. Keep the five outsiders in the separate unknown group.
- Ask each team member to act five agreed expressions. Count the predictions for each prompted label, including missing readings. Acted expressions can be easier to classify than natural ones. They cannot validate a person’s internal feelings.
- With permission, record a mistaken suggestion and correction, and an offer followed by dismissal or undo. Use the real camera for the team demonstration. Keep recordings on the private team drive only.
- Check the local folder before and after deletion, then test that an old sample now yields unknown. Recheck `npm run verify` on the merged build. Submit counts and conditions, never raw pictures, vectors or a stream of expression readings.
