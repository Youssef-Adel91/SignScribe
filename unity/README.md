# SignScribe AR (Unity)

Rubric row **Display AR Object (2 pts)**, Person B. When the person **finishes a word** in the SignScribe web app (spelt with
signs and confirmed, a word suggestion answered, or a picture card added), the word appears in this Unity app as a **3D
object**, with **a picture and a short explanation of what it is**:

    web app (browser)  --WebSocket-->  npm run server  --TCP, one JSON line per word-->  Unity (this folder)
                                             |
                                             +-- looks the word up: Wikipedia summary (picture + 2 sentences),
                                                 else dictionaryapi.dev (definition, no picture)

- **3D word:** built-in `TextMesh` drawn in 10 layers, so the letters have a thickness; it pops in, sways gently and floats.
- **Explanation:** one or two sentences on a dark panel under the word, with its source ("Source: Wikipedia · "Physician"").
- **Picture:** Wikipedia's thumbnail beside the word (only `https://upload.wikimedia.org/...` pictures are passed on). When
  Wikipedia has none, or the Unity computer has no internet, the app's own **picture-card icon** is shown instead for the
  16 card words (Doctor, Water, Medicine, Pain, Help, Thank you…; `Assets/SignScribe/Resources/CardIcons`). Other words then
  have no picture. The status line says which one is shown (`picture: Wikipedia`, `card icon` or `none`).
- **Arabic (ArSL) words:** the Arabic Wikipedia is used. Unity's built-in text cannot join Arabic letters, so the word is
  shown in reading order with separate letters; for joined letters add TextMeshPro with an RTL plugin (for example RTLTMPro).

Two ways to show it, both AR (a virtual object on the live camera picture):

| | A. Vuforia image target (as in the lab) | B. Webcam background (no Vuforia) |
| --- | --- | --- |
| Anchored to | a printed picture (the marker) on the desk: the word stands on it and follows it | fixed in front of the camera picture |
| Needs | Vuforia Engine + a free license key + a marker image | nothing extra |
| Use it for | the rubric demo | a quick test, or if Vuforia will not install |

## One webcam, one program

On Windows only one program can use a webcam. The web app already uses the laptop's camera for the signs. Give Unity
**its own camera**: a USB webcam, or a phone used as a webcam (DroidCam, Iriun, Camo…). In Vuforia, choose it under
*Vuforia Configuration > Webcam*; in scene B put part of its name in `WebcamBackground > Device Name Contains` (the names
are printed in the Console when you press Play). A camera that is busy gives "The webcam gives no picture" at the bottom.

## Setup

1. Unity Hub > **Add project from disk** > choose `unity/SignScribeAR`. Unity **2021.3.45f2** (2021.3 LTS with Unity's
   security fix; the lab's 2021.3.5f1 is flagged by Unity Hub as having a security risk, so it is not used). The scripts
   use only APIs that exist across 2021.3; 2022 LTS and Unity 6 should also work. The first open takes a few minutes
   (Unity creates `Library/`, which is git-ignored).
2. Start the server in the repository: `npm run server`. Leave `WORD_INFO` unset to get pictures and explanations
   (needs internet), or `WORD_INFO=off` in `.env` for the 3D word only.
3. Start the web app with the server: `npm run dev`, open `http://localhost:5173/?server=ws://localhost:8787`.

### A. Vuforia (lab steps, from "No Device Attached.docx")
1. developer.vuforia.com: sign in, *Plan & Licenses* > Basic license key; *Target Manager* > add a database (Device) >
   add an image target (a printed picture with **lots of detail and contrast**, about 15 cm wide; a plain logo tracks
   badly) > download the database for Unity.
2. In Unity: import the Vuforia Engine package (Window > Package Manager, or the `.unitypackage` from Vuforia), then
   double-click the downloaded database to import it.
3. Delete the Main Camera. GameObject > Vuforia Engine > **AR Camera**; open *Vuforia Engine Configuration* and paste the
   license key (that file is git-ignored: never commit the key). Choose the Unity webcam (see above).
4. GameObject > Vuforia Engine > **Image Target**, Type *From Database*, your database and image.
5. Select the Image Target in the Hierarchy, then menu **SignScribe > 2. Add word stage under the selected Vuforia
   ImageTarget**. It adds the `SignScribe` object (socket client + status line) and the word stage on the marker.
   `WordStage > Size` is the word's height: about a third of the marker width you typed in the Target Manager (0.05 for a width of 0.15). Change it if the word looks too big or small.
6. Save the scene, press **Play**, show the marker to Unity's camera.

### B. Webcam scene
Menu **SignScribe > 1. Build webcam scene (no Vuforia)** > it saves `Assets/Scenes/SignScribeAR_Webcam.unity` > Play.

## Try it

- The line at the bottom says `connected, waiting for a finished word`. If it says `no server at 127.0.0.1:8788`, start
  `npm run server` (Unity retries by itself).
- In the web app, spell a word and confirm it (space or thumbs up), or add a picture card. The word appears in Unity.
- Without the web app: Play, then **SignScribe > 3. Show a test word**. It shows "DOCTOR" with a test explanation and
  says TEST in the title: use it only to check the layout, never as the demo.

## Settings (Inspector)

| Component | Field | What |
| --- | --- | --- |
| SignScribeClient | Host, Port | the computer running `npm run server` and its TCP port (`TCP_PORT`, 8788) |
| WordStage | Size, Lift | scale of the whole display and its height above the anchor |
| WordStage | Show Card Words | also show words from picture cards, not only spelt words |
| WordStage | Show Explanation | off = only the 3D word and its picture, no explanation panel |
| WordStage | Card Icon Fallback | the app's card icon when Wikipedia has no picture or there is no internet |
| WordStage | Sway Degrees | how far it turns left and right (0 = still) |
| WebcamBackground | Device Name Contains, Mirror | which webcam, and mirror it like the web app |

Unity on another computer than the server (a phone build): the server listens on 127.0.0.1 only. Set `HOST` in `.env` to
the laptop's address and `SignScribeClient > Host` to the same; the TCP socket has **no password**, so do this only on a
network you trust and never while `ANTHROPIC_API_KEY` is set (server/README.md).

Building a stand-alone player (not needed for the demo in the editor): add `Unlit/Texture` and `Unlit/Transparent` to
*Project Settings > Graphics > Always Included Shaders*, because the scripts find them by name at run time.

With Vuforia, a word that arrives while the marker is not in view is drawn where the marker was last seen; show the marker
again and it follows it.

## Files

| File | What |
| --- | --- |
| `Assets/SignScribe/Scripts/SignScribeClient.cs` | TCP client on a reader thread (Lab 4: sockets and threads); subscribes to `word`, reconnects |
| `Assets/SignScribe/Scripts/WordStage.cs` | builds the 3D word, explanation panel and picture; pop-in and sway |
| `Assets/SignScribe/Scripts/Word3D.cs` | layered 3D text with the built-in font |
| `Assets/SignScribe/Scripts/WebcamBackground.cs` | live webcam picture behind the word (scene B) |
| `Assets/SignScribe/Scripts/StatusLabel.cs` | the status line at the bottom |
| `Assets/SignScribe/Scripts/WordMessage.cs`, `WordText.cs` | the message fields; text helpers with no Unity dependency |
| `Assets/SignScribe/Editor/SignScribeMenu.cs` | the **SignScribe** menu |
| `Assets/SignScribe/Resources/CardIcons/*.png` | the app's card icons, drawn from `src/ui/iconData.ts` by `npm run unity:icons` (run it again if the icons or card words change) |
| `../tests/WordTextTests.cs`, `../tests/UnityStubs.cs` | checks run without Unity by `npm run unity:check` |

## What is checked, and what is not

| Check | Status |
| --- | --- |
| Server: word and subscribe messages, Wikipedia/dictionary parsing, picture-host check, timeout, cache, nothing looked up without a subscriber | **verified here** (`tests/word-relay.test.ts`, fake Wikipedia; the real sites were not reachable from the build machine) |
| App: each finished word sent once, none lost while connecting | **verified here** (`tests/word-sender.test.ts`, and `npm run e2e:words`: built app in Chromium -> real server -> TCP subscriber) |
| C# helpers (wrapping, Arabic order, line splitting, retry) | **verified here** (`npm run unity:check`, run with Mono) |
| All Unity scripts compile | **only against a stand-in of the Unity API** (`unity/tests/UnityStubs.cs`). **Not opened in Unity yet**: no Unity editor in the build environment. Open it, fix anything the Console shows, and record the result |
| The word in 3D on a Vuforia marker, a real picture from Wikipedia | **needs your machine**: not run yet. Keep a 30 to 60 s recording as evidence |
