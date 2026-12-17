import { parseRequest, LIMITS, type ServerMessage } from '../src/nlp/protocol.ts';
import { CONTENT_MSG_TYPES, parseContentRequest, type ContentOk } from '../src/content/model.ts';
import type { ContentStore } from './store/contentStore.ts';
import type { LetterRelay } from './letters.ts';
import type { PresenceStore } from './presence.ts';
import type { SentenceService } from './sentences.ts';

/** a fixed window rate limiter, one per connection */
export class RateLimiter {
  private readonly max: number;
  private readonly windowMs: number;
  private start = 0;
  private count = 0;
  constructor(max: number, windowMs = 10_000) {
    this.max = max;
    this.windowMs = windowMs;
  }
  allow(now: number): boolean {
    if (now - this.start >= this.windowMs) {
      this.start = now;
      this.count = 0;
    }
    this.count++;
    return this.count <= this.max;
  }
}

export interface Limiter {
  allow(now: number): boolean;
}

/** A message is allowed only when every limiter allows it; all of them are counted (no short-circuit). */
export function both(a: Limiter, b: Limiter): Limiter {
  return {
    allow(now) {
      const x = a.allow(now);
      const y = b.allow(now);
      return x && y;
    },
  };
}

/** One message in, one message out. The same function serves WebSocket frames and TCP lines. */
export async function handleMessage(
  text: string,
  service: SentenceService,
  limiter: Limiter,
  now = Date.now(),
  extras: { presence?: PresenceStore; letters?: LetterRelay; content?: ContentStore } = {},
): Promise<ServerMessage | ContentOk> {
  const content = contentMessage(text);
  if (content) {
    if (!limiter.allow(now))
      return {
        id: content.id,
        ok: false,
        error: 'rate_limited',
        message: 'too many requests, slow down',
      };
    if (!content.parsed.ok)
      return { id: content.id, ok: false, error: 'bad_request', message: content.parsed.message };
    if (!extras.content)
      return { id: content.id, ok: false, error: 'bad_request', message: 'content is not enabled' };
    const m = content.parsed.msg;
    if (m.op === null)
      return {
        id: m.id,
        ok: true,
        type: 'content',
        userId: m.userId,
        content: extras.content.get(m.userId),
      };
    try {
      const r = extras.content.apply(m.userId, m.op);
      if (!r.ok) return { id: m.id, ok: false, error: 'bad_request', message: r.message };
      return { id: m.id, ok: true, type: 'content', userId: m.userId, content: r.content };
    } catch {
      return {
        id: m.id,
        ok: false,
        error: 'server_error',
        message: 'the words could not be saved',
      };
    }
  }
  const parsed = parseRequest(text);
  const id = parsed.ok ? parsed.msg.id : parsed.id;
  // every message counts, also the bad ones: garbage must not be a free way to keep the server busy
  if (!limiter.allow(now))
    return { id, ok: false, error: 'rate_limited', message: 'too many requests, slow down' };
  if (!parsed.ok) {
    const tooBig = parsed.message === 'message too large';
    return {
      id: parsed.id,
      ok: false,
      error: tooBig ? 'too_large' : 'bad_request',
      message: parsed.message,
    };
  }
  const msg = parsed.msg;
  if (msg.type === 'ping') return { id: msg.id, ok: true, type: 'pong' };
  if (msg.type === 'letter') {
    if (!extras.letters)
      return { id: msg.id, ok: false, error: 'bad_request', message: 'letters are not enabled' };
    if (!extras.letters.accept(msg, now))
      return {
        id: msg.id,
        ok: false,
        error: 'rate_limited',
        message: 'too many letters, slow down',
      };
    return { id: msg.id, ok: true, type: 'letter' };
  }
  if (msg.type === 'presence') {
    if (!extras.presence)
      return { id: msg.id, ok: false, error: 'bad_request', message: 'presence is not enabled' };
    if (!extras.presence.accept(msg, now))
      return {
        id: msg.id,
        ok: false,
        error: 'rate_limited',
        message: 'too many presence messages, slow down',
      };
    return { id: msg.id, ok: true, type: 'presence' };
  }
  try {
    return await service.suggest(msg);
  } catch {
    return {
      id: msg.id,
      ok: false,
      error: 'server_error',
      message: 'the server could not make a sentence',
    };
  }
}

/** content_list / content_put / content_delete (src/content/model.ts); null for any other message */
function contentMessage(text: string) {
  if (text.length > LIMITS.maxMessage) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  if (!(CONTENT_MSG_TYPES as readonly unknown[]).includes(o.type)) return null;
  const id = typeof o.id === 'string' && o.id.length <= 64 ? o.id : '';
  if (!id)
    return {
      id: '',
      parsed: {
        ok: false as const,
        id: '',
        message: "'id' must be a string of at most 64 characters",
      },
    };
  return { id, parsed: parseContentRequest(o, id) };
}
