import { MOTION_CONFIG } from '../recognition/letterController';
import { MotionSegmenter, type MotionReject } from '../recognition/motionSegment';
import { DollarRecognizer, type DollarModel } from '../recognition/dollarP';
import { LM, dist, fullyInFrame, palmSize, px } from '../vision/landmarks';
import type { HandFrame, HandObs, Pt } from '../vision/types';

/**
 * Body actions (Phase IV, E4) recorded and tested in the browser: `/?actions=1`. The movement is cut out by the same
 * `MotionSegmenter` as in the Python tool (tests/fixtures/motion-golden.json keeps the two equal), and the files have the
 * same format, so tools/dollarpy/evaluate_actions.py and classify_live.py --no-pose read them.
 * Pure: fed with hand frames, so the rules are tested without a camera (tests/actions-guide.test.ts).
 */
export const ACTIONS = ['wave', 'hand_on_chest', 'raise_hand'] as const;
export type Action = (typeof ACTIONS)[number];
export const isAction = (v: unknown): v is Action => ACTIONS.includes(v as Action);

export interface Take {
  label: Action;
  /** fingertip path in picture units (0..1, not mirrored), as in the Python files */
  points: [number, number][];
}

export const GUIDE = {
  /** the hand must rest this long before "go" */
  holdMs: 900,
  /** slower than this (palm sizes per second) counts as resting */
  stillSpeed: 0.6,
  /** no hand for longer than this = the hand is down; a shorter gap is a missed frame */
  goneMs: 450,
  /** after "go": no movement for this long = nothing happened, ask again */
  goMs: 8000,
  minScore: 0.6,
} as const;

export type Problem =
  MotionReject | 'left-picture' | 'nothing' | 'not-a-wave' | 'not-raised' | 'not-to-chest';

export const ADVICE: Record<Problem, string> = {
  'no-hold': 'Hold your hand still first, then move.',
  'slow-rise': 'Start the movement faster.',
  'too-long': 'Too long. Finish within 2 seconds, then hold still.',
  'too-short': 'Too short. Make the movement a little longer.',
  'too-small': 'Too small. Make the movement bigger.',
  'left-picture': 'Your hand left the picture. Sit a bit further back.',
  nothing: 'I saw no movement. Try again after GO.',
  'not-a-wave': 'That did not look like a wave. Move your hand left and right 2 or 3 times.',
  'not-raised': 'Your hand did not go up enough. Raise it above your head.',
  'not-to-chest':
    'Your hand did not move to your chest. Start beside your shoulder and end on your chest.',
};

/** Does the path do what the label says? Only protects the label of a recording; it is NOT used in the live test. */
export function plausible(label: Action, path: Pt[], palm: number): Problem | null {
  const a = path[0]!;
  const b = path[path.length - 1]!;
  const up = (a.y - b.y) / palm;
  if (label === 'wave') {
    // count changes of the sideways direction that are larger than a third of a palm
    let turns = 0;
    let dir = 0;
    let far = a.x;
    for (const p of path) {
      if (dir >= 0 && p.x > far) far = p.x;
      else if (dir <= 0 && p.x < far) far = p.x;
      if (Math.abs(p.x - far) > palm / 3) {
        const d = p.x > far ? 1 : -1;
        if (dir !== 0) turns++;
        dir = d;
        far = p.x;
      } else if (dir === 0 && Math.abs(p.x - a.x) > palm / 3) {
        dir = p.x > a.x ? 1 : -1;
        far = p.x;
      }
    }
    return turns >= 2 ? null : 'not-a-wave';
  }
  if (label === 'raise_hand') return up >= 0.8 ? null : 'not-raised';
  return up < 0.5 && dist(a, b) / palm >= 0.6 ? null : 'not-to-chest';
}

export type Phase =
  | { kind: 'show' } // no hand yet
  | { kind: 'hold'; progress: number }
  | { kind: 'go'; moving: boolean }
  | { kind: 'lower' }; // finished, wait until the hand is down

export type GuideEvent =
  | { type: 'go' }
  | { type: 'movement'; points: [number, number][]; path: Pt[]; palm: number }
  | { type: 'problem'; problem: Problem };

/**
 * One repeat at a time: show the hand, hold it still, GO, move, hold still, take the hand down. Between two repeats the
 * hand has to leave the picture: otherwise its way back would be cut out as one more movement.
 */
export class Guide {
  phase: Phase = { kind: 'show' };
  private readonly seg = new MotionSegmenter(MOTION_CONFIG);
  private stillSince: number | null = null;
  private lastSeen = -Infinity;
  private lastTip: { p: Pt; t: number } | null = null;
  private lastWrist: Pt | null = null;
  private goAt = 0;

  restart(): void {
    this.phase = { kind: 'show' };
    this.seg.reset();
    this.stillSince = null;
    this.lastTip = null;
    this.lastWrist = null;
  }

  /** with two hands in the picture: stay with the one that was followed before */
  private pick(f: HandFrame): HandObs | undefined {
    const from = this.lastWrist;
    if (!from) return f.hands[0];
    return [...f.hands].sort(
      (a, b) => dist(a.landmarks[LM.WRIST]!, from) - dist(b.landmarks[LM.WRIST]!, from),
    )[0];
  }

  step(f: HandFrame): GuideEvent | null {
    const hand = this.pick(f);
    const t = f.t;
    if (!hand) {
      if (t - this.lastSeen < GUIDE.goneMs) return null;
      const was = this.phase;
      if (was.kind === 'show') return null;
      this.restart();
      return was.kind === 'go' && was.moving ? { type: 'problem', problem: 'left-picture' } : null;
    }
    this.lastSeen = t;
    this.lastWrist = hand.landmarks[LM.WRIST]!;
    if (this.phase.kind === 'lower') return null;
    const tip = px(hand, LM.INDEX_TIP, f.width, f.height);
    const palm = palmSize(hand, f.width, f.height) || 1;
    const step = this.seg.feed(t, tip.x, tip.y, palm);
    if (this.phase.kind !== 'go') {
      const speed =
        this.lastTip && t > this.lastTip.t
          ? dist(tip, this.lastTip.p) / palm / ((t - this.lastTip.t) / 1000)
          : 0;
      this.lastTip = { p: tip, t };
      if (speed > GUIDE.stillSpeed || !fullyInFrame(hand)) this.stillSince = null;
      else this.stillSince ??= t;
      const held = this.stillSince === null ? 0 : t - this.stillSince;
      if (held < GUIDE.holdMs) {
        this.phase = { kind: 'hold', progress: held / GUIDE.holdMs };
        return null;
      }
      this.phase = { kind: 'go', moving: false };
      this.goAt = t;
      return { type: 'go' };
    }
    if (step.segment) {
      this.finish();
      const path = step.segment.path;
      return {
        type: 'movement',
        points: path.map((p) => [p.x / f.width, p.y / f.height]),
        path,
        palm,
      };
    }
    // before the movement a refused start is only a twitch; a movement that was cut off is told
    if (step.rejected && step.rejected !== 'no-hold' && step.rejected !== 'slow-rise') {
      this.finish();
      return { type: 'problem', problem: step.rejected };
    }
    this.phase = { kind: 'go', moving: step.state === 'moving' };
    if (step.state === 'idle' && t - this.goAt > GUIDE.goMs) {
      this.finish();
      return { type: 'problem', problem: 'nothing' };
    }
    return null;
  }

  private finish(): void {
    this.seg.reset();
    this.phase = { kind: 'lower' };
  }
}

/** Every movement in the picture without any guidance, for the false triggers while somebody just sits there. */
export class FreeWatch {
  private readonly seg = new MotionSegmenter(MOTION_CONFIG);
  private last = -Infinity;
  step(f: HandFrame): [number, number][] | null {
    const hand = f.hands[0];
    if (!hand) {
      if (f.t - this.last > GUIDE.goneMs) this.seg.reset();
      return null;
    }
    this.last = f.t;
    const tip = px(hand, LM.INDEX_TIP, f.width, f.height);
    const s = this.seg.feed(f.t, tip.x, tip.y, palmSize(hand, f.width, f.height)).segment;
    return s ? s.path.map((p) => [p.x / f.width, p.y / f.height]) : null;
  }
}

// ---- files (the format of tools/dollarpy/dollar_logic.py save_templates / load_templates)

export const actionsFile = (takes: Take[], synthetic = false) => ({
  format: 'signscribe-dollarpy-templates',
  version: 2,
  alphabet: 'asl',
  landmark: LM.INDEX_TIP,
  pose_parts: [],
  synthetic,
  templates: takes.map((t) => ({
    label: t.label,
    points: t.points.map(([x, y]) => [+x.toFixed(5), +y.toFixed(5)]),
  })),
});

export function parseActionsFile(raw: unknown): Take[] {
  const f = raw as { format?: string; templates?: Take[] } | null;
  if (f?.format !== 'signscribe-dollarpy-templates' || !Array.isArray(f.templates))
    throw new Error('this is not a SignScribe templates file');
  const takes = f.templates.filter(
    (t) => isAction(t.label) && Array.isArray(t.points) && t.points.length >= 5,
  );
  if (!takes.length) throw new Error('no body actions in this file');
  return takes.map((t) => ({ label: t.label, points: t.points }));
}

// ---- recognition ($P, src/recognition/dollarP.ts)

export function recognizerOf(takes: Take[]): DollarRecognizer | null {
  if (!takes.length) return null;
  const model: DollarModel = {
    format: 'signscribe-model',
    version: 1,
    type: 'dollarP',
    landmark: LM.INDEX_TIP,
    n: 32,
    templates: takes,
    meta: {} as DollarModel['meta'],
  };
  return new DollarRecognizer(model);
}

/** the action the app would report, or null when the match is too weak */
export function classify(
  rec: DollarRecognizer,
  points: [number, number][],
): { best: Action | null; score: number; accepted: Action | null } {
  const g = rec.recognize(points.map(([x, y]) => ({ x, y })));
  const best = g && isAction(g.letter) ? g.letter : null;
  const score = g?.score ?? 0;
  return { best, score, accepted: score >= GUIDE.minScore ? best : null };
}

export interface Confusion {
  people: number;
  tested: number;
  /** below the live threshold */
  weak: number;
  counts: Record<Action, Record<Action | 'none', number>>;
}

/** Each person is tested with templates of the OTHER people only (like evaluate_actions.py). Needs two people. */
export function leaveOnePersonOut(people: Record<string, Take[]>): Confusion | null {
  const names = Object.keys(people).filter((n) => people[n]!.length > 0);
  if (names.length < 2) return null;
  const row = () => ({ wave: 0, hand_on_chest: 0, raise_hand: 0, none: 0 });
  const out: Confusion = {
    people: names.length,
    tested: 0,
    weak: 0,
    counts: { wave: row(), hand_on_chest: row(), raise_hand: row() },
  };
  for (const name of names) {
    const rec = recognizerOf(names.filter((n) => n !== name).flatMap((n) => people[n]!))!;
    for (const take of people[name]!) {
      const c = classify(rec, take.points);
      out.tested++;
      if (!c.accepted) out.weak++;
      out.counts[take.label][c.best ?? 'none']++;
    }
  }
  return out;
}
