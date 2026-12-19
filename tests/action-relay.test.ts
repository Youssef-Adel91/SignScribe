// @vitest-environment node
import net from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { parseActionPush, parseRequest } from '../src/nlp/protocol';
import { ACTION_MAP, ACTION_MIN_SCORE, receiveAction, REPEAT_MS, resetActions } from '../src/nlp/remoteAction';
import { loadConfig } from '../server/config';
import { ActionRelay } from '../server/actions';
import { RateLimiter, handleMessage } from '../server/handler';
import { SentenceService } from '../server/sentences';
import { start, type Running } from '../server/index';

const msg = (over: Record<string, unknown> = {}) =>
  JSON.stringify({ id: 'a1', type: 'action', kind: 'skeleton', name: 'wave', score: 0.9, source: 'dollarpy', demo: false, ...over });

describe('action message', () => {
  it('accepts a body or object action with a score and a source', () => {
    const p = parseRequest(msg());
    expect(p.ok && p.msg).toEqual({ id: 'a1', type: 'action', kind: 'skeleton', name: 'wave', score: 0.9, source: 'dollarpy', demo: false });
    expect(parseRequest(msg({ kind: 'object', name: 'swipe_right', source: 'cards' })).ok).toBe(true);
    expect(parseRequest(msg({ demo: undefined })).ok).toBe(true);
  });
  it.each([
    ['unknown kind', { kind: 'face' }],
    ['upper case name', { name: 'Wave' }],
    ['name with a space', { name: 'big wave' }],
    ['score above 1', { score: 1.5 }],
    ['score not a number', { score: 'high' }],
    ['source not a label', { source: 'Bad Source!' }],
    ['demo not a boolean', { demo: 'yes' }],
    ['extra field', { frame: 'abc' }],
  ])('refuses: %s', (_n, over) => {
    expect(parseRequest(msg(over)).ok).toBe(false);
  });
  it('the push has the same fields without the id, and a letter push is not an action push', () => {
    expect(parseActionPush(JSON.stringify({ type: 'action', kind: 'object', name: 'circle', score: 0.7, source: 'cards', demo: true }))).toEqual({
      type: 'action', kind: 'object', name: 'circle', score: 0.7, source: 'cards', demo: true,
    });
    expect(parseActionPush(JSON.stringify({ type: 'letter', letter: 'J' }))).toBeNull();
    expect(parseActionPush('not json')).toBeNull();
    expect(parseActionPush(JSON.stringify({ type: 'action', kind: 'bad', name: 'x1', score: 1, source: 'dollarpy' }))).toBeNull();
  });
});

describe('handler and relay', () => {
  const service = new SentenceService({ provider: { async suggest() { throw new Error('no'); } } as never, timeoutMs: 100, log: () => {} });
  it('refuses actions when they are not enabled, and relays them when they are', async () => {
    const off = await handleMessage(msg(), service, new RateLimiter(100));
    expect(off).toMatchObject({ ok: false, error: 'bad_request' });
    const relay = new ActionRelay(5);
    const got: unknown[] = [];
    relay.subscribe((a) => (got.push(a), 1));
    const ok = await handleMessage(msg(), service, new RateLimiter(100), Date.now(), { actions: relay });
    expect(ok).toEqual({ id: 'a1', ok: true, type: 'action' });
    expect(got).toEqual([{ type: 'action', kind: 'skeleton', name: 'wave', score: 0.9, source: 'dollarpy', demo: false }]);
    expect(relay.relayed).toBe(1);
  });
  it('has its own limit', () => {
    const relay = new ActionRelay(2);
    const a = { id: 'x', type: 'action', kind: 'skeleton', name: 'wave', score: 1, source: 'dollarpy', demo: false } as const;
    expect([relay.accept(a, 0), relay.accept(a, 1), relay.accept(a, 2)]).toEqual([true, true, false]);
  });
  it('an action that reached no app is not kept (a late wave would open help out of the blue)', () => {
    const relay = new ActionRelay(5);
    relay.accept({ id: 'x', type: 'action', kind: 'skeleton', name: 'wave', score: 1, source: 'dollarpy', demo: false });
    const late: unknown[] = [];
    relay.subscribe((a) => (late.push(a), 1));
    expect(late).toEqual([]);
  });
});

describe('the app turns an action into an event', () => {
  beforeEach(resetActions);
  const wave = (over = {}) => ({ type: 'action' as const, kind: 'skeleton' as const, name: 'wave', score: 0.9, source: 'dollarpy', demo: false, ...over });
  it('a wave opens help', () => {
    expect(ACTION_MAP['skeleton:wave']).toEqual({ type: 'HELP_TOGGLE' });
    expect(receiveAction(wave(), 1000)).toEqual({ type: 'HELP_TOGGLE' });
  });
  it('the same wave again within the repeat time is ignored, a later one works', () => {
    receiveAction(wave(), 1000);
    expect(receiveAction(wave(), 1000 + REPEAT_MS - 1)).toBeNull();
    expect(receiveAction(wave(), 1000 + REPEAT_MS)).toEqual({ type: 'HELP_TOGGLE' });
  });
  it('a weak match is shown but never acted on', () => {
    expect(receiveAction(wave({ score: ACTION_MIN_SCORE - 0.01 }), 5000)).toBeNull();
  });
  it('an action without a function is shown and ignored', () => {
    expect(receiveAction(wave({ name: 'hand_on_chest' }), 5000)).toBeNull();
    expect(receiveAction(wave({ kind: 'object' }), 9000)).toBeNull(); // an object "wave" is not the body wave
  });
});

describe('over the real sockets', () => {
  let srv: Running;
  beforeAll(async () => {
    srv = await start({ ...loadConfig({}), provider: 'fake', wsPort: 0, tcpPort: 0, origins: ['http://localhost:5173'] }, () => {});
  });
  afterAll(async () => srv.close());
  it('an action sent over TCP reaches the app on the WebSocket', async () => {
    const msgs: unknown[] = [];
    const ws = new WebSocket(`ws://127.0.0.1:${srv.wsPort}`, { origin: 'http://localhost:5173' });
    ws.on('message', (d) => msgs.push(JSON.parse(d.toString())));
    await new Promise((r) => ws.on('open', r));
    const ack = await new Promise<{ ok: boolean }>((resolve, reject) => {
      const s = net.createConnection(srv.tcpPort, '127.0.0.1');
      s.setEncoding('utf8');
      s.on('data', (d: string) => (s.end(), resolve(JSON.parse(d.trim()))));
      s.on('error', reject);
      s.write(msg() + '\n');
    });
    expect(ack.ok).toBe(true);
    await new Promise((r) => setTimeout(r, 100));
    expect(msgs).toEqual([{ type: 'action', kind: 'skeleton', name: 'wave', score: 0.9, source: 'dollarpy', demo: false }]);
    ws.close();
  });
});
