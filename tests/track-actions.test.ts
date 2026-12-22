// Object actions on GENERATED card paths: these prove the logic only, never how well real movements are recognised.
import { beforeEach, describe, expect, it } from 'vitest';
import { createActor } from 'xstate';
import { DollarRecognizer } from '../src/recognition/dollarP';
import {
  PROTOTYPE_MODEL,
  TrackActionRecognizer,
  classifyPath,
  modelFromTemplates,
  templatesFile,
  type TrackActionStep,
} from '../src/cards/trackActions';
import { ACTION_MAP, receiveAction, resetActions } from '../src/nlp/remoteAction';
import { signScribeMachine } from '../src/state/machine';
import type { Track } from '../src/cards/sort';

const H = 0.2; // card height in picture units
const track = (x: number, y: number, id = 1): Track => ({
  id,
  box: { x: x - 0.07, y: y - H / 2, w: 0.14, h: H },
  hits: 10,
  missed: 0,
  classId: 0,
  share: 1,
  score: 0.9,
  speed: 0,
  bornAt: 0,
});

/** a still card, then `move(u)` for u in 0..1 over `ms`, then still again; returns every step's result */
function run(
  move: (u: number) => [number, number],
  ms = 700,
  rec = new TrackActionRecognizer(),
  noise = 0,
  seed = 1,
) {
  let r = seed;
  const rnd = () => ((r = (r * 16807) % 2147483647) / 2147483647 - 0.5) * noise;
  const out: TrackActionStep[] = [];
  let t = 0;
  const dt = 33;
  const [x0, y0] = move(0);
  for (; t < 500; t += dt) out.push(rec.step([track(x0 + rnd(), y0 + rnd())], t));
  const t0 = t;
  for (; t <= t0 + ms; t += dt) {
    const [x, y] = move((t - t0) / ms);
    out.push(rec.step([track(x + rnd(), y + rnd())], t));
  }
  const [x1, y1] = move(1);
  for (const end = t + 600; t < end; t += dt)
    out.push(rec.step([track(x1 + rnd(), y1 + rnd())], t));
  return out;
}
const found = (steps: TrackActionStep[]) =>
  steps.filter((s) => s.action).map((s) => s.action!.name);

// camera coordinates: the picture is mirrored on screen, so the person's "right" is DECREASING x
const swipeRight = (u: number): [number, number] => [0.75 - 0.5 * u, 0.5];
const swipeLeft = (u: number): [number, number] => [0.25 + 0.5 * u, 0.5];
const circle = (u: number): [number, number] => [
  0.5 + 0.18 * Math.cos(2 * Math.PI * u),
  0.5 + 0.18 * Math.sin(2 * Math.PI * u),
];
const shake = (u: number): [number, number] => {
  const k = u * 6;
  return [0.5, 0.4 + 0.2 * Math.abs(((k + 1) % 2) - 1)];
};

describe('object actions from a card path ($P)', () => {
  it.each([
    ['swipe_right', swipeRight],
    ['circle', circle],
    ['shake', shake],
  ] as const)('recognises a generated %s exactly once', (name, path) => {
    const got = found(run(path));
    expect(got).toEqual([name]);
  });
  it('still recognises them with a little box jitter', () => {
    expect(found(run(swipeRight, 700, undefined, 0.003))).toEqual(['swipe_right']);
    expect(found(run(circle, 900, undefined, 0.003, 7))).toEqual(['circle']);
    expect(found(run(shake, 900, undefined, 0.003, 3))).toEqual(['shake']);
  });
  it('a swipe to the LEFT is not "next"', () => {
    expect(found(run(swipeLeft))).toEqual([]);
  });
  it('a card held still for 60 s gives no action (only jitter)', () => {
    const rec = new TrackActionRecognizer();
    let r = 3;
    const rnd = () => ((r = (r * 16807) % 2147483647) / 2147483647 - 0.5) * 0.006;
    let n = 0;
    for (let t = 0; t < 60_000; t += 33)
      if (rec.step([track(0.5 + rnd(), 0.5 + rnd())], t).action) n++;
    expect(n).toBe(0);
  });
  it('a card brought into view while moving is not a movement (no hold before it)', () => {
    const rec = new TrackActionRecognizer();
    const steps: TrackActionStep[] = [];
    for (let t = 0; t <= 700; t += 33) steps.push(rec.step([track(0.9 - 0.6 * (t / 700), 0.5)], t));
    for (let t = 733; t < 1400; t += 33) steps.push(rec.step([track(0.3, 0.5)], t));
    expect(found(steps)).toEqual([]);
  });
  it('a tiny movement is too small, a very long one is dropped', () => {
    const small = run((u) => [0.5 - 0.15 * u, 0.5], 600);
    expect(found(small)).toEqual([]);
    expect(small.some((s) => s.rejected === 'too-small')).toBe(true);
    const long = run(circle, 4500);
    expect(found(long)).toEqual([]);
    expect(long.some((s) => s.rejected === 'too-long')).toBe(true);
  });
  it('the card leaving the picture cancels the movement', () => {
    const rec = new TrackActionRecognizer();
    for (let t = 0; t < 500; t += 33) rec.step([track(0.7, 0.5)], t);
    for (let t = 500; t < 800; t += 33) rec.step([track(0.7 - (t - 500) / 600, 0.5)], t);
    expect(rec.step([], 833)).toMatchObject({ state: 'moving', action: null }); // one missed detection is not the end
    expect(rec.step([], 1600)).toMatchObject({ state: 'idle', action: null }); // gone for longer than gapMs
  });
  it.each([
    ['swipe_right', swipeRight],
    ['circle', circle],
    ['shake', shake],
  ] as const)(
    'a slow detector (5 updates a second, every 7th one missed, a new track id on the way) still gives one %s',
    (name, path) => {
      const rec = new TrackActionRecognizer();
      const steps: TrackActionStep[] = [];
      let k = 0;
      for (let t = 0; t < 4500; t += 200) {
        const [x, y] = path(Math.min(1, Math.max(0, (t - 1100) / 1600)));
        steps.push(rec.step(++k % 7 === 0 ? [] : [track(x, y, t < 1900 ? 1 : 2)], t));
      }
      expect(found(steps)).toEqual([name]);
    },
  );
  it('the path is measured in picture heights: a round circle in a 16:9 picture stays round', () => {
    const rec = new TrackActionRecognizer();
    const steps: TrackActionStep[] = [];
    for (let t = 0; t < 2500; t += 100) {
      const [x, y] = circle(Math.min(1, Math.max(0, (t - 700) / 1000)));
      steps.push(rec.step([track(0.5 + (x - 0.5) / (16 / 9), y)], t, 16 / 9));
    }
    const seg = steps.find((q) => q.segment)!.segment!;
    const span = (i: 0 | 1) =>
      Math.max(...seg.map((q) => q[i])) - Math.min(...seg.map((q) => q[i]));
    expect(span(0) / span(1)).toBeGreaterThan(0.85);
    expect(span(0) / span(1)).toBeLessThan(1.15);
    expect(found(steps)).toEqual(['circle']);
  });
  it('prototype templates are marked as demo, so the feedback says so', () => {
    expect(run(circle).find((s) => s.action)!.action).toMatchObject({
      kind: 'object',
      source: 'cards',
      demo: true,
    });
  });
  it('classifyPath matches the prototypes to themselves', () => {
    const rec = new DollarRecognizer(PROTOTYPE_MODEL);
    const pts = Array.from({ length: 20 }, (_, i) => ({ x: 1 - i / 19, y: 0 }));
    expect(classifyPath(rec, pts)?.name).toBe('swipe_right');
  });
});

describe('object actions in the app (screen 10)', () => {
  beforeEach(() => resetActions());
  const toCards = () => {
    const a = createActor(signScribeMachine).start();
    for (const e of ['WAKE', 'CHECKS_PASSED', 'YES', 'YES', 'YES'] as const) a.send({ type: e });
    a.send({ type: 'CHOOSE_METHOD', method: 'card' });
    a.send({ type: 'YES' });
    return a;
  };
  it('each action is mapped to one function', () => {
    expect(ACTION_MAP['object:swipe_right']).toEqual({ type: 'YES' });
    expect(ACTION_MAP['object:circle']).toEqual({ type: 'CARD_CONFIRM' });
    expect(ACTION_MAP['object:shake']).toEqual({ type: 'CARD_REMOVE_LAST' });
  });
  it('circle adds the held card, shake takes it back, undo puts it back, swipe right goes to review', () => {
    const a = toCards();
    expect(a.getSnapshot().value).toBe('cards');
    a.send({ type: 'CARD_CANDIDATE', candidate: { word: 'Doctor', confidence: 0.9, trackId: 1 } });
    a.send({ type: 'CARD_CONFIRM' });
    expect(a.getSnapshot().context.words).toEqual(['DOCTOR']);
    a.send({ type: 'CARD_REMOVE_LAST' });
    expect(a.getSnapshot().context.words).toEqual([]);
    expect(a.getSnapshot().context.removedWord).toBe('DOCTOR');
    a.send({ type: 'CARD_RESTORE' });
    expect(a.getSnapshot().context.words).toEqual(['DOCTOR']);
    expect(a.getSnapshot().context.removedWord).toBeNull();
    a.send({ type: 'YES' });
    expect(a.getSnapshot().value).toBe('review');
  });
  it('circle with no card held does nothing; the same action twice within 2.5 s fires once', () => {
    const a = toCards();
    a.send({ type: 'CARD_CONFIRM' });
    expect(a.getSnapshot().context.words).toEqual([]);
    const p = {
      type: 'action' as const,
      kind: 'object' as const,
      name: 'shake',
      score: 0.9,
      source: 'cards',
      demo: false,
    };
    expect(receiveAction(p, 1000)).toEqual({ type: 'CARD_REMOVE_LAST' });
    expect(receiveAction(p, 2000)).toBeNull();
    expect(receiveAction({ ...p, score: 0.3 }, 9000)).toBeNull(); // weak: shown, ignored
  });
});

describe('recorded templates file', () => {
  it('round-trips: recorded takes -> file -> model the recogniser uses', () => {
    const takes = [
      {
        label: 'circle' as const,
        points: Array.from(
          { length: 12 },
          (_, i) => [Math.cos(i / 2), Math.sin(i / 2)] as [number, number],
        ),
      },
    ];

    const f = templatesFile(takes, 'p1');
    expect(f).toMatchObject({
      format: 'signscribe-dollarpy-templates',
      synthetic: false,
      templates: [{ label: 'circle' }],
    });
    const m = modelFromTemplates(JSON.parse(JSON.stringify(f)));
    expect(m.templates).toHaveLength(1);
    expect(() => modelFromTemplates({ format: 'x' })).toThrow();
  });
});
