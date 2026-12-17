import { FRAME } from '../nlp/protocol';

/**
 * Frame bridge, browser side (docs/FRAME_BRIDGE.md). The app owns the only webcam; when the person switches
 * sharing on (screen 14), this sends a small JPEG of the same video about twice a second to the sentence server,
 * which passes it on to the Python services that subscribed. It keeps no picture: each one is encoded, sent and
 * forgotten. It has its own WebSocket, so it never delays the sentence or context messages.
 */
export const BRIDGE = {
  /** one picture every this many ms (about 2 per second) */
  intervalMs: 500,
  /** the picture is scaled to this width; the height keeps the camera's shape */
  width: 320,
  /** JPEG quality 0..1 */
  quality: 0.6,
  /** a picture is not sent while the socket still holds more than this many bytes (a slow link drops, never queues) */
  maxBuffered: FRAME.maxMessage,
} as const;

export type BridgeStatus = 'off' | 'connecting' | 'sending' | 'no-camera' | 'no-server';

export interface BridgeState {
  status: BridgeStatus;
  /** pictures sent since sharing was switched on */
  sent: number;
  /** pictures skipped (no camera picture yet, socket busy, picture too large) */
  skipped: number;
}

/** turns the current camera picture into a base64 JPEG of the given width, or null when there is no picture */
export type Encoder = (
  video: HTMLVideoElement,
  width: number,
  quality: number,
) => { jpegBase64: string; w: number; h: number } | null;

type WsLike = {
  readyState: number;
  bufferedAmount: number;
  send(data: string): void;
  close(): void;
  onopen: (() => void) | null;
  onclose: (() => void) | null;
  onerror: (() => void) | null;
  onmessage: ((e: { data: unknown }) => void) | null;
};
type WsCtor = new (url: string) => WsLike;
const OPEN = 1;

/** the size a picture is sent at: `width` wide, same shape as the camera, even numbers, inside the protocol limits */
export function frameSize(videoW: number, videoH: number, width: number = BRIDGE.width) {
  if (videoW <= 0 || videoH <= 0) return null;
  const w = Math.min(width, FRAME.maxWidth, videoW);
  let h = Math.round((w * videoH) / videoW / 2) * 2;
  h = Math.max(FRAME.minSide, Math.min(FRAME.maxHeight, h));
  return { w: Math.round(w / 2) * 2, h };
}

/** the browser's encoder: draws the video on a small canvas and takes a JPEG from it */
export function canvasEncoder(): Encoder {
  let canvas: HTMLCanvasElement | null = null;
  return (video, width, quality) => {
    if (video.readyState < 2) return null;
    const size = frameSize(video.videoWidth, video.videoHeight, width);
    if (!size) return null;
    canvas ??= document.createElement('canvas');
    canvas.width = size.w;
    canvas.height = size.h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, size.w, size.h);
    const url = canvas.toDataURL('image/jpeg', quality);
    const comma = url.indexOf(',');
    if (!url.startsWith('data:image/jpeg') || comma < 0) return null;
    return { jpegBase64: url.slice(comma + 1), ...size };
  };
}

export class FrameBridge {
  private ws: WsLike | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private stopped = true;
  private n = 0;
  state: BridgeState = { status: 'off', sent: 0, skipped: 0 };

  constructor(
    private readonly url: string,
    private readonly getVideo: () => HTMLVideoElement | null,
    private readonly onState: (s: BridgeState) => void = () => {},
    private readonly encode: Encoder = canvasEncoder(),
    private readonly Ctor: WsCtor = WebSocket as unknown as WsCtor,
    private readonly now: () => number = () => performance.now(),
    private readonly intervalMs: number = BRIDGE.intervalMs,
  ) {}

  private set(patch: Partial<BridgeState>): void {
    this.state = { ...this.state, ...patch };
    this.onState(this.state);
  }

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.set({ status: 'connecting', sent: 0, skipped: 0 });
    this.connect();
    this.timer = setInterval(() => this.tick(), this.intervalMs);
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    if (this.retry) clearTimeout(this.retry);
    this.timer = null;
    this.retry = null;
    const ws = this.ws;
    this.ws = null;
    ws?.close();
    this.set({ status: 'off' });
  }

  private connect(): void {
    if (this.stopped) return;
    let ws: WsLike;
    try {
      ws = new this.Ctor(this.url);
    } catch {
      this.lost();
      return;
    }
    this.ws = ws;
    ws.onopen = () => {
      if (this.ws === ws) this.set({ status: 'sending' });
    };
    ws.onmessage = () => {}; // acknowledgements are not needed
    const drop = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.lost();
    };
    ws.onclose = drop;
    ws.onerror = drop;
  }

  private lost(): void {
    if (this.stopped) return;
    this.set({ status: 'no-server' });
    this.retry = setTimeout(() => this.connect(), 2000);
  }

  /** one step of the timer: encode the current picture and send it, or count why it was skipped */
  tick(): void {
    const ws = this.ws;
    if (this.stopped || !ws || ws.readyState !== OPEN) return;
    if (ws.bufferedAmount > BRIDGE.maxBuffered) {
      this.set({ skipped: this.state.skipped + 1 });
      return;
    }
    const video = this.getVideo();
    const pic = video ? this.encode(video, BRIDGE.width, BRIDGE.quality) : null;
    if (!pic) {
      this.set({ status: 'no-camera', skipped: this.state.skipped + 1 });
      return;
    }
    if (pic.jpegBase64.length > FRAME.maxBase64) {
      this.set({ skipped: this.state.skipped + 1 });
      return;
    }
    this.n++;
    ws.send(
      JSON.stringify({
        id: `fr${this.n}`,
        type: 'frame',
        jpegBase64: pic.jpegBase64,
        w: pic.w,
        h: pic.h,
        t: Math.max(0, Math.round(this.now())),
      }),
    );
    this.set({ status: 'sending', sent: this.state.sent + 1 });
  }
}
