import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createActor } from 'xstate';
import { FRAME, parseRequest } from '../src/nlp/protocol';
import { signScribeMachine, screenOf, type Ev } from '../src/state/machine';
import { PATH_TO_SCREEN } from '../src/state/paths';
import {
  BRIDGE,
  FrameBridge,
  frameSize,
  type BridgeState,
  type Encoder,
} from '../src/vision/frameBridge';

class FakeWs {
  static all: FakeWs[] = [];
  readyState = 0;
  bufferedAmount = 0;
  sent: string[] = [];
  closed = false;
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  constructor(public url: string) {
    FakeWs.all.push(this);
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  send(d: string) {
    this.sent.push(d);
  }
  close() {
    this.closed = true;
    this.readyState = 3;
  }
}
const JPEG = '/9j/4AAQSkZJRgABAQAAAQABAAD/2w==';
const video = {} as HTMLVideoElement;

describe('frameSize', () => {
  it('keeps the camera shape at 320 wide, inside the protocol limits', () => {
    expect(frameSize(1280, 720)).toEqual({ w: 320, h: 180 });
    expect(frameSize(640, 480)).toEqual({ w: 320, h: 240 });
    expect(frameSize(0, 480)).toBeNull();
    const tall = frameSize(100, 4000)!;
    expect(tall.h).toBeLessThanOrEqual(FRAME.maxHeight);
  });
});

describe('FrameBridge (browser side)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    FakeWs.all = [];
  });
  afterEach(() => vi.useRealTimers());

  const make = (encode: Encoder, getVideo: () => HTMLVideoElement | null = () => video) => {
    const states: BridgeState[] = [];
    const b = new FrameBridge(
      'ws://localhost:8787',
      getVideo,
      (s) => states.push(s),
      encode,
      FakeWs as never,
      () => 1000,
    );
    return { b, states };
  };
  const good: Encoder = () => ({ jpegBase64: JPEG, w: 320, h: 240 });

  it('sends nothing before start and nothing after stop', () => {
    const { b } = make(good);
    vi.advanceTimersByTime(3000);
    expect(FakeWs.all).toHaveLength(0);
    b.start();
    FakeWs.all[0].open();
    vi.advanceTimersByTime(BRIDGE.intervalMs * 4);
    const before = FakeWs.all[0].sent.length;
    expect(before).toBe(4);
    b.stop();
    vi.advanceTimersByTime(3000);
    expect(FakeWs.all[0].sent.length).toBe(before);
    expect(FakeWs.all[0].closed).toBe(true);
    expect(b.state.status).toBe('off');
  });
  it('every message it sends passes the server check, about 2 a second', () => {
    const { b } = make(good);
    b.start();
    FakeWs.all[0].open();
    vi.advanceTimersByTime(1000);
    const sent = FakeWs.all[0].sent;
    expect(sent).toHaveLength(Math.floor(1000 / BRIDGE.intervalMs));
    for (const s of sent) {
      const p = parseRequest(s);
      expect(p.ok && p.msg.type).toBe('frame');
    }
    expect(b.state).toMatchObject({ status: 'sending', sent: 2 });
    b.stop();
  });
  it('says when there is no camera picture, and skips a busy socket instead of queueing', () => {
    let cam: HTMLVideoElement | null = null;
    const { b } = make(good, () => cam);
    b.start();
    const ws = FakeWs.all[0];
    ws.open();
    vi.advanceTimersByTime(BRIDGE.intervalMs);
    expect(b.state.status).toBe('no-camera');
    expect(ws.sent).toHaveLength(0);
    cam = video;
    ws.bufferedAmount = BRIDGE.maxBuffered + 1;
    vi.advanceTimersByTime(BRIDGE.intervalMs);
    expect(ws.sent).toHaveLength(0);
    ws.bufferedAmount = 0;
    vi.advanceTimersByTime(BRIDGE.intervalMs);
    expect(ws.sent).toHaveLength(1);
    expect(b.state.skipped).toBe(2);
    b.stop();
  });
  it('never sends a picture larger than the protocol allows', () => {
    const { b } = make(() => ({
      jpegBase64: '/9j/' + 'A'.repeat(FRAME.maxBase64),
      w: 320,
      h: 240,
    }));
    b.start();
    FakeWs.all[0].open();
    vi.advanceTimersByTime(BRIDGE.intervalMs * 3);
    expect(FakeWs.all[0].sent).toHaveLength(0);
    b.stop();
  });
  it('reports a lost server and reconnects by itself', () => {
    const { b } = make(good);
    b.start();
    FakeWs.all[0].onclose?.();
    expect(b.state.status).toBe('no-server');
    vi.advanceTimersByTime(2100);
    expect(FakeWs.all).toHaveLength(2);
    FakeWs.all[1].open();
    expect(b.state.status).toBe('sending');
    b.stop();
  });
});

describe('frame sharing in the state machine', () => {
  const scr = (a: { getSnapshot(): { value: unknown; context: Parameters<typeof screenOf>[1] } }) =>
    screenOf(a.getSnapshot().value, a.getSnapshot().context);
  const at = (screen: number) => {
    const a = createActor(signScribeMachine).start();
    for (const e of PATH_TO_SCREEN[screen] ?? []) a.send(e as Ev);
    expect(scr(a)).toBe(screen);
    return a;
  };
  it('is off at the start and is switched on only on screen 14', () => {
    const a = at(14);
    expect(a.getSnapshot().context.frameSharing).toBe(false);
    a.send({ type: 'CHOOSE_FRAME_SHARING', on: true });
    expect(a.getSnapshot().context.frameSharing).toBe(true);
    const b = at(4);
    b.send({ type: 'CHOOSE_FRAME_SHARING', on: true });
    expect(b.getSnapshot().context.frameSharing).toBe(false);
  });
  it('can be switched off from any screen', () => {
    const a = at(14);
    a.send({ type: 'CHOOSE_FRAME_SHARING', on: true });
    a.send({ type: 'YES' }); // on to screen 04
    expect(scr(a)).toBe(4);
    expect(a.getSnapshot().context.frameSharing).toBe(true);
    a.send({ type: 'CHOOSE_FRAME_SHARING', on: false });
    expect(a.getSnapshot().context.frameSharing).toBe(false);
  });
});
