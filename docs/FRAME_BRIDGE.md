# One webcam for SignScribe and local Python tools

Start `npm run server` and `npm run dev` in separate terminals. Open http://localhost:5173. On screen 14 choose **Camera tools**, read the notice and point at **Share locally**. This sends a copy of the existing video to local subscribers. Thumbs down returns to comfort settings. Hold on **Stop sharing** in the top bar on any screen to switch off. Hiding the tab, finishing the session and reloading also turn sharing off. The option is unavailable in study and collection modes.

Only enable this on a trusted computer with permission from everyone in view. Any local process can subscribe to the loopback TCP server. The server retains no frame history and never writes pictures to logs or disk. Subscribers receive the raw camera view, so use only trusted clients. Stop any you no longer need.

## Python client

Run the following from the project root in an environment with NumPy and OpenCV, for example the one used by tools/dollarpy. Each array is a BGR image. Pass a local video file to test offline. Run just one publishing browser at a time for a tracking session.

```python
from tools.common.frame_source import frames

for image in frames():
    print(image.shape)  # (240, 320, 3)
    break
```

`frames("path/to/clip.mp4")` reads a file at its original resolution to EOF. A camera index is refused. The live reader reconnects after a server restart. A program doing slow inference should drop old frames and use the newest one.

## Transport

- The browser targets one image every 500 ms using an unmirrored, letterboxed view of its existing camera. For a 16 by 9 source, the picture fills 320 by 180 pixels with 30 black pixels above and below. Account for this and the mirrored display when drawing detection boxes.
- The browser connects to `ws://127.0.0.1:8787/frames`. A local sentence URL can change the port. Both the page and the host must be loopback addresses. An explicit allowed origin is required. The normal sentence socket keeps its 4096-byte limit.
- Each frame contains type frame, a random 32-hex stream id, jpegBase64, w, h and t (Unix milliseconds). The frame limit is 96 KiB. The reply reports the number of subscribers sent this frame. Slow sockets can miss frames.
- A Python client sends `{"type":"subscribe","topic":"frame","id":"camera"}` on a dedicated TCP connection to 127.0.0.1 port 8788. After the acknowledgement it receives newline-delimited frames until it disconnects. New clients receive only future frames.

## Checks

Run `python -m pytest tools/common` and `npm test -- tests/frame-bridge.test.ts tests/frame-settings.test.ts`. These cover generated pixels, split TCP reads, origins, limits, opt-in, routing and reset. Check throughput on the actual demo laptop before reporting a measured frame rate.
