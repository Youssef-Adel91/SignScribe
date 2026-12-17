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
| Real webcam picture encoded in Chrome/Edge, real rate on the demo laptop | **needs my camera** | check C-2: `frame_demo.py --seconds 30`, write the summary line and the machine name below |
| Closing the tab stops the frames | **needs my camera** | check C-2 |

### Measured rate on the demo laptop
NOT MEASURED yet. Fill in from `frame_demo.py --seconds 30`: machine name, browser, camera, summary line, date.
