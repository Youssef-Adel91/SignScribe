import { FRAME, type FramePush, type FrameRequest } from '../src/nlp/protocol.ts';
import { RateLimiter } from './handler.ts';

/** something that can take one frame line: a TCP socket wrapped by index.ts, or a fake in the tests */
export interface FrameSubscriber {
  /** returns false when the frame was dropped for this subscriber (its socket is still busy with older data) */
  send(line: string): boolean;
}

/**
 * The frame bridge in the server (docs/FRAME_BRIDGE.md). The browser sends small JPEG pictures over its WebSocket;
 * every TCP client that subscribed to 'frame' gets each picture as one JSON line, at once. Nothing else happens with
 * a picture: it is not kept after it was passed on, not written anywhere and not logged. The log and /health only
 * see counts. A frame that arrives over the rate limit, or while nobody listens, is simply dropped.
 */
export class FrameRelay {
  private readonly subscribers = new Set<FrameSubscriber>();
  private readonly limiter: RateLimiter;
  private readonly log: (line: string) => void;
  /** counts only, for /health and the log */
  received = 0;
  forwarded = 0;
  dropped = 0;
  refused = 0;

  constructor(maxFps: number = FRAME.maxFps, log: (line: string) => void = () => {}) {
    // a one-second window: maxFps frames per second from everyone together
    this.limiter = new RateLimiter(maxFps, 1000);
    this.log = log;
  }

  get subscriberCount(): number {
    return this.subscribers.size;
  }

  subscribe(s: FrameSubscriber): void {
    if (this.subscribers.has(s)) return;
    this.subscribers.add(s);
    this.log(`frame subscriber added (${this.subscribers.size} now)`);
  }

  unsubscribe(s: FrameSubscriber): void {
    if (!this.subscribers.delete(s)) return;
    this.log(`frame subscriber removed (${this.subscribers.size} now)`);
  }

  /** false = over the frame rate limit (refused, not passed on) */
  accept(msg: FrameRequest, now = Date.now()): boolean {
    if (!this.limiter.allow(now)) {
      this.refused++;
      return false;
    }
    this.received++;
    if (this.subscribers.size === 0) return true;
    const push: FramePush = {
      type: 'frame',
      jpegBase64: msg.jpegBase64,
      w: msg.w,
      h: msg.h,
      t: msg.t,
    };
    const line = JSON.stringify(push) + '\n';
    for (const s of this.subscribers) {
      if (s.send(line)) this.forwarded++;
      else this.dropped++;
    }
    // a line about every 100 frames (about a minute at 2 fps): counts only, never the picture
    if (this.received % 100 === 0)
      this.log(
        `frames: ${this.received} received, ${this.forwarded} forwarded, ${this.dropped} dropped (slow subscriber), ${this.refused} over the limit`,
      );
    return true;
  }

  stats() {
    return {
      framesReceived: this.received,
      framesForwarded: this.forwarded,
      framesDropped: this.dropped,
      framesRefused: this.refused,
      frameSubscribers: this.subscribers.size,
    };
  }
}
