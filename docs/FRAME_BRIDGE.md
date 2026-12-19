# Frame bridge: one webcam shared with the Python services

**Owner:** Person C (Phase IV). **Used by:** Person A (gaze), Person D (face ID, expression), Person C (YOLO cards in Python, if wanted).

On Windows only one program can hold the webcam. The app (browser) owns it. When the person switches **camera sharing**
on, the app sends a small JPEG of the camera picture about twice a second through the sentence server to every Python
service that subscribed. A service therefore never opens the camera itself, and works the same on a video file during
development.

    browser (screen 14: sharing on) --WebSocket :8787, {"type":"frame",...}--> server --TCP :8788, one JSON line--> subscribed Python services
                                                                                 (keeps nothing, logs counts only)

## Privacy rules (checked by tests)
- **Off by default, every time.** The choice is not saved with the settings; a reload starts with sharing off.
- **Visible while on.** A red-dot notice sits in the top-left corner of every screen while sharing is on, and says what
  is happening (connecting, sending, no camera picture, no server). It is announced to screen readers when it changes.
- **Switch off** on screen 14 (point at "Off"); the machine also accepts "off" from any screen (dev panel, tests). Closing
  the tab stops it.
- **Never in the study or collection mode** (`?study=1`, `?collect=1`): the bridge is not even mounted there.
- **Nothing is stored.** The browser encodes a picture, sends it and forgets it. The server passes it on and forgets it:
  no file, no log line with picture bytes (`tests/frame-bridge.test.ts` checks the log and the relay object). `/health`
  and the log show counts only. `frame_source.py` writes nothing (a test checks the folder).
- **Only subscribers get frames.** A frame goes only to TCP clients that sent `subscribe`; other clients get nothing.
- Frames are accepted only from a WebSocket client whose origin is allowed (the app); `subscribe` only over TCP
  (localhost by default).

## Messages (`src/nlp/protocol.ts`, `FRAME`)
| Message | Direction | Fields | Rules |
| --- | --- | --- | --- |
| `frame` | app -> server (WebSocket) | `{id, type:"frame", jpegBase64, w, h, t}` | plain base64 of a JPEG (must start `/9j/`, length a multiple of 4), at most 100 000 characters; `w` 16..640, `h` 16..480; `t` ms ≥ 0 on the sender's clock; no other field. At most `FRAME_MAX_FPS` (default 5, max 10) per second from everyone together: more are refused, never queued. Answer `{id, ok:true, type:"frame"}` |
| `subscribe` | Python -> server (TCP) | `{id, type:"subscribe", topic:"frame", on?}` | `on:false` stops; closing the socket stops too. Answer `{id, ok:true, type:"subscribe", topic, on}` |
| pushed frame | server -> subscriber (TCP) | `{type:"frame", jpegBase64, w, h, t}` | one line per frame, no id. A subscriber whose socket still holds more than about 240 KB unsent is skipped for that frame (counted as dropped) |

Only a `frame` may be longer than the ordinary 4096-character limit (up to 120 000); any other long message is still
refused as too large.

## Using it from Python
```python
import sys; sys.path.insert(0, "tools/common")
from frame_source import frames, frames_with_info

for img in frames("bridge"):          # BGR numpy image (h x w x 3, uint8), live from the app
    ...
for img in frames("clip.mp4"):        # the same code on a video file (development, tests)
    ...
for img, info in frames_with_info("bridge"):   # info.w, info.h, info.t (sender ms), info.index, info.source
    ...
```
`frames("bridge")` waits for the server and reconnects by itself (`reconnect=False` raises instead). A camera index
(`frames(0)`) still works, but only while no browser tab holds the camera.

## Run it
```powershell
npm run server                                  # terminal 1
npm run dev                                     # terminal 2
# browser: http://localhost:5173/?bridge=1&server=ws://localhost:8787   -> go to screen 14, point at "On"
python tools\common\frame_demo.py --seconds 30  # terminal 3: prints size and frames per second, then a summary
```
`?bridge=1` only shows the choice on screen 14; it does not switch sharing on.

## Verified and not verified
| What | Status | Evidence |
| --- | --- | --- |
| Message checks (size, base64, JPEG start, sizes, time, extra fields), long non-frames still refused | **verified here** | `tests/frame-bridge.test.ts` |
| Relay: only subscribers get frames; unsubscribe and socket close remove; rate limit; slow subscriber skipped; nothing logged but counts | **verified here** | `tests/frame-bridge.test.ts` (unit and through the real server with a real TCP subscriber and a real WebSocket) |
| Frames do not use up the ordinary per-connection message limit | **verified here** | same file |
| Browser sender: nothing before start / after stop, every message passes the server check, about 2 a second, no camera / busy socket / too-large picture skipped, reconnects | **verified here** (fake socket, fake encoder) | `tests/frame-bridge-browser.test.ts` |
| Sharing is off at start, switched on only on screen 14, off from anywhere | **verified here** | `tests/frame-bridge-browser.test.ts` |
| `frame_source.py` on a generated video and on a fake server; bad lines refused; nothing written; `frame_demo.py` prints size and rate | **verified here** | `tools/common/test_frame_source.py` (`python -m pytest tools/common`) |
| Real webcam picture encoded in Chrome, real rate on the demo laptop | **verified** (2026-12-19, real camera) | 2.16 frames/s, 320x180, 0 unreadable: "Measured rate" below |
| Closing the tab stops the frames; off after a reload; no image files written; server log shows counts only | **verified** (2026-12-19, real camera, reported by Person C) | rest of check C-2 / C-3; screen recording still to be made for the evidence folder |

### Measured rate on the demo laptop
Measured by Person C on 2026-12-19 with `python tools/common/frame_demo.py --seconds 30` (bridge switched on from screen 14
with the dev panel, `?dev=1&bridge=1&server=ws://localhost:8787#14`, `npm run dev` + `npm run server`):

| | |
| --- | --- |
| Laptop | Lenovo ThinkPad T490 (20N3SGYS00), Intel Core i7-8565U @ 1.80 GHz |
| Windows | Windows 11 26H2 (OS build 26300.10253) |
| Browser | Google Chrome 159.0.8154.113 (64-bit) |
| Camera | Integrated Camera (built-in colour webcam; the laptop also has an IR camera, not used), 1280x720 video |
| Light | ceiling lamp; the app's light value 132 of 255 |
| Result | `summary: 65 frames in 30.1 s = 2.16 frames/s on average; sizes {'320x180': 65}; unreadable lines 0` |

So the real rate on this laptop is about 2 frames per second (one every 500 ms as designed, under the server's limit of
5), every picture is 320x180 (the 1280x720 camera scaled to 320 wide, same shape), and none was lost or unreadable.
One 30-second run on one laptop: it says nothing about other machines or about the delay from camera to service
(not measured: the browser and Python clocks differ).
