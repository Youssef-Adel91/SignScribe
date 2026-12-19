import type { AlphabetId, WordInfo } from '../src/nlp/protocol.ts';

/**
 * A picture and a short explanation for a finished word, for the Unity AR app (docs/AR.md).
 *
 * 1. Wikipedia's page summary (free, no key): https://<lang>.wikipedia.org/api/rest_v1/page/summary/<Title>
 *    gives a plain-text extract and a thumbnail. English for ASL words, Arabic for ArSL words.
 * 2. If there is no article (or only a disambiguation page), the free dictionary at api.dictionaryapi.dev (English only)
 *    gives a definition, without a picture.
 * 3. Nothing found, the lookup switched off, or no internet: null and a plain note; the AR app still shows the 3D word.
 *
 * Only the word itself is sent to those sites: no user id, no place, no sentence. The word is never logged here.
 * Everything that comes back is untrusted: lengths are cut, text is plain, a picture must be https on upload.wikimedia.org.
 */

export type FetchLike = (
  url: string,
  init: { headers: Record<string, string>; signal: AbortSignal },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export interface WordInfoOptions {
  /** 'wikipedia' = look words up (default), 'off' = never go to the internet */
  mode: 'wikipedia' | 'off';
  timeoutMs: number;
  fetch?: FetchLike;
  /** finished lookups kept in memory, so the same word is not fetched twice */
  cacheSize?: number;
}

export interface WordInfoResult {
  info: WordInfo | null;
  note: string | null;
}

/** Wikimedia asks every client to say who it is */
const USER_AGENT =
  'SignScribe/1.0 (HCI course project; https://github.com/Youssef-Adel91/SignScribe)';
export const MAX_EXPLANATION = 280;
const MAX_TITLE = 60;
const IMAGE_HOST = 'upload.wikimedia.org';

/** One or two sentences, at most MAX_EXPLANATION characters, no markup or control characters. */
export function shortExplanation(text: string): string {
  const clean = text
    .replace(/<[^>]*>/g, '')
    // eslint-disable-next-line no-control-regex -- removing control characters from untrusted text is the point
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const sentences = clean.match(/[^.!?؟]+[.!?؟]+/g) ?? [clean];
  let out = '';
  for (const s of sentences) {
    const next = (out + ' ' + s.trim()).trim();
    if (next.length > MAX_EXPLANATION) break;
    out = next;
    if (out.length > MAX_EXPLANATION * 0.6) break;
  }
  if (!out) out = clean.slice(0, MAX_EXPLANATION - 1).trimEnd() + '…';
  return out;
}

/** Only a https picture on Wikimedia's upload host is passed on; anything else is dropped. */
export function safeImageUrl(v: unknown): string | null {
  if (typeof v !== 'string' || v.length > 600) return null;
  try {
    const u = new URL(v);
    return u.protocol === 'https:' && u.hostname === IMAGE_HOST ? u.href : null;
  } catch {
    return null;
  }
}

function safePageUrl(v: unknown, lang: string): string | null {
  if (typeof v !== 'string' || v.length > 600) return null;
  try {
    const u = new URL(v);
    return u.protocol === 'https:' && u.hostname === `${lang}.wikipedia.org` ? u.href : null;
  } catch {
    return null;
  }
}

/** "doctor" -> "Doctor" (Wikipedia titles start with a capital); Arabic is left as it is */
export const titleOf = (word: string) =>
  word
    .trim()
    .toLowerCase()
    .replace(/^\p{L}/u, (c) => c.toUpperCase())
    .replace(/ /g, '_');

/** The parts of a Wikipedia summary we use, checked. Null = no usable article. */
export function fromWikipedia(raw: unknown, lang: string): WordInfo | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  // a disambiguation page lists meanings instead of explaining one: not an explanation
  if (o.type === 'disambiguation' || o.type === 'no-extract') return null;
  if (typeof o.extract !== 'string' || o.extract.trim().length < 10) return null;
  const title = typeof o.title === 'string' ? o.title.slice(0, MAX_TITLE) : '';
  const thumb = (o.thumbnail ?? o.originalimage) as Record<string, unknown> | undefined;
  const urls = (o.content_urls as Record<string, Record<string, unknown>> | undefined)?.desktop;
  return {
    title,
    explanation: shortExplanation(o.extract),
    imageUrl: safeImageUrl(thumb?.source),
    pageUrl: safePageUrl(urls?.page, lang),
    provider: 'wikipedia',
  };
}

/** The first definition from api.dictionaryapi.dev, checked. Null = none. */
export function fromDictionary(raw: unknown, word: string): WordInfo | null {
  if (!Array.isArray(raw) || !raw.length) return null;
  const entry = raw[0] as Record<string, unknown>;
  const meanings = Array.isArray(entry.meanings) ? entry.meanings : [];
  for (const m of meanings as Record<string, unknown>[]) {
    const defs = Array.isArray(m.definitions) ? (m.definitions as Record<string, unknown>[]) : [];
    const d = defs.find((x) => typeof x.definition === 'string' && x.definition.length > 3);
    if (d) {
      const part = typeof m.partOfSpeech === 'string' ? `${m.partOfSpeech.slice(0, 20)}: ` : '';
      return {
        title: (typeof entry.word === 'string' ? entry.word : word).slice(0, MAX_TITLE),
        explanation: shortExplanation(part + (d.definition as string)),
        imageUrl: null,
        pageUrl: null,
        provider: 'dictionary',
      };
    }
  }
  return null;
}

export class WordInfoService {
  private readonly cache = new Map<string, WordInfoResult>();
  private readonly fetchFn: FetchLike | null;
  private readonly opt: WordInfoOptions;

  // no parameter properties: the server runs under plain Node, which strips types but cannot run those
  constructor(opt: WordInfoOptions) {
    this.opt = opt;
    this.fetchFn =
      opt.fetch ?? (typeof fetch === 'function' ? (fetch as unknown as FetchLike) : null);
  }

  private async getJson(url: string): Promise<unknown | null> {
    if (!this.fetchFn) return null;
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), this.opt.timeoutMs);
    try {
      const res = await this.fetchFn(url, {
        headers: {
          'user-agent': USER_AGENT,
          'api-user-agent': USER_AGENT,
          accept: 'application/json',
        },
        signal: ctl.signal,
      });
      if (!res.ok) return null;
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }

  async lookup(word: string, alphabet: AlphabetId): Promise<WordInfoResult> {
    if (this.opt.mode === 'off')
      return { info: null, note: 'Picture and explanation are switched off (WORD_INFO=off)' };
    const key = `${alphabet}:${word.toLowerCase()}`;
    const hit = this.cache.get(key);
    if (hit) return hit;
    const lang = alphabet === 'arsl' ? 'ar' : 'en';
    let result: WordInfoResult;
    try {
      let info = fromWikipedia(
        await this.getJson(
          `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(titleOf(word))}?redirect=true`,
        ),
        lang,
      );
      if (!info && lang === 'en')
        info = fromDictionary(
          await this.getJson(
            `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word.toLowerCase())}`,
          ),
          word,
        );
      result = info
        ? { info, note: null }
        : { info: null, note: 'No explanation found for this word' };
    } catch {
      // a timeout or no network: do not cache, the next try may work
      return {
        info: null,
        note: 'The picture and explanation could not be fetched (no internet?)',
      };
    }
    this.cache.set(key, result);
    if (this.cache.size > (this.opt.cacheSize ?? 200)) {
      const oldest = this.cache.keys().next().value;
      if (oldest !== undefined) this.cache.delete(oldest);
    }
    return result;
  }
}
