import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MachineProvider, useSend } from '../src/state/MachineProvider';
import type { Ev } from '../src/state/machine';
import { PATH_TO_SCREEN } from '../src/state/paths';
import { WordBridge } from '../src/nlp/WordBridge';
import { WordSender, newlyFinished } from '../src/nlp/wordSender';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

class FakeWs {
  static all: FakeWs[] = [];
  readyState = 0;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  constructor(public url: string) {
    FakeWs.all.push(this);
  }
  send(d: string) {
    this.sent.push(d);
  }
  close() {
    this.readyState = 3;
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
}
const sentWords = (ws: FakeWs) => ws.sent.map((s) => JSON.parse(s));

afterEach(() => {
  FakeWs.all = [];
  vi.useRealTimers();
});

describe('which words are newly finished', () => {
  it('the new words at the end', () => {
    expect(newlyFinished([], ['HELLO'])).toEqual(['HELLO']);
    expect(newlyFinished(['HELLO'], ['HELLO', 'DOCTOR'])).toEqual(['DOCTOR']);
  });
  it('nothing for a delete, a cleared message or a changed earlier word', () => {
    expect(newlyFinished(['A', 'B'], ['A'])).toEqual([]);
    expect(newlyFinished(['A'], [])).toEqual([]);
    expect(newlyFinished(['A'], ['B', 'C'])).toEqual([]);
    expect(newlyFinished(['A'], ['A'])).toEqual([]);
  });
});

describe('WordSender', () => {
  it('sends a checked word message once connected; words given before that wait', () => {
    const s = new WordSender('ws://x', FakeWs as never);
    expect(s.send('HELLO', 'Clinic', 'asl', 'spell')).toBe(true);
    const ws = FakeWs.all[0];
    expect(ws.sent).toEqual([]);
    ws.open();
    expect(sentWords(ws)).toEqual([
      { id: 'w1', type: 'word', word: 'HELLO', place: 'Clinic', alphabet: 'asl', source: 'spell' },
    ]);
    s.send('DOCTOR', 'Clinic', 'asl', 'card');
    expect(sentWords(ws)[1]).toMatchObject({ word: 'DOCTOR', source: 'card' });
    s.close();
  });
  it('all the words of one message wait while the socket opens (none is dropped)', () => {
    const s = new WordSender('ws://x', FakeWs as never);
    for (const w of ['HELLO', 'I', 'NEED', 'DOCTOR', 'NOW']) s.send(w, 'Clinic', 'asl', 'card');
    FakeWs.all[0].open();
    expect(sentWords(FakeWs.all[0]).map((m) => m.word)).toEqual([
      'HELLO',
      'I',
      'NEED',
      'DOCTOR',
      'NOW',
    ]);
    s.close();
  });
  it('a word the server would refuse is not sent', () => {
    const s = new WordSender('ws://x', FakeWs as never);
    FakeWs.all[0].open();
    expect(s.send('H3LLO', 'Clinic', 'asl', 'spell')).toBe(false);
    expect(FakeWs.all[0].sent).toEqual([]);
    s.close();
  });
  it('keeps only the last few words while the server is away, and reconnects', () => {
    vi.useFakeTimers();
    const s = new WordSender('ws://x', FakeWs as never, 100, 1000, 2);
    FakeWs.all[0].onclose?.();
    for (const w of ['ONE', 'TWO', 'THREE']) s.send(w, 'Home', 'asl', 'spell');
    vi.advanceTimersByTime(100);
    const again = FakeWs.all[1];
    again.open();
    expect(sentWords(again).map((m) => m.word)).toEqual(['TWO', 'THREE']);
    s.close();
  });
});

describe('WordBridge in the app', () => {
  it('sends each finished word once, with the place and how it was made', () => {
    vi.stubGlobal('WebSocket', FakeWs);
    let send: (e: Ev) => void = () => {};
    const Probe = () => {
      send = useSend();
      return null;
    };
    const host = document.createElement('div');
    const root = createRoot(host);
    act(() =>
      root.render(
        createElement(
          MachineProvider,
          null,
          createElement(Probe),
          createElement(WordBridge, { url: 'ws://localhost:8787' }),
        ),
      ),
    );
    const ws = FakeWs.all[0];
    act(() => ws.open());
    // the path to screen 11 adds four picture cards, then a word is spelt: H, I, space
    act(() => PATH_TO_SCREEN[11].forEach((e) => send(e)));
    const cards = sentWords(ws);
    expect(cards.map((m) => m.word)).toEqual(['HELLO', 'I', 'NEED', 'DOCTOR']);
    expect(cards.every((m) => m.source === 'card' && m.place === 'Clinic')).toBe(true);
    act(() => {
      send({ type: 'CHOOSE_METHOD', method: 'spell' });
      send({ type: 'LETTER_ADD', letter: 'H' });
      send({ type: 'LETTER_ADD', letter: 'I' });
      send({ type: 'SPACE' });
    });
    const last = sentWords(ws).at(-1);
    expect(last).toMatchObject({ word: 'HI', source: 'spell' });
    // deleting a word sends nothing
    const n = ws.sent.length;
    act(() => send({ type: 'DELETE' }));
    expect(ws.sent.length).toBe(n);
    act(() => root.unmount());
    vi.unstubAllGlobals();
  });
});
