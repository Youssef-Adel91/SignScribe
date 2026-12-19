import { LIMITS, parseRequest, type AlphabetId, type PlaceName, type WordSource } from './protocol';

/**
 * The words that became finished between two snapshots of the message: the new words at the end, when the earlier ones
 * are unchanged. A word taken away (delete) or a message cleared gives nothing. Pure, so it is tested on its own.
 */
export function newlyFinished(before: readonly string[], after: readonly string[]): string[] {
  if (after.length <= before.length) return [];
  for (let i = 0; i < before.length; i++) if (before[i] !== after[i]) return [];
  return after.slice(before.length);
}

type WsLike = {
  readyState: number;
  send(data: string): void;
  close(): void;
  onopen: (() => void) | null;
  onclose: (() => void) | null;
  onerror: (() => void) | null;
  onmessage: ((e: { data: unknown }) => void) | null;
};
type WsCtor = new (url: string) => WsLike;
const OPEN = 1;

/**
 * Sends each finished word to the sentence server, which passes it (with a picture and an explanation) to the Unity AR
 * app (docs/AR.md). Its own WebSocket, so a slow sentence request never holds a word back. While not connected the last
 * words of one message wait (at most `queueMax`); older ones are dropped, never piled up. Answers are not needed and are ignored.
 */
export class WordSender {
  private ws: WsLike | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private closed = false;
  private pause: number;
  private queue: string[] = [];
  private n = 0;
  private readonly url: string;
  private readonly Ctor: WsCtor;
  private readonly minPauseMs: number;
  private readonly maxPauseMs: number;
  private readonly queueMax: number;

  constructor(
    url: string,
    Ctor: WsCtor = WebSocket as unknown as WsCtor,
    minPauseMs = 1000,
    maxPauseMs = 15000,
    // a message has at most LIMITS.maxWords words: all of them wait while the socket opens (a browser test dropped the
    // first word when only 3 waited and a message of 4 picture cards came before the connection)
    queueMax = LIMITS.maxWords,
  ) {
    this.url = url;
    this.Ctor = Ctor;
    this.minPauseMs = minPauseMs;
    this.maxPauseMs = maxPauseMs;
    this.queueMax = queueMax;
    this.pause = minPauseMs;
    this.connect();
  }

  /** false = the word is not one the server would accept (it is not sent) */
  send(word: string, place: PlaceName, alphabet: AlphabetId, source: WordSource): boolean {
    const msg = JSON.stringify({
      id: `w${++this.n}`,
      type: 'word',
      word,
      place,
      alphabet,
      source,
    });
    if (!parseRequest(msg).ok) return false;
    if (this.ws && this.ws.readyState === OPEN) this.ws.send(msg);
    else {
      this.queue.push(msg);
      if (this.queue.length > this.queueMax) this.queue.shift();
    }
    return true;
  }

  private connect(): void {
    if (this.closed) return;
    let ws: WsLike;
    try {
      ws = new this.Ctor(this.url);
    } catch {
      this.lost();
      return;
    }
    this.ws = ws;
    ws.onopen = () => {
      this.pause = this.minPauseMs;
      const q = this.queue;
      this.queue = [];
      for (const m of q) ws.send(m);
    };
    ws.onmessage = null;
    const drop = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.lost();
    };
    ws.onclose = drop;
    ws.onerror = drop;
  }

  private lost(): void {
    if (this.closed) return;
    this.timer = setTimeout(() => this.connect(), this.pause);
    this.pause = Math.min(this.maxPauseMs, this.pause * 2);
  }

  close(): void {
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    const ws = this.ws;
    this.ws = null;
    ws?.close();
  }
}
