import { describe, expect, it, vi } from 'vitest';
import { createActor } from 'xstate';
import { FACE_OFF, type FaceChoice } from '../src/face/state';
import type { Expression, FacePush } from '../src/nlp/protocol';
import { signScribeMachine } from '../src/state/machine';
import { PATH_TO_SCREEN } from '../src/state/paths';
import { DwellEngine } from '../src/vision/dwell';
import { LetterController } from '../src/recognition/letterController';
import { makeHand, makeFrame } from '../src/vision/testing/fixtures';

function setup() {
  const a = createActor(signScribeMachine).start();
  for (const event of PATH_TO_SCREEN[14]) a.send(event);
  a.send({ type: 'CAMERA_PANEL' });
  a.send({ type: 'START_SHARING' });
  const choose = (choice: FaceChoice) => a.send({ type: 'FACE_OPTION', choice });
  const push = (push: FacePush, now = 0, holding = false) =>
    a.send({ type: 'FACE_PUSH', push, now, holding });
  const id = (userId: string | null) =>
    push({ type: 'presence', userId, source: 'face', demo: false });
  const spell = () => {
    a.send({ type: 'NO' });
    for (const event of PATH_TO_SCREEN[6].slice(3)) a.send(event);
  };
  const ctx = () => a.getSnapshot().context;
  const face = () => ctx().face;
  const guess = (second: number, label: Expression = 'sad', holding = false) =>
    push({ type: 'emotion', label, confidence: 0.87, t: second * 1000 }, second * 1000, holding);
  return { a, choose, push, id, spell, ctx, face, guess };
}
describe('opt-in face controls', () => {
  it('requires a prompt and a separate agreement for each write', () => {
    const { a, choose, id, push, face } = setup();
    id('D');
    choose('agree');
    choose('offers');
    expect(face()).toEqual(FACE_OFF);
    choose('enroll');
    expect(face().options.action).toBe('watch');
    choose('cancel');
    choose('agree');
    expect(face()).toEqual(FACE_OFF);
    choose('enroll');
    choose('agree');
    expect(face().options.action).toBe('enroll');
    id('P-000001');
    push({ type: 'faceStatus', status: 'enrolled' });
    expect(face()).toMatchObject({
      candidate: 'P-000001',
      confirmed: null,
      options: { identify: true, action: 'watch' },
    });
    choose('forget');
    a.send({ type: 'NO' });
    choose('agree');
    expect(face().prompt).toBeNull();
    a.send({ type: 'CAMERA_PANEL' });
    choose('forget');
    choose('agree');
    expect(face().options.action).toBe('forget');
    push({ type: 'faceStatus', status: 'forgotten' });
    expect(face()).toEqual({ ...FACE_OFF, status: 'forgotten' });
  });
  it('does not repeat actions after a disconnect and drops late updates', () => {
    const { a, choose, face, id, push } = setup();
    choose('enroll');
    choose('agree');
    a.send({ type: 'FACE_UNAVAILABLE' });
    push({ type: 'faceStatus', status: 'enrolled' });
    expect(face().options).toEqual(FACE_OFF.options);
    choose('identify');
    a.send({ type: 'STOP_SHARING' });
    id('D');
    expect(face()).toEqual(FACE_OFF);
  });
  it('refuses a stale confirmation and keeps a changed ID out of a message', () => {
    const { a, choose, id, face, ctx, spell } = setup();
    choose('identify');
    id('D');
    id('B');
    a.send({ type: 'FACE_CONFIRM', userId: 'D' });
    expect(face().confirmed).toBeNull();
    a.send({ type: 'FACE_CONFIRM', userId: 'B' });
    spell();
    a.send({ type: 'LETTER_ADD', letter: 'W' });
    id('D');
    a.send({ type: 'FACE_CONFIRM', userId: 'D' });
    expect(face().confirmed).toBe('B');
    a.send({ type: 'FACE_REJECT' });
    id('D');
    expect(face().candidate).toBeNull();
    id('A');
    expect(face().candidate).toBe('A');
    a.send({ type: 'FACE_IGNORE' });
    id('A');
    expect(face().options.identify).toBe(false);
    expect(face().candidate).toBeNull();
    expect(ctx().word).toBe('W');
  });
  it('respects Bluetooth settings and place unless a person explicitly ignores that device', () => {
    const { a, choose, id, ctx, face } = setup();
    choose('identify');
    id('D');
    a.send({ type: 'CONTEXT_DETECTED', userId: 'B', place: 'Home', demo: false, profile: null });
    a.send({ type: 'FACE_CONFIRM', userId: 'D' });
    expect(ctx().place).toBe('Home');
    expect(face().confirmed).toBeNull();
    a.send({ type: 'CONTEXT_IGNORE' });
    a.send({ type: 'FACE_CONFIRM', userId: 'D' });
    expect(face().confirmed).toBe('D');
    expect(ctx().detected).toBeNull();
  });
  it('blocks a held finger from consenting when a panel changes', () => {
    const d = new DwellEngine();
    const p = { x: 60, y: 60 };
    const rect = { x: 0, y: 0, w: 120, h: 120 };
    const before = { id: 'a', rect, event: { type: 'FACE_OPTION', choice: 'enroll' } as const };
    const after = { id: 'b', rect, event: { type: 'FACE_OPTION', choice: 'agree' } as const };
    d.update(p, [before], 0);
    expect(d.update(p, [before], 800).fired).toBe(before);
    expect(d.update(p, [after], 2500).fired).toBeNull();
    d.update(null, [], 2600);
    d.update(null, [], 3000);
    expect(d.update(p, [after], 3800).fired).toBeNull();
    expect(d.update(p, [after], 4600).fired).toBe(after);
  });
});

function calm() {
  const s = setup();
  s.choose('expressions');
  s.choose('offers');
  s.spell();
  return { ...s, phase: () => s.face().calm.phase };
}

describe('calm offers during spelling', () => {
  it('requires both a sustained estimate and a real spelling problem', () => {
    const { a, guess, phase, push, face } = calm();
    for (let i = 0; i <= 8; i++) guess(i);
    expect(phase()).toBe('idle');
    const now = vi.spyOn(Date, 'now').mockReturnValue(9000);
    try {
      a.send({ type: 'FACE_MISS' });
    } finally {
      now.mockRestore();
    }
    push({ type: 'emotion', label: 'happy', confidence: 1, t: 100 }, 9000);
    expect(face().guess).toBe('sad');
    guess(10, 'fear', true);
    expect(phase()).toBe('idle');
    guess(11, 'angry');
    expect(phase()).toBe('offer');
    a.send({ type: 'CALM', accept: false });
    guess(12);
    expect(phase()).toBe('dismissed');
    a.send({ type: 'CALM', accept: true });
    expect(phase()).toBe('dismissed');
  });
  it('a hand loss can prompt help once the overlay and letter hold are over', () => {
    const { a, guess, phase } = calm();
    guess(0);
    guess(1);
    const now = vi.spyOn(Date, 'now').mockReturnValue(1500);
    try {
      a.send({ type: 'HAND_LOST' });
    } finally {
      now.mockRestore();
    }
    for (let i = 2; i <= 6; i++) guess(i);
    expect(phase()).toBe('idle');
    a.send({ type: 'HAND_BACK' });
    a.send({
      type: 'LETTER_CANDIDATE',
      candidate: { letter: 'D', confidence: 0.9, alternatives: [] },
    });
    guess(7);
    expect(phase()).toBe('idle');
    a.send({ type: 'CANDIDATE_LOST' });
    guess(8);
    expect(phase()).toBe('offer');
    a.send({ type: 'CALM', accept: true });
    expect(phase()).toBe('active');
    for (let i = 9; i <= 16; i++) guess(i, 'neutral');
    expect(phase()).toBe('active');
    guess(17, 'neutral', true);
    expect(phase()).toBe('active');
    guess(18, 'neutral');
    expect(phase()).toBe('idle');
  });
  it('gaps restart the clock, undo suppresses repeats and stop clears all state', () => {
    const { a, guess, phase, face } = calm();
    guess(0);
    guess(1);
    const now = vi.spyOn(Date, 'now').mockReturnValue(2000);
    try {
      a.send({ type: 'FACE_MISS' });
      guess(5);
      guess(6);
      guess(7);
      expect(phase()).toBe('idle');
      now.mockReturnValue(7500);
      a.send({ type: 'FACE_MISS' });
    } finally {
      now.mockRestore();
    }
    for (let i = 8; i <= 11; i++) guess(i);
    a.send({ type: 'CALM', accept: true });
    expect(phase()).toBe('active');
    a.send({ type: 'CALM', accept: false });
    expect(phase()).toBe('dismissed');
    a.send({ type: 'STOP_SHARING' });
    expect(face()).toEqual(FACE_OFF);
  });
  it('sustained guesses outside spelling cannot start an offer', () => {
    const { a, guess, choose, face, spell } = setup();
    choose('expressions');
    choose('offers');
    a.send({ type: 'FACE_MISS' });
    for (let i = 0; i <= 8; i++) guess(i);
    expect(face().calm).toEqual(FACE_OFF.calm);
    choose('indicator');
    expect(face().showGuess).toBe(false);
    choose('expressions');
    spell();
    guess(10);
    expect(face().guess).toBeNull();
    expect(face().offers).toBe(false);
  });
  it('lengthens real pointer and letter confirmation without changing learned dwell', () => {
    const d = new DwellEngine();
    const p = { x: 60, y: 60 };
    const t = [
      { id: 't', rect: { x: 0, y: 0, w: 120, h: 120 }, event: { type: 'SPACE' } as const },
    ];
    d.update(p, t, 0, 1600);
    expect(d.update(p, t, 800, 1600).progress).toBe(0.5);
    expect(d.update(p, t, 1600, 1600).fired).toBe(t[0]);
    expect(d.adaptive.ms).toBe(800);
    const writeTime = (calm: boolean) => {
      const c = new LetterController(
        { id: 'fake', recognize: () => ({ letter: 'D', confidence: 0.99, alternatives: [] }) },
        null,
      );
      const hand = makeHand('point', { cx: 0.25, cy: 0.5 });
      for (let i = 1000; i < 4000; i += 20) {
        if (
          c
            .step(makeFrame(i, [hand]), { signingHand: 'right', screen: 6, calm })
            .events.some((e) => e.type === 'LETTER_CONFIRMED')
        )
          return i;
      }
      throw Error('letter never committed');
    };
    expect(writeTime(true) - writeTime(false)).toBe(500);
  });
});
