import { describe, expect, it } from 'vitest';
import { parseGazePush, parseRequest } from '../src/nlp/protocol';
import { GazeRelay } from '../server/gaze';
import { handleMessage, RateLimiter } from '../server/handler';
import { receiveRemoteGaze, gazeStore } from '../src/gaze/store';

const msg = (o: Record<string, unknown>) => JSON.stringify({ id: 'g1', type: 'gaze', x: 0.4, y: 0.6, source: 'run_gaze', demo: true, ...o });

describe('gaze message (Phase IV, tools/gaze/run_gaze.py)', () => {
  it('parses a good estimate and refuses broken ones with a plain reason', () => {
    const p = parseRequest(msg({}));
    expect(p).toEqual({ ok: true, msg: { id: 'g1', type: 'gaze', x: 0.4, y: 0.6, source: 'run_gaze', demo: true } });
    expect(parseRequest(msg({ x: 5 }))).toMatchObject({ ok: false, message: expect.stringContaining("'x' must be a number") });
    expect(parseRequest(msg({ y: 'top' }))).toMatchObject({ ok: false });
    expect(parseRequest(msg({ face: 'pixels' }))).toMatchObject({ ok: false, message: "unknown field 'face'" });
    expect(parseRequest(msg({ source: 'Run Gaze!' }))).toMatchObject({ ok: false });
    expect(parseRequest(msg({ x: -0.3 }))).toMatchObject({ ok: true }); // a little off the screen = looking away
  });
  it('the server passes it on to the apps, keeps nothing, and has its own limit', async () => {
    const relay = new GazeRelay(3);
    const got: unknown[] = [];
    relay.subscribe((g) => (got.push(g), 1));
    const service = { suggest: async () => ({ sentence: '', source: 'offline' as const }) };
    const limiter = new RateLimiter(100);
    const replies = [];
    for (let i = 0; i < 4; i++) replies.push(await handleMessage(msg({ id: `g${i}` }), service as never, limiter, 1000, { gaze: relay }));
    expect(replies.slice(0, 3).every((r) => (r as { ok: boolean }).ok)).toBe(true);
    expect(replies[3]).toMatchObject({ ok: false, error: 'rate_limited' });
    expect(got).toHaveLength(3);
    expect(got[0]).toEqual({ type: 'gaze', x: 0.4, y: 0.6, source: 'run_gaze', demo: true });
    expect(await handleMessage(msg({}), service as never, limiter, 1000, {})).toMatchObject({ ok: false, message: 'gaze is not enabled' });
  });
  it('the app reads the push and keeps only the newest estimate', () => {
    expect(parseGazePush(JSON.stringify({ type: 'gaze', x: 0.1, y: 0.2, source: 'run_gaze', demo: false }))).toEqual({
      type: 'gaze',
      x: 0.1,
      y: 0.2,
      source: 'run_gaze',
      demo: false,
    });
    expect(parseGazePush(JSON.stringify({ type: 'action' }))).toBeNull();
    expect(parseGazePush('nope')).toBeNull();
    receiveRemoteGaze({ x: 0.3, y: 0.3, demo: true }, 5);
    // not in gaze mode (no ?gaze=1 in the test page): ignored
    expect(gazeStore.remote).toBeNull();
  });
});
