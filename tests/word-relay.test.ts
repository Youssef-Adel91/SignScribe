// @vitest-environment node
import net from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { parseRequest, type WordPush, type WordRequest } from '../src/nlp/protocol';
import { loadConfig } from '../server/config';
import { start, type Running } from '../server/index';
import {
  MAX_EXPLANATION,
  WordInfoService,
  fromDictionary,
  fromWikipedia,
  safeImageUrl,
  shortExplanation,
  titleOf,
  type FetchLike,
} from '../server/wordInfo';
import { WordRelay } from '../server/words';

/**
 * Finished word -> server -> Unity AR app (docs/AR.md). The internet is never used here: Wikipedia and the dictionary are
 * replaced by a fake fetch with answers shaped like theirs. That proves the checks and the chain, not what the sites say.
 */

const WIKI_DOCTOR = {
  type: 'standard',
  title: 'Physician',
  extract:
    'A physician, medical practitioner, medical doctor, or simply doctor, is a health professional who practices medicine. Physicians may focus on certain disease categories. A third sentence that is long enough to be cut off from the short explanation shown in the AR scene.',
  thumbnail: {
    source: 'https://upload.wikimedia.org/wikipedia/commons/thumb/doctor.jpg/320px-doctor.jpg',
  },
  content_urls: { desktop: { page: 'https://en.wikipedia.org/wiki/Physician' } },
};
const DICT_HELO = [
  {
    word: 'hello',
    meanings: [{ partOfSpeech: 'interjection', definitions: [{ definition: 'A greeting.' }] }],
  },
];

type Answer = { status: number; body?: unknown } | 'network-error' | 'hang';
function fakeFetch(answers: Record<string, Answer>) {
  const calls: string[] = [];
  const fn: FetchLike = (url, init) => {
    calls.push(url);
    const key = Object.keys(answers).find((k) => url.includes(k));
    const a = key ? answers[key] : { status: 404 };
    if (a === 'network-error') return Promise.reject(new TypeError('fetch failed'));
    if (a === 'hang')
      return new Promise((_, reject) =>
        init.signal.addEventListener('abort', () => reject(new Error('aborted'))),
      );
    return Promise.resolve({ ok: a.status < 400, status: a.status, json: async () => a.body });
  };
  return { fn, calls };
}

const word = (over: Partial<WordRequest> = {}): WordRequest => ({
  id: 'w1',
  type: 'word',
  word: 'DOCTOR',
  place: 'Clinic',
  alphabet: 'asl',
  source: 'spell',
  ...over,
});

describe('word and subscribe messages', () => {
  const parse = (o: Record<string, unknown>) => parseRequest(JSON.stringify(o));
  it('accepts a finished English or Arabic word', () => {
    const p = parse({ id: 'a', type: 'word', word: ' doctor ', place: 'Clinic' });
    expect(p).toEqual({
      ok: true,
      msg: {
        id: 'a',
        type: 'word',
        word: 'doctor',
        place: 'Clinic',
        alphabet: 'asl',
        source: 'spell',
      },
    });
    const ar = parse({
      id: 'b',
      type: 'word',
      word: 'طبيب',
      place: 'Clinic',
      alphabet: 'arsl',
      source: 'card',
    });
    expect(ar.ok && ar.msg.type === 'word' && ar.msg.word).toBe('طبيب');
  });
  it.each([
    [{ word: '' }, 'letters only'],
    [{ word: 'drop table;' }, 'letters only'],
    [{ word: 'x'.repeat(31) }, 'at most 30'],
    [{ word: 'طبيب' }, 'letters only'], // Arabic needs alphabet arsl
    [{ place: 'Mars' }, "'place'"],
    [{ source: 'camera' }, "'source'"],
    [{ userId: 'youssef' }, 'unknown field'],
  ])('refuses %j', (over, why) => {
    const p = parse({ id: 'a', type: 'word', word: 'doctor', place: 'Clinic', ...over });
    expect(p.ok).toBe(false);
    expect(!p.ok && p.message).toContain(why);
  });
  it('subscribe needs a known topic', () => {
    expect(parse({ id: 's', type: 'subscribe', topic: 'word' })).toEqual({
      ok: true,
      msg: { id: 's', type: 'subscribe', topic: 'word' },
    });
    expect(parse({ id: 's', type: 'subscribe', topic: 'everything' }).ok).toBe(false);
  });
});

describe('what comes back from the sites is checked', () => {
  it('a short explanation: at most two sentences, never longer than the limit, no markup', () => {
    const e = shortExplanation(WIKI_DOCTOR.extract);
    expect(e.startsWith('A physician')).toBe(true);
    expect(e).not.toContain('third sentence');
    expect(e.length).toBeLessThanOrEqual(MAX_EXPLANATION);
    expect(shortExplanation('<b>Bold</b> text\u0007 here.')).toBe('Bold text here.');
    expect(shortExplanation('x'.repeat(1000)).length).toBeLessThanOrEqual(MAX_EXPLANATION);
  });
  it('only an https picture on upload.wikimedia.org is passed on', () => {
    expect(safeImageUrl('https://upload.wikimedia.org/a.jpg')).toBe(
      'https://upload.wikimedia.org/a.jpg',
    );
    expect(safeImageUrl('http://upload.wikimedia.org/a.jpg')).toBeNull();
    expect(safeImageUrl('https://evil.example/a.jpg')).toBeNull();
    expect(safeImageUrl('https://upload.wikimedia.org.evil.example/a.jpg')).toBeNull();
    expect(safeImageUrl('javascript:alert(1)')).toBeNull();
    expect(safeImageUrl(42)).toBeNull();
  });
  it('Wikipedia titles start with a capital', () => {
    expect(titleOf('DOCTOR')).toBe('Doctor');
    expect(titleOf('thank you')).toBe('Thank_you');
    expect(titleOf('طبيب')).toBe('طبيب');
  });
  it('a Wikipedia summary gives title, explanation, picture and page', () => {
    expect(fromWikipedia(WIKI_DOCTOR, 'en')).toEqual({
      title: 'Physician',
      explanation: expect.stringContaining('health professional'),
      imageUrl: WIKI_DOCTOR.thumbnail.source,
      pageUrl: 'https://en.wikipedia.org/wiki/Physician',
      provider: 'wikipedia',
    });
  });
  it('a disambiguation page or an empty extract is not an explanation', () => {
    expect(fromWikipedia({ ...WIKI_DOCTOR, type: 'disambiguation' }, 'en')).toBeNull();
    expect(fromWikipedia({ ...WIKI_DOCTOR, extract: '' }, 'en')).toBeNull();
    expect(fromWikipedia('nonsense', 'en')).toBeNull();
  });
  it('a page link on another site is dropped', () => {
    const odd = { ...WIKI_DOCTOR, content_urls: { desktop: { page: 'https://evil.example/x' } } };
    expect(fromWikipedia(odd, 'en')?.pageUrl).toBeNull();
  });
  it('a dictionary entry gives the first definition with its part of speech, no picture', () => {
    expect(fromDictionary(DICT_HELO, 'hello')).toEqual({
      title: 'hello',
      explanation: 'interjection: A greeting.',
      imageUrl: null,
      pageUrl: null,
      provider: 'dictionary',
    });
    expect(fromDictionary({ title: 'No Definitions Found' }, 'x')).toBeNull();
  });
});

describe('looking a word up', () => {
  it('English: Wikipedia first, with a user agent and the word only', async () => {
    const f = fakeFetch({ 'en.wikipedia.org': { status: 200, body: WIKI_DOCTOR } });
    const s = new WordInfoService({ mode: 'wikipedia', timeoutMs: 1000, fetch: f.fn });
    const r = await s.lookup('DOCTOR', 'asl');
    expect(r.info?.provider).toBe('wikipedia');
    expect(f.calls).toEqual([
      'https://en.wikipedia.org/api/rest_v1/page/summary/Doctor?redirect=true',
    ]);
  });
  it('no article: the dictionary; nothing at all: a plain note', async () => {
    const f = fakeFetch({ dictionaryapi: { status: 200, body: DICT_HELO } });
    const s = new WordInfoService({ mode: 'wikipedia', timeoutMs: 1000, fetch: f.fn });
    expect((await s.lookup('hello', 'asl')).info?.provider).toBe('dictionary');
    const none = new WordInfoService({
      mode: 'wikipedia',
      timeoutMs: 1000,
      fetch: fakeFetch({}).fn,
    });
    expect(await none.lookup('qzx', 'asl')).toEqual({
      info: null,
      note: 'No explanation found for this word',
    });
  });
  it('Arabic: the Arabic Wikipedia, and no English dictionary', async () => {
    const f = fakeFetch({});
    const s = new WordInfoService({ mode: 'wikipedia', timeoutMs: 1000, fetch: f.fn });
    await s.lookup('طبيب', 'arsl');
    expect(f.calls).toHaveLength(1);
    expect(f.calls[0]).toContain('https://ar.wikipedia.org/api/rest_v1/page/summary/');
  });
  it('switched off: never goes to the internet', async () => {
    const f = fakeFetch({ 'en.wikipedia.org': { status: 200, body: WIKI_DOCTOR } });
    const s = new WordInfoService({ mode: 'off', timeoutMs: 1000, fetch: f.fn });
    expect((await s.lookup('doctor', 'asl')).info).toBeNull();
    expect(f.calls).toEqual([]);
  });
  it('asks once per word (cache), but a failed try is not remembered', async () => {
    const f = fakeFetch({ 'en.wikipedia.org': { status: 200, body: WIKI_DOCTOR } });
    const s = new WordInfoService({ mode: 'wikipedia', timeoutMs: 1000, fetch: f.fn });
    await s.lookup('doctor', 'asl');
    await s.lookup('DOCTOR', 'asl');
    expect(f.calls).toHaveLength(1);
    const down = fakeFetch({ wikipedia: 'network-error' });
    const t = new WordInfoService({ mode: 'wikipedia', timeoutMs: 1000, fetch: down.fn });
    expect((await t.lookup('doctor', 'asl')).note).toContain('no internet');
    await t.lookup('doctor', 'asl');
    expect(down.calls).toHaveLength(2);
  });
  it('a site that does not answer is given up after the timeout', async () => {
    const s = new WordInfoService({
      mode: 'wikipedia',
      timeoutMs: 50,
      fetch: fakeFetch({ wikipedia: 'hang' }).fn,
    });
    const t0 = Date.now();
    const r = await s.lookup('doctor', 'asl');
    expect(r.info).toBeNull();
    expect(Date.now() - t0).toBeLessThan(1000);
  });
});

describe('WordRelay', () => {
  const service = (f = fakeFetch({ 'en.wikipedia.org': { status: 200, body: WIKI_DOCTOR } })) => ({
    svc: new WordInfoService({ mode: 'wikipedia', timeoutMs: 1000, fetch: f.fn }),
    f,
  });
  it('with nobody subscribed nothing is looked up (the word does not go online)', async () => {
    const { svc, f } = service();
    const r = new WordRelay(svc, 10);
    const a = r.accept(word());
    await a?.done;
    expect(a?.subscribers).toBe(0);
    expect(f.calls).toEqual([]);
  });
  it('sends every subscriber the word with its picture and explanation; unsubscribing stops it', async () => {
    const { svc } = service();
    const r = new WordRelay(svc, 10);
    const got: WordPush[] = [];
    const stop = r.subscribe((p) => got.push(p));
    await r.accept(word())?.done;
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({
      type: 'word',
      word: 'DOCTOR',
      place: 'Clinic',
      source: 'spell',
      note: null,
    });
    expect(got[0].info?.imageUrl).toContain('upload.wikimedia.org');
    stop();
    await r.accept(word({ id: 'w2' }))?.done;
    expect(got).toHaveLength(1);
  });
  it('has its own rate limit', () => {
    const r = new WordRelay(service().svc, 2);
    expect(r.accept(word(), 0)).not.toBeNull();
    expect(r.accept(word(), 1)).not.toBeNull();
    expect(r.accept(word(), 2)).toBeNull();
  });
  it('numbers the words in the log in the order they came, even when lookups finish out of order', async () => {
    const lines: string[] = [];
    let release: () => void = () => {};
    const slow: FetchLike = (url) =>
      url.includes('Slow')
        ? new Promise(
            (r) => (release = () => r({ ok: false, status: 404, json: async () => null })),
          )
        : Promise.resolve({ ok: false, status: 404, json: async () => null });
    const r = new WordRelay(
      new WordInfoService({ mode: 'wikipedia', timeoutMs: 1000, fetch: slow }),
      10,
      (l) => lines.push(l),
    );
    r.subscribe(() => {});
    const a = r.accept(word({ word: 'SLOW' }));
    const b = r.accept(word({ word: 'FAST' }));
    await b?.done;
    release();
    await a?.done;
    const sent = lines.filter((l) => l.startsWith('word #'));
    expect(sent.map((l) => l.slice(0, 7))).toEqual(['word #2', 'word #1']);
  });
  it('never logs the word', async () => {
    const lines: string[] = [];
    const r = new WordRelay(service().svc, 10, (l) => lines.push(l));
    r.subscribe(() => {});
    await r.accept(word({ word: 'SECRETWORD' }))?.done;
    expect(lines.join('\n')).not.toMatch(/secretword/i);
  });
});

describe('the whole chain over real sockets: app (WebSocket) -> server -> AR app (TCP)', () => {
  let srv: Running;
  beforeAll(async () => {
    srv = await start(
      {
        ...loadConfig({}),
        provider: 'fake',
        wsPort: 0,
        tcpPort: 0,
        origins: ['http://localhost:5173'],
      },
      () => {},
      { fetch: fakeFetch({ 'en.wikipedia.org': { status: 200, body: WIKI_DOCTOR } }).fn },
    );
  });
  afterAll(async () => srv.close());

  it('the AR app subscribes with one JSON line and then gets one line per finished word', async () => {
    const ar = net.createConnection(srv.tcpPort, '127.0.0.1');
    ar.setEncoding('utf8');
    const lines: Record<string, unknown>[] = [];
    let buf = '';
    ar.on('data', (d: string) => {
      buf += d;
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        lines.push(JSON.parse(buf.slice(0, nl)));
        buf = buf.slice(nl + 1);
      }
    });
    await new Promise((r) => ar.on('connect', r));
    ar.write(JSON.stringify({ id: 's1', type: 'subscribe', topic: 'word' }) + '\n');
    await new Promise((r) => setTimeout(r, 100));
    expect(lines[0]).toEqual({ id: 's1', ok: true, type: 'subscribe', topic: 'word' });

    const app = new WebSocket(`ws://127.0.0.1:${srv.wsPort}`, { origin: 'http://localhost:5173' });
    const appMsgs: Record<string, unknown>[] = [];
    app.on('message', (d) => appMsgs.push(JSON.parse(d.toString())));
    await new Promise((r) => app.on('open', r));
    app.send(
      JSON.stringify({ id: 'w1', type: 'word', word: 'DOCTOR', place: 'Clinic', source: 'spell' }),
    );
    await new Promise((r) => setTimeout(r, 200));
    expect(appMsgs).toContainEqual({ id: 'w1', ok: true, type: 'word', subscribers: 1 });
    const push = lines.find((l) => l.type === 'word') as unknown as WordPush;
    expect(push).toMatchObject({
      word: 'DOCTOR',
      place: 'Clinic',
      alphabet: 'asl',
      source: 'spell',
    });
    expect(push.info?.title).toBe('Physician');

    // the AR app goes away: the next word reaches nobody
    ar.destroy();
    await new Promise((r) => setTimeout(r, 100));
    app.send(JSON.stringify({ id: 'w2', type: 'word', word: 'WATER', place: 'Clinic' }));
    await new Promise((r) => setTimeout(r, 100));
    expect(appMsgs).toContainEqual({ id: 'w2', ok: true, type: 'word', subscribers: 0 });
    app.close();
  });
});
