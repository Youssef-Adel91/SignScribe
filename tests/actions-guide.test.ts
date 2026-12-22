import { describe, expect, it, vi } from 'vitest';
import {
  LETTERS,
  Guide,
  FreeWatch,
  WaveWatch,
  actionsFile,
  classify,
  leaveOnePersonOut,
  parseActionsFile,
  plausible,
  recognizerOf,
  type Action,
  type GuideEvent,
  type Take,
} from '../src/actions/guide';
import { LETTERS_KEY, ownMovingLetters, savePeople } from '../src/actions/storage';
import { LetterController } from '../src/recognition/letterController';
import { makeFrame, makeHand } from '../src/vision/testing/fixtures';

/** SYNTHETIC hands on made-up paths: proves the logic, not how well real people are recognised */
type P = [number, number];
const ease = (u: number) => 0.5 - 0.5 * Math.cos(Math.PI * u);
const line =
  (a: P, b: P) =>
  (u: number): P => [a[0] + (b[0] - a[0]) * ease(u), a[1] + (b[1] - a[1]) * ease(u)];
const PATHS: Record<Exclude<Action, 'J' | 'Z'>, (u: number, k?: number) => P> = {
  wave: (u, k = 1) => [0.3 + 0.07 * k * Math.sin(2 * Math.PI * 2.5 * u), 0.5],
  hand_on_chest: (u, k = 1) => line([0.28, 0.45], [0.48, 0.45 + 0.27 * k])(u),
  raise_hand: (u, k = 1) => line([0.45, 0.72], [0.4, 0.72 - 0.45 * k])(u),
};
/** a drawn Z, inside the signing side of the picture */
const zPath = (k: number): P[] => {
  const c: P[] = [
    [0.2, 0.4],
    [0.2 + 0.15 * k, 0.4],
    [0.2, 0.4 + 0.25 * k],
    [0.2 + 0.15 * k, 0.4 + 0.25 * k],
  ];
  return Array.from({ length: 31 }, (_, n) => {
    const i = Math.min(2, Math.floor(n / 10));
    const v = (n - i * 10) / 10;
    return [c[i]![0] + (c[i + 1]![0] - c[i]![0]) * v, c[i]![1] + (c[i + 1]![1] - c[i]![1]) * v];
  });
};
class Sim {
  t = 1000;
  events: GuideEvent[] = [];
  constructor(readonly g: Guide) {}
  hand(ms: number, at: (u: number) => P | null) {
    for (let i = 0; i * 33 < ms; i++, this.t += 33) {
      const p = at((i * 33) / ms);
      const e = this.g.step(
        makeFrame(this.t, p ? [makeHand('open', { cx: p[0], cy: p[1], size: 0.16 })] : []),
      );
      if (e) this.events.push(e);
    }
  }
  repeat(path: (u: number) => P, ms = 1100) {
    this.hand(1300, () => path(0));
    this.hand(ms, path);
    this.hand(600, () => path(1));
  }
  down() {
    this.hand(900, () => null);
  }
  moves() {
    return this.events.filter((e) => e.type === 'movement');
  }
}

describe('guided repeats', () => {
  it.each(['wave', 'hand_on_chest', 'raise_hand'] as const)(
    '%s: five repeats give exactly five movements that fit the label',
    (a) => {
      const s = new Sim(new Guide());
      for (let i = 0; i < 5; i++) {
        s.repeat((u) => PATHS[a](u), 1400);
        s.down();
      }
      expect(s.moves()).toHaveLength(5);
      for (const m of s.moves()) expect(plausible(a, m.path, m.palm)).toBeNull();
      expect(s.events.filter((e) => e.type === 'go')).toHaveLength(5);
    },
  );
  it('the way back of the hand is never a second movement', () => {
    const s = new Sim(new Guide());
    s.repeat((u) => PATHS.raise_hand(u));
    s.hand(1500, () => PATHS.raise_hand(1));
    s.hand(900, (u) => PATHS.raise_hand(1 - u));
    s.hand(1500, () => PATHS.raise_hand(0));
    expect(s.moves()).toHaveLength(1);
    expect(s.g.phase.kind).toBe('lower');
    s.down();
    expect(s.g.phase.kind).toBe('show');
  });
  it('a moving hand gets no GO, and two missed frames do not end a movement', () => {
    const s = new Sim(new Guide());
    s.hand(3000, (u) => [0.3 + 0.3 * u + 0.05 * Math.sin(30 * u), 0.5]);
    expect(s.events).toEqual([]);
    s.down();
    s.hand(1300, () => PATHS.raise_hand(0));
    s.hand(1000, (u) => (u > 0.5 && u < 0.56 ? null : PATHS.raise_hand(u)));
    s.hand(600, () => PATHS.raise_hand(1));
    expect(s.moves()).toHaveLength(1);
  });
  it('says what was wrong', () => {
    const problem = (run: (s: Sim) => void) => {
      const s = new Sim(new Guide());
      run(s);
      return s.events.filter((e) => e.type === 'problem').map((e) => e.problem);
    };
    expect(problem((s) => s.repeat((u) => PATHS.wave(2 * u), 3500))).toEqual(['too-long']);
    expect(
      problem((s) => {
        s.hand(1300, () => PATHS.raise_hand(0));
        s.hand(500, (u) => PATHS.raise_hand(u / 2));
        s.down();
      }),
    ).toEqual(['left-picture']);
    expect(problem((s) => s.hand(12000, () => PATHS.wave(0)))).toEqual(['nothing']);
  });
  it('a movement that does not fit the label is not recorded', () => {
    const path = (a: Action) => {
      const s = new Sim(new Guide());
      s.repeat((u) => PATHS[a](u), 1400);
      return s.moves()[0]!;
    };
    const wave = path('wave');
    const chest = path('hand_on_chest');
    const raise = path('raise_hand');
    expect(plausible('wave', chest.path, chest.palm)).toBe('not-a-wave');
    expect(plausible('raise_hand', chest.path, chest.palm)).toBe('not-raised');
    expect(plausible('hand_on_chest', raise.path, raise.palm)).toBe('not-to-chest');
    expect(plausible('raise_hand', wave.path, wave.palm)).toBe('not-raised');
  });
});

const person = (k: number): Take[] =>
  (['wave', 'hand_on_chest', 'raise_hand'] as const).flatMap((label) =>
    [1, 0.95, 1.05].map((j) => {
      const s = new Sim(new Guide());
      s.repeat((u) => PATHS[label](u, k * j), 1400);
      return { label, points: s.moves()[0]!.points };
    }),
  );

describe('compare and test', () => {
  it('leave-one-person-out counts every movement once, and needs two people', () => {
    expect(leaveOnePersonOut({ a: person(1) })).toBeNull();
    const c = leaveOnePersonOut({ a: person(1), b: person(0.85) })!;
    expect(c.people).toBe(2);
    expect(c.tested).toBe(18);
    expect(
      c.counts.wave.wave + c.counts.hand_on_chest.hand_on_chest + c.counts.raise_hand.raise_hand,
    ).toBe(18);
  });
  it('free watching finds an action without guidance and nothing in a still hand', () => {
    const rec = recognizerOf(person(1))!;
    const w = new FreeWatch();
    const seen: (string | null)[] = [];
    const s = { t: 0 };
    const feed = (ms: number, at: (u: number) => P) => {
      for (let i = 0; i * 33 < ms; i++, s.t += 33) {
        const [cx, cy] = at((i * 33) / ms);
        const m = w.step(makeFrame(s.t, [makeHand('open', { cx, cy, size: 0.16 })]));
        if (m) seen.push(classify(rec, m).accepted);
      }
    };
    feed(4000, () => [0.3, 0.5]);
    expect(seen).toEqual([]);
    feed(1400, (u) => PATHS.wave(u));
    feed(600, () => PATHS.wave(1));
    expect(seen).toEqual(['wave']);
  });
  describe('a natural wave (seen on camera: 3 s long, the hand goes down right after it)', () => {
    const run = (ms: number, at: (u: number) => P, pose: 'open' | 'point' = 'open', fps = 20) => {
      const w = new WaveWatch(recognizerOf([...person(1), ...person(0.85)])!);
      let hits = 0;
      let t = 0;
      for (; t < ms; t += 1000 / fps) {
        const [cx, cy] = at(t / ms);
        if (w.step(makeFrame(t, [makeHand(pose, { cx, cy, size: 0.16 })]))) hits++;
      }
      for (const end = t + 900; t < end; t += 1000 / fps) if (w.step(makeFrame(t, []))) hits++;
      return hits;
    };
    const long = (u: number): P => [0.3 + 0.07 * Math.sin(2 * Math.PI * 3 * u), 0.5];
    it('fires once, without a hold, also at 8 pictures per second', () => {
      expect(run(3200, long)).toBe(1);
      expect(run(3200, long, 'open', 8)).toBe(1);
    });
    it('a wave that goes on for 8 s still counts once', () => {
      expect(run(8000, (u) => long(u * 2.5))).toBe(1);
    });
    it('not for a pointing hand, a still hand, an up-and-down hand or one swing', () => {
      expect(run(3200, long, 'point')).toBe(0);
      expect(run(3200, () => [0.3, 0.5])).toBe(0);
      expect(run(3200, (u) => [0.3, 0.5 + 0.1 * Math.sin(6 * Math.PI * u)])).toBe(0);
      expect(run(3200, (u) => [0.3 + 0.07 * Math.sin(2 * Math.PI * u), 0.5])).toBe(0);
    });
  });
  describe('the moving letters J and Z', () => {
    const J = (k: number): [number, number][] =>
      Array.from({ length: 30 }, (_, i) => {
        const u = i / 29;
        const a = Math.PI * Math.max(0, (u - 0.6) / 0.4);
        return [
          0.5 - 0.06 * k * (1 - Math.cos(a)) * 0.5,
          0.3 + 0.25 * k * Math.min(1, u / 0.6) + 0.04 * Math.sin(a),
        ];
      });
    const Z = (k: number): [number, number][] => {
      const c: P[] = [
        [0.4, 0.3],
        [0.4 + 0.15 * k, 0.3],
        [0.4, 0.3 + 0.25 * k],
        [0.4 + 0.15 * k, 0.3 + 0.25 * k],
      ];
      return Array.from({ length: 31 }, (_, i) => {
        const s = Math.min(2, Math.floor(i / 10));
        const v = (i - s * 10) / 10;
        return [c[s]![0] + (c[s + 1]![0] - c[s]![0]) * v, c[s]![1] + (c[s + 1]![1] - c[s]![1]) * v];
      });
    };
    const takes = (k: number): Take[] => [
      { label: 'J', points: J(k) },
      { label: 'Z', points: Z(k) },
    ];
    it('are told apart between two people and kept out of the body actions', () => {
      const r = leaveOnePersonOut({ a: takes(1), b: takes(0.8) }, LETTERS)!;
      expect(r.tested).toBe(4);
      expect(r.counts.J?.J).toBe(2);
      expect(r.counts.Z?.Z).toBe(2);
      expect(parseActionsFile(actionsFile(takes(1)), LETTERS)).toHaveLength(2);
      expect(() => parseActionsFile(actionsFile(takes(1)))).toThrow();
    });
    it('?jz=1 gives the spelling screens these recordings, only with both letters', () => {
      const kept = new Map<string, string>();
      vi.stubGlobal('localStorage', {
        getItem: (k: string) => kept.get(k) ?? null,
        setItem: (k: string, v: string) => void kept.set(k, v),
      });
      savePeople({ a: takes(1).slice(0, 1) }, LETTERS_KEY);
      expect(ownMovingLetters('?jz=1')).toBeNull();
      savePeople({ a: takes(1) }, LETTERS_KEY);
      expect(ownMovingLetters('')).toBeNull();
      const rec = ownMovingLetters('?jz=1')!;
      const g = rec.recognize(Z(0.8).map(([x, y]) => ({ x: x * 1280, y: y * 720 })));
      expect(g?.letter).toBe('Z');
      vi.unstubAllGlobals();
    });
  });
  it('a Z is written although the spelling screen goes 6 -> 7 -> 6 while it is drawn', () => {
    const own = recognizerOf([
      { label: 'Z', points: zPath(1).map(([x, y]) => [x * 1280, y * 720]) },
    ]);
    const c = new LetterController(null, own);
    const written: string[] = [];
    let t = 0;
    const go = ([cx, cy]: P, screen: number) => {
      const r = c.step(makeFrame((t += 33), [makeHand('point', { cx, cy, size: 0.16 })]), {
        screen,
        signingHand: 'right',
        dwell: 'auto',
      } as unknown as Parameters<LetterController['step']>[1]);
      for (const e of r.events) if (e.type === 'LETTER_CONFIRMED') written.push(e.letter);
    };
    const z = zPath(0.9);
    // the guess "D" opens screen 7 while the hand rests, and the first movement closes it
    for (let i = 0; i < 24; i++) go(z[0]!, i < 12 ? 6 : 7);
    for (let i = 0; i < 42; i++) go(z[Math.round((i / 41) * 30)]!, i < 3 ? 7 : 6);
    for (let i = 0; i < 14; i++) go(z[30]!, 6);
    expect(written).toEqual(['Z']);
  });
  it('the file is the one of the Python tools and can be read back', () => {
    const f = actionsFile(person(1));
    expect(f).toMatchObject({
      format: 'signscribe-dollarpy-templates',
      version: 2,
      landmark: 8,
      synthetic: false,
    });
    expect(parseActionsFile(JSON.parse(JSON.stringify(f)))).toHaveLength(9);
    expect(() => parseActionsFile({ templates: [] })).toThrow(/not a SignScribe/);
  });
});
