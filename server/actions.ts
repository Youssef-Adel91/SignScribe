import type { ActionPush, ActionRequest } from '../src/nlp/protocol.ts';
import { RateLimiter } from './handler.ts';

/**
 * Passes actions recognised by another program (the dollarpy client, the card tracker) on to the apps. Nothing is kept
 * and nothing about the person is logged: only counts. Has its own rate limit. An action that reached no app is lost on
 * purpose: a "wave" that arrives seconds late would open the help screen out of the blue.
 */
export class ActionRelay {
  private readonly limiter: RateLimiter;
  private readonly log: (line: string) => void;
  private readonly listeners = new Set<(a: ActionPush) => number | void>();
  private count = 0;
  private rejected = 0;

  constructor(rateLimit: number, log: (line: string) => void = () => {}) {
    this.log = log;
    this.limiter = new RateLimiter(rateLimit);
  }

  subscribe(listener: (a: ActionPush) => number | void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** false = over the action rate limit (not passed on) */
  accept(msg: ActionRequest, now = Date.now()): boolean {
    if (!this.limiter.allow(now)) {
      this.rejected++;
      this.log(`action received but over the action limit (${this.rejected} refused so far)`);
      return false;
    }
    this.count++;
    const push: ActionPush = {
      type: 'action',
      kind: msg.kind,
      name: msg.name,
      score: msg.score,
      source: msg.source,
      demo: msg.demo,
    };
    let sent = 0;
    for (const l of this.listeners) sent += l(push) ?? 0;
    this.log(`action #${this.count} received; sent to ${sent} WebSocket client${sent === 1 ? '' : 's'}`);
    return true;
  }

  get relayed(): number {
    return this.count;
  }
}
