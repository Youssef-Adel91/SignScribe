// @vitest-environment node
import net from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { FRAME, LIMITS, parseRequest } from '../src/nlp/protocol';
import { loadConfig } from '../server/config';
import { FrameRelay, type FrameSubscriber } from '../server/frames';
import { RateLimiter, handleMessage } from '../server/handler';
import { start, type Running } from '../server/index';
import { SentenceService } from '../server/sentences';

/** a tiny but real-looking JPEG in base64: starts with FF D8 FF like every JPEG */
const JPEG = '/9j/4AAQSkZJRgABAQAAAQABAAD/2w==';
const frame = (over: Record<string, unknown> = {}) =>
  JSON.stringify({ id: 'f1', type: 'frame', jpegBase64: JPEG, w: 320, h: 240, t: 1234.5, ...over });
const sub = (over: Record<string, unknown> = {}) =>
  JSON.stringify({ id: 's1', type: 'subscribe', topic: 'frame', ...over });
const svc = () => new SentenceService({ provider: null, timeoutMs: 50 });

describe('frame message (app -> server)', () => {
  it('accepts a small JPEG with its size and time', () => {
    const p = parseRequest(frame());
    expect(p.ok && p.msg).toEqual({
      id: 'f1',
      type: 'frame',
      jpegBase64: JPEG,
      w: 320,
      h: 240,
      t: 1234.5,
    });
  });
  it.each([
    ['a data: prefix', { jpegBase64: 'data:image/jpeg;base64,' + JPEG }, /plain base64/],
    ['spaces in the base64', { jpegBase64: '/9j/ 4AAQ' }, /plain base64/],
    ['a length that is not a multiple of 4', { jpegBase64: JPEG + 'A' }, /plain base64/],
    ['a PNG instead of a JPEG', { jpegBase64: 'iVBORw0KGgoAAAANSUhEUg==' }, /JPEG/],
    ['no picture', { jpegBase64: undefined }, /jpegBase64/],
    ['a picture that is too long', { jpegBase64: '/9j/' + 'A'.repeat(FRAME.maxBase64) }, /at most/],
    ['a width above the limit', { w: 1280 }, /'w' and 'h'/],
    ['a height of 0', { h: 0 }, /'w' and 'h'/],
    ['a size as text', { w: '320' }, /'w' and 'h'/],
    ['a negative time', { t: -1 }, /'t'/],
    ['a time as text', { t: 'now' }, /'t'/],
    ['an extra field (a name)', { name: 'Ali' }, /unknown field/],
  ])('refuses %s', (_n, over, re) => {
    const p = parseRequest(frame(over));
    expect(p.ok).toBe(false);
    if (!p.ok) expect(p.message).toMatch(re);
  });
  it('only a frame may be longer than an ordinary message, and only up to its own ceiling', () => {
    const longFrame = frame({ jpegBase64: '/9j/' + 'A'.repeat(LIMITS.maxMessage * 2) });
    expect(longFrame.length).toBeGreaterThan(LIMITS.maxMessage);
    expect(parseRequest(longFrame).ok).toBe(true);
    const longOther = JSON.stringify({ id: 'x', type: 'ping', pad: 'z'.repeat(LIMITS.maxMessage) });
    expect(parseRequest(longOther)).toMatchObject({ ok: false, message: 'message too large' });
    expect(parseRequest('x'.repeat(LIMITS.maxMessage + 1))).toMatchObject({
      ok: false,
      message: 'message too large',
    });
    expect(parseRequest('x'.repeat(FRAME.maxMessage + 1))).toMatchObject({
      ok: false,
      message: 'message too large',
    });
  });
});

describe('subscribe message (Python service -> server)', () => {
  it('subscribes to frames, and on:false stops', () => {
    expect(parseRequest(sub())).toEqual({
      ok: true,
      msg: { id: 's1', type: 'subscribe', topic: 'frame', on: true },
    });
    expect(parseRequest(sub({ on: false })).ok && true).toBe(true);
  });
  it.each([
    ['another topic', { topic: 'audio' }, /topic/],
    ['on as text', { on: 'yes' }, /'on'/],
    ['an extra field', { host: 'x' }, /unknown field/],
  ])('refuses %s', (_n, over, re) => {
    const p = parseRequest(sub(over));
    expect(p.ok).toBe(false);
    if (!p.ok) expect(p.message).toMatch(re);
  });
});

describe('FrameRelay', () => {
  const ok = parseRequest(frame());
  if (!ok.ok || ok.msg.type !== 'frame') throw new Error('fixture');
  const f = ok.msg;
  const fake = (accept = true) => {
    const lines: string[] = [];
    const s: FrameSubscriber = {
      send: (l) => {
        if (accept) lines.push(l);
        return accept;
      },
    };
    return { s, lines };
  };
  it('forwards only to subscribers, as one JSON line without an id', () => {
    const r = new FrameRelay(5);
    const a = fake();
    const b = fake();
    r.subscribe(a.s);
    expect(r.accept(f, 0)).toBe(true);
    expect(a.lines).toHaveLength(1);
    expect(b.lines).toHaveLength(0);
    expect(JSON.parse(a.lines[0])).toEqual({
      type: 'frame',
      jpegBase64: JPEG,
      w: 320,
      h: 240,
      t: 1234.5,
    });
    expect(a.lines[0].endsWith('\n')).toBe(true);
    r.unsubscribe(a.s);
    r.accept(f, 300);
    expect(a.lines).toHaveLength(1);
    expect(r.stats()).toMatchObject({ framesReceived: 2, framesForwarded: 1, frameSubscribers: 0 });
  });
  it('refuses frames over the per-second limit and counts a slow subscriber as dropped', () => {
    const r = new FrameRelay(2);
    const slow = fake(false);
    r.subscribe(slow.s);
    expect([r.accept(f, 0), r.accept(f, 10), r.accept(f, 20)]).toEqual([true, true, false]);
    expect(r.accept(f, 1001)).toBe(true);
    expect(r.stats()).toMatchObject({ framesRefused: 1, framesDropped: 3, framesForwarded: 0 });
  });
  it('keeps no picture and logs only counts', () => {
    const log: string[] = [];
    const r = new FrameRelay(1000, (l) => log.push(l));
    r.subscribe(fake().s);
    for (let i = 0; i < 100; i++) r.accept(f, i);
    expect(log.join('\n')).not.toContain(JPEG);
    expect(log.some((l) => /100 received/.test(l))).toBe(true);
    // no field of the relay holds the last picture
    expect(JSON.stringify(r)).not.toContain(JPEG);
  });
});

describe('handler rules for frames', () => {
  it('frames only from the WebSocket, subscribe only over TCP', async () => {
    const frames = new FrameRelay(5);
    const subscriber: FrameSubscriber = { send: () => true };
    const lim = () => new RateLimiter(9);
    expect(await handleMessage(frame(), svc(), lim(), 0, { frames, channel: 'ws' })).toEqual({
      id: 'f1',
      ok: true,
      type: 'frame',
    });
    expect(await handleMessage(frame(), svc(), lim(), 0, { frames, channel: 'tcp' })).toMatchObject(
      { ok: false, error: 'bad_request' },
    );
    expect(await handleMessage(frame(), svc(), lim())).toMatchObject({ ok: false });
    expect(
      await handleMessage(sub(), svc(), lim(), 0, { frames, subscriber, channel: 'tcp' }),
    ).toEqual({ id: 's1', ok: true, type: 'subscribe', topic: 'frame', on: true });
    expect(frames.subscriberCount).toBe(1);
    expect(await handleMessage(sub(), svc(), lim(), 0, { frames, channel: 'ws' })).toMatchObject({
      ok: false,
      error: 'bad_request',
    });
    await handleMessage(sub({ on: false }), svc(), lim(), 0, {
      frames,
      subscriber,
      channel: 'tcp',
    });
    expect(frames.subscriberCount).toBe(0);
  });
  it('frames do not use up the ordinary per-connection limit', async () => {
    const frames = new FrameRelay(100);
    const limiter = new RateLimiter(1);
    for (let i = 0; i < 5; i++)
      expect(
        await handleMessage(frame(), svc(), limiter, i * 10, { frames, channel: 'ws' }),
      ).toMatchObject({ ok: true });
    expect(
      await handleMessage(JSON.stringify({ id: 'p', type: 'ping' }), svc(), limiter, 60),
    ).toMatchObject({ ok: true, type: 'pong' });
  });
});

describe('frames through the real server', () => {
  let srv: Running;
  const log: string[] = [];
  beforeAll(async () => {
    srv = await start(
      {
        ...loadConfig({}),
        provider: 'fake',
        wsPort: 0,
        tcpPort: 0,
        origins: ['http://localhost:5173'],
      },
      (l) => log.push(l),
    );
  });
  afterAll(async () => srv.close());

  const subscriberSocket = () =>
    new Promise<{ lines: Record<string, unknown>[]; s: net.Socket }>((resolve) => {
      const lines: Record<string, unknown>[] = [];
      const s = net.createConnection(srv.tcpPort, '127.0.0.1');
      s.setEncoding('utf8');
      let buf = '';
      s.on('data', (d: string) => {
        buf += d;
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const l = JSON.parse(buf.slice(0, i)) as Record<string, unknown>;
          buf = buf.slice(i + 1);
          lines.push(l);
          if (l.type === 'subscribe' && l.ok) resolve({ lines, s });
        }
      });
      s.write(sub() + '\n');
    });
  const app = async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${srv.wsPort}`, { origin: 'http://localhost:5173' });
    const answers: Record<string, unknown>[] = [];
    ws.on('message', (d) => answers.push(JSON.parse(d.toString()) as Record<string, unknown>));
    await new Promise((r) => ws.on('open', r));
    return { ws, answers };
  };
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

  it('a frame from the app reaches a TCP subscriber and nobody else; nothing about it is logged', async () => {
    const a = await subscriberSocket();
    const other = net.createConnection(srv.tcpPort, '127.0.0.1');
    const otherGot: string[] = [];
    other.setEncoding('utf8');
    other.on('data', (d: string) => otherGot.push(d));
    const big = '/9j/' + 'B'.repeat(20_000); // about the size of a real 320x240 JPEG, longer than LIMITS.maxMessage
    const { ws, answers } = await app();
    ws.send(frame({ jpegBase64: big }));
    await wait(150);
    expect(answers).toContainEqual({ id: 'f1', ok: true, type: 'frame' });
    const got = a.lines.filter((l) => l.type === 'frame');
    expect(got).toHaveLength(1);
    expect(got[0]).toEqual({ type: 'frame', jpegBase64: big, w: 320, h: 240, t: 1234.5 });
    expect(otherGot.join('')).toBe('');
    expect(log.join('\n')).not.toContain('BBBB');
    const health = (await (await fetch(`http://127.0.0.1:${srv.wsPort}/health`)).json()) as Record<
      string,
      unknown
    >;
    expect(health).toMatchObject({ framesReceived: 1, framesForwarded: 1, frameSubscribers: 1 });
    a.s.end();
    other.end();
    ws.close();
  });
  it('closing the subscriber removes it; a refused message keeps the app connected', async () => {
    const a = await subscriberSocket();
    a.s.destroy();
    await wait(100);
    const health = (await (await fetch(`http://127.0.0.1:${srv.wsPort}/health`)).json()) as Record<
      string,
      unknown
    >;
    expect(health.frameSubscribers).toBe(0);
    const { ws, answers } = await app();
    ws.send(frame({ w: 9999 }));
    await wait(100);
    expect(answers[0]).toMatchObject({ ok: false, error: 'bad_request' });
    expect(ws.readyState).toBe(ws.OPEN);
    ws.close();
  });
});
