import { createActor, getNextSnapshot } from 'xstate';
import type { SnapshotFrom } from 'xstate';
import { describe, expect, it } from 'vitest';
import { signScribeMachine, screenOf, type Ev } from '../src/state/machine';
import { PATH_TO_SCREEN } from '../src/state/paths';
import { offlineSentence } from '../src/nlp/sentence';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { MachineProvider, useSend } from '../src/state/MachineProvider';
import { ASK_SCREENS, DetectedChip, switchQuestion } from '../src/ui/DetectedChip';

/**
 * Scenario rule (docs/CONTEXT_SERVICE.md, row C7): a place detected AFTER the message started is asked about and never
 * switched silently; the person can refuse, and can take an accepted switch back.
 */
type Snap = SnapshotFrom<typeof signScribeMachine>;
const start = (): Snap => {
  const a = createActor(signScribeMachine);
  a.start();
  return a.getSnapshot();
};
const send = (s: Snap, ...e: Ev[]): Snap =>
  e.reduce((x, ev) => getNextSnapshot(signScribeMachine, x, ev), s);
const at = (n: number) => send(start(), ...PATH_TO_SCREEN[n]);
const screen = (s: Snap) => screenOf(s.value, s.context);
const detect = (place: 'Clinic' | 'Shop' | 'Work' | 'Home' | null = 'Shop'): Ev => ({
  type: 'CONTEXT_DETECTED',
  userId: null,
  place,
  demo: false,
  profile: null,
});
const ACCEPT: Ev = { type: 'CONTEXT_SWITCH_ACCEPT' };
const REFUSE: Ev = { type: 'CONTEXT_SWITCH_REFUSE' };
const UNDO: Ev = { type: 'CONTEXT_SWITCH_UNDO' };

describe('context changes while the message is built: ask, never switch silently', () => {
  it.each([6, 7, 9, 10, 11])('screen %i: the place stays and a question is waiting', (n) => {
    const s = send(at(n), detect('Shop'));
    expect(s.context.place).toBe('Clinic');
    expect(s.context.pendingPlace).toBe('Shop');
    expect(screen(s)).toBe(n);
  });

  it('the question is shown on the screens where the person can answer it, not on 09 or 12', () => {
    expect([...ASK_SCREENS].sort()).toEqual([10, 11, 6, 7].sort());
    expect(switchQuestion('Shop', 'Clinic')).toBe(
      'Bluetooth says you are at Shop. Switch from Clinic?',
    );
  });

  it('the share screen (12) never asks: the sentence is already in front of the reader', () => {
    const s = send(at(12), detect('Shop'));
    expect(s.context.pendingPlace).toBeNull();
    expect(s.context.place).toBe('Clinic');
  });

  it('accepting switches the place and keeps the letters and words', () => {
    let s = send(at(7), { type: 'LETTER_CONFIRMED', letter: 'A' });
    const before = { word: s.context.word, words: s.context.words };
    s = send(s, detect('Shop'), ACCEPT);
    expect(s.context.place).toBe('Shop');
    expect(s.context.pendingPlace).toBeNull();
    expect(s.context.word).toBe(before.word);
    expect(s.context.words).toEqual(before.words);
    expect(s.context.switchedFrom).toBe('Clinic');
  });

  it('refusing keeps the place and the same place is not asked again in this message', () => {
    let s = send(at(6), detect('Shop'), REFUSE);
    expect(s.context.place).toBe('Clinic');
    expect(s.context.pendingPlace).toBeNull();
    s = send(s, detect('Shop'));
    expect(s.context.pendingPlace).toBeNull();
    // a different place is a new question
    s = send(s, detect('Work'));
    expect(s.context.pendingPlace).toBe('Work');
  });

  it('a detection of the place already in use asks nothing (and withdraws an open question)', () => {
    let s = send(at(6), detect('Clinic'));
    expect(s.context.pendingPlace).toBeNull();
    s = send(s, detect('Shop'), detect('Clinic'));
    expect(s.context.pendingPlace).toBeNull();
  });

  it('a detection with no place asks nothing', () => {
    expect(send(at(6), detect(null)).context.pendingPlace).toBeNull();
  });

  it('the advertiser stops: the question goes away and nothing changes', () => {
    const s = send(at(10), detect('Shop'), { type: 'CONTEXT_CLEARED' });
    expect(s.context.pendingPlace).toBeNull();
    expect(s.context.place).toBe('Clinic');
  });

  it('an accepted switch can be taken back (error recovery), and is then not asked again', () => {
    let s = send(at(6), detect('Shop'), ACCEPT, UNDO);
    expect(s.context.place).toBe('Clinic');
    expect(s.context.switchedFrom).toBeNull();
    s = send(s, detect('Shop'));
    expect(s.context.pendingPlace).toBeNull();
  });

  it('on review (11) accepting rebuilds the sentence for the new place', () => {
    // "try another" first, so a rebuilt sentence is visible as attempt 0 again
    let s = send(at(11), { type: 'NO' });
    expect(s.context.sentenceAttempt).toBe(1);
    s = send(s, detect('Work'), ACCEPT);
    expect(s.context.place).toBe('Work');
    expect(s.context.sentenceAttempt).toBe(0);
    expect(s.context.sentence).toBe(
      offlineSentence(s.context.words, 'Work', 0, s.context.alphabet),
    );
    expect(s.context.sentenceConfirmed).toBe(false);
  });

  it('answers do nothing when there is no question', () => {
    const s = send(at(6), ACCEPT, REFUSE, UNDO);
    expect(s.context.place).toBe('Clinic');
  });

  it('a gesture answer is blocked while help is open (both hands up), like every other choice', () => {
    let s = send(at(6), detect('Shop'), { type: 'HELP_TOGGLE' }, ACCEPT);
    expect(s.context.place).toBe('Clinic');
    s = send(s, { type: 'HELP_TOGGLE' }, ACCEPT);
    expect(s.context.place).toBe('Shop');
  });

  it('a new message forgets the question, the refusal and the undo', () => {
    let s = send(at(11), detect('Shop'), REFUSE);
    s = send(s, { type: 'YES' }, { type: 'NEW_SENTENCE' });
    expect(screen(s)).toBe(5);
    expect(s.context.refusedPlace).toBeNull();
    expect(s.context.pendingPlace).toBeNull();
    expect(s.context.switchedFrom).toBeNull();
  });

  it('before the message starts the old rule is unchanged: the place is loaded, nothing is asked', () => {
    const s = send(at(4), detect('Shop'));
    expect(s.context.place).toBe('Shop');
    expect(s.context.pendingPlace).toBeNull();
  });
});

/* ---------- the chip on screen (real provider, real machine; jsdom, no camera) ---------- */

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('the chip asks on screen', () => {
  it('shows the question with two point-and-hold answers, then "Back to" after accepting', () => {
    let sendEv: (e: Ev) => void = () => {};
    const Probe = () => {
      sendEv = useSend();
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
          createElement('ul', null, createElement(DetectedChip)),
        ),
      ),
    );
    const q = (id: string) => host.querySelector(`[data-testid="${id}"]`);
    act(() => [...PATH_TO_SCREEN[6], detect('Shop')].forEach((e) => sendEv(e)));
    expect(q('switch-question')?.textContent).toBe(switchQuestion('Shop', 'Clinic'));
    expect(q('switch-accept')?.textContent).toBe('Switch to Shop');
    expect(q('switch-refuse')?.textContent).toBe('Stay at Clinic');
    expect(q('ignore-detected')).toBeNull();
    act(() => sendEv(ACCEPT));
    expect(q('switch-question')).toBeNull();
    expect(q('switch-undo')?.textContent).toBe('Back to Clinic');
    act(() => sendEv(UNDO));
    expect(q('switch-undo')).toBeNull();
    act(() => root.unmount());
  });
});
