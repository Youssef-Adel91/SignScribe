import type { ContentOp, UserContent } from './model';
import { parseContentOk } from './model';
import { Refused, type Sender } from './store';

type WsLike = {
  readyState: number;
  send(data: string): void;
  close(): void;
  onopen: (() => void) | null;
  onmessage: ((e: { data: unknown }) => void) | null;
  onclose: (() => void) | null;
  onerror: (() => void) | null;
};
type WsCtor = new (url: string) => WsLike;

/** the socket message for one op (src/content/model.ts, server/README.md) */
export function opMessage(id: string, userId: string, op: ContentOp): Record<string, unknown> {
  switch (op.op) {
    case 'add':
    case 'update':
      return { id, type: 'content_put', userId, place: op.place, item: op.item };
    case 'hide':
      return {
        id,
        type: 'content_put',
        userId,
        place: op.place,
        hide: { word: op.word, hidden: op.hidden },
      };
    case 'move':
      return { id, type: 'content_put', userId, place: op.place, move: { key: op.key, to: op.to } };
    case 'delete':
      return { id, type: 'content_delete', userId, place: op.place, itemId: op.id };
  }
}

/**
 * Its own WebSocket to the sentence server, only for the user's words. Reconnects every few seconds after a drop and
 * calls `onOpen` each time, so the store can send what was changed while the server was away.
 */
export class WsContentSender implements Sender {
  private ws: WsLike | null = null;
  private seq = 0;
  private readonly pending = new Map<
    string,
    { ok: (c: UserContent) => void; fail: (e: Error) => void }
  >();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private closed = false;
  private readonly url: string;
  private readonly onOpen: () => void;
  private readonly Ctor: WsCtor;
  private readonly timeoutMs: number;

  constructor(
    url: string,
    onOpen: () => void,
    Ctor: WsCtor = WebSocket as unknown as WsCtor,
    timeoutMs = 3000,
  ) {
    this.url = url;
    this.onOpen = onOpen;
    this.Ctor = Ctor;
    this.timeoutMs = timeoutMs;
    this.connect();
  }

  private connect(): void {
    if (this.closed) return;
    let ws: WsLike;
    try {
      ws = new this.Ctor(this.url);
    } catch {
      this.retry();
      return;
    }
    this.ws = ws;
    ws.onopen = () => this.onOpen();
    ws.onmessage = (e) => {
      const text = String(e.data);
      const ok = parseContentOk(text);
      if (ok) {
        this.pending.get(ok.id)?.ok(ok.content);
        this.pending.delete(ok.id);
        return;
      }
      try {
        const m = JSON.parse(text) as {
          id?: string;
          ok?: boolean;
          error?: string;
          message?: string;
        };
        if (m.id && m.ok === false && this.pending.has(m.id)) {
          const p = this.pending.get(m.id)!;
          this.pending.delete(m.id);
          p.fail(
            m.error === 'bad_request'
              ? new Refused(m.message ?? 'refused')
              : new Error(m.message ?? 'failed'),
          );
        }
      } catch {
        /* not for us */
      }
    };
    ws.onclose = () => {
      for (const p of this.pending.values()) p.fail(new Error('connection closed'));
      this.pending.clear();
      this.retry();
    };
    ws.onerror = () => {};
  }

  private retry(): void {
    if (this.closed || this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.connect();
    }, 3000);
  }

  private request(msg: Record<string, unknown>, id: string): Promise<UserContent> {
    const ws = this.ws;
    if (!ws || ws.readyState !== 1) return Promise.reject(new Error('offline'));
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('timeout'));
      }, this.timeoutMs);
      this.pending.set(id, {
        ok: (c) => {
          clearTimeout(t);
          resolve(c);
        },
        fail: (e) => {
          clearTimeout(t);
          reject(e);
        },
      });
      ws.send(JSON.stringify(msg));
    });
  }

  put(userId: string, op: ContentOp): Promise<UserContent> {
    const id = `c${++this.seq}`;
    return this.request(opMessage(id, userId, op), id);
  }
  list(userId: string): Promise<UserContent> {
    const id = `c${++this.seq}`;
    return this.request({ id, type: 'content_list', userId }, id);
  }
  close(): void {
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    this.ws?.close();
  }
}
