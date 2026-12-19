import type { WordPush, WordRequest } from '../src/nlp/protocol.ts';
import { RateLimiter } from './handler.ts';
import type { WordInfoService } from './wordInfo.ts';

type Send = (push: WordPush) => void;

/**
 * Finished words from the app -> the clients that subscribed to 'word' (the Unity AR app), with a picture and a
 * short explanation looked up once per word (wordInfo.ts). Nothing is stored and the word is never logged: only counts.
 * With no subscriber nothing is looked up, so the app's words do not go to the internet unless an AR app is listening.
 */
export class WordRelay {
  private readonly subscribers = new Set<Send>();
  private readonly limiter: RateLimiter;
  private count = 0;
  private readonly info: WordInfoService;
  private readonly log: (line: string) => void;

  // no parameter properties: the server runs under plain Node, which strips types but cannot run those
  constructor(info: WordInfoService, rateLimit: number, log: (line: string) => void = () => {}) {
    this.info = info;
    this.log = log;
    this.limiter = new RateLimiter(rateLimit);
  }

  /** returns the function that ends the subscription (call it when the socket closes) */
  subscribe(send: Send): () => void {
    this.subscribers.add(send);
    this.log(`word subscriber added (${this.subscribers.size} now)`);
    return () => {
      if (this.subscribers.delete(send))
        this.log(`word subscriber left (${this.subscribers.size} now)`);
    };
  }

  get subscriberCount(): number {
    return this.subscribers.size;
  }

  /**
   * null = over the rate limit. Otherwise how many subscribers will get it. The push itself happens when the lookup
   * is done (`done` resolves then; tests wait for it).
   */
  accept(msg: WordRequest, now = Date.now()): { subscribers: number; done: Promise<void> } | null {
    if (!this.limiter.allow(now)) return null;
    const number = ++this.count; // taken now: lookups finish in any order
    const n = this.subscribers.size;
    if (n === 0) return { subscribers: 0, done: Promise.resolve() };
    const targets = [...this.subscribers];
    const done = this.info.lookup(msg.word, msg.alphabet).then(({ info, note }) => {
      const push: WordPush = {
        type: 'word',
        word: msg.word,
        place: msg.place,
        alphabet: msg.alphabet,
        source: msg.source,
        info,
        note,
      };
      for (const send of targets)
        try {
          send(push);
        } catch {
          /* a socket that just closed */
        }
      this.log(
        `word #${number} sent to ${targets.length} subscriber${targets.length === 1 ? '' : 's'}` +
          (info
            ? ` with ${info.provider} explanation${info.imageUrl ? ' and picture' : ''}`
            : ' without explanation'),
      );
    });
    return { subscribers: n, done };
  }
}
