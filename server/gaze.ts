import type { GazePush, GazeRequest } from '../src/nlp/protocol.ts';
import { RateLimiter } from './handler.ts';

/**
 * Passes gaze estimates from another program (tools/gaze/run_gaze.py) on to the apps. Nothing is kept, nothing about the
 * person is logged (only counts, every 100). Its own rate limit: about 15 estimates a second is the normal pace.
 */
export class GazeRelay {
  private readonly limiter: RateLimiter;
  private readonly log: (line: string) => void;
  private readonly listeners = new Set<(g: GazePush) => number | void>();
  private count = 0;
  private rejected = 0;

  constructor(rateLimit: number, log: (line: string) => void = () => {}) {
    this.log = log;
    this.limiter = new RateLimiter(rateLimit);
  }

  subscribe(listener: (g: GazePush) => number | void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** false = over the gaze rate limit (not passed on) */
  accept(msg: GazeRequest, now = Date.now()): boolean {
    if (!this.limiter.allow(now)) {
      if (++this.rejected % 100 === 1) this.log(`gaze over the limit (${this.rejected} refused so far)`);
      return false;
    }
    this.count++;
    const push: GazePush = { type: 'gaze', x: msg.x, y: msg.y, source: msg.source, demo: msg.demo };
    let sent = 0;
    for (const l of this.listeners) sent += l(push) ?? 0;
    if (this.count % 100 === 1) this.log(`gaze #${this.count} received; sent to ${sent} WebSocket client${sent === 1 ? '' : 's'}`);
    return true;
  }

  get relayed(): number {
    return this.count;
  }
}
