import { DollarRecognizer, type DollarModel, type Pt } from '../recognition/dollarP';
import type { ActionPush } from '../nlp/protocol';
import type { Track } from './sort';

/**
 * Object actions (Phase IV, rubric row "Action Recognition using $1 for Objects and Skeleton", objects half).
 *
 * The path of a tracked picture card is a gesture. The centre of the largest card track is followed; a movement is cut
 * out with the hold-move-hold rule (the card must be still, then move, then be still again) and matched with $P
 * (src/recognition/dollarP.ts) against templates:
 *   swipe_right  a horizontal stroke          -> next (go to the review screen)
 *   circle       a loop                       -> confirm (add the card that is being held, now)
 *   shake        an up-and-down shake         -> cancel (take the last word back; undo is offered)
 * $P matches point CLOUDS, so the order of the points is lost: a left-right shake would look like a swipe. That is why the
 * shake is vertical (an up-and-down nod of the card) and the swipe horizontal; their clouds differ.
 *
 * The built-in templates below are GEOMETRIC PROTOTYPES (a drawn line, circle and zigzag), not recordings of people: they
 * only prove the logic. Real templates are recorded with the card (tools/dollarpy/README.md, "Object actions") and loaded
 * with setModel(); they are data and never committed. All numbers are heuristics, not measured on people.
 */

export const OBJECT_ACTIONS = ['swipe_right', 'circle', 'shake'] as const;
export type ObjectAction = (typeof OBJECT_ACTIONS)[number];

export const TRACK_ACTION = {
  /** card heights per second: faster than this and a movement starts */
  startSpeed: 1.2,
  /** slower than this for `endMs` and the movement has ended */
  stopSpeed: 0.4,
  endMs: 200,
  /** the card must have been still this long before a movement may start (it is not just being brought in) */
  holdBeforeMs: 250,
  /** and must get fast within this long after that hold */
  riseMs: 300,
  minMs: 250,
  maxMs: 2500,
  /** path length in card heights */
  minLength: 1.2,
  /** below this a match is reported with its score but the app ignores it (src/nlp/remoteAction.ts) */
  minScore: 0.6,
} as const;

const N = 32;
const line = (n = N): [number, number][] => Array.from({ length: n }, (_, i) => [i / (n - 1), 0]);
const circle = (n = N, turns = 1): [number, number][] =>
  Array.from({ length: n }, (_, i) => {
    const a = (2 * Math.PI * turns * i) / (n - 1);
    return [Math.cos(a), Math.sin(a)];
  });
const zigzag = (n = N, swings = 3): [number, number][] =>
  Array.from({ length: n }, (_, i) => {
    const u = (i / (n - 1)) * swings * 2; // triangle wave: 0..1..0..1
    const tri = Math.abs(((u + 1) % 2) - 1);
    return [0.04 * Math.sin(i), tri];
  });

/** the geometric prototypes (see the note at the top) */
export const PROTOTYPE_MODEL: DollarModel = {
  format: 'signscribe-model',
  version: 1,
  type: 'dollarP',
  landmark: 0,
  n: N,
  templates: [
    { label: 'swipe_right', points: line() },
    {
      label: 'swipe_right',
      points: line().map(([x, y], i) => [x, y + 0.05 * Math.sin(i / 4)] as [number, number]),
    },
    { label: 'circle', points: circle() },
    { label: 'circle', points: circle(N, 1.15) },
    { label: 'shake', points: zigzag() },
    { label: 'shake', points: zigzag(N, 2) },
  ],
  meta: {
    alphabet: 'object-actions',
    dataset: 'geometric prototypes (not recorded from people)',
    synthetic: true,
  } as never,
};

interface Sample {
  t: number;
  x: number;
  y: number;
  h: number;
}

export interface TrackActionStep {
  state: 'idle' | 'moving';
  /** set on the update a movement was recognised */
  action: ActionPush | null;
  /** set on the update a movement was dropped */
  rejected: 'too-short' | 'too-small' | 'too-long' | 'no-match' | null;
  /** the card centre path of a finished movement that was long enough (also when it matched nothing): for recording */
  segment?: [number, number][];
}

export class TrackActionRecognizer {
  private recognizer: DollarRecognizer;
  private trackId: number | null = null;
  private last: Sample | null = null;
  private speed = 0;
  private stillSince: number | null = null;
  private heldUntil: number | null = null;
  private lastStill: Sample | null = null;
  private moving = false;
  private path: Sample[] = [];
  private slowSince: number | null = null;
  private demo: boolean;

  constructor(model: DollarModel = PROTOTYPE_MODEL) {
    this.recognizer = new DollarRecognizer(model);
    this.demo = isPrototype(model);
  }

  /** real templates (recorded with the card) replace the prototypes */
  setModel(model: DollarModel): void {
    this.recognizer = new DollarRecognizer(model);
    this.demo = isPrototype(model);
    this.reset();
  }

  reset(): void {
    this.trackId = null;
    this.last = null;
    this.speed = 0;
    this.stillSince = null;
    this.heldUntil = null;
    this.lastStill = null;
    this.moving = false;
    this.path = [];
    this.slowSince = null;
  }

  /** one tracker update. `tracks` from SortTracker.update; t in ms */
  step(tracks: readonly Track[], t: number): TrackActionStep {
    const live = tracks.filter((tr) => tr.missed === 0);
    const tr = live.sort((a, b) => b.box.w * b.box.h - a.box.w * a.box.h)[0];
    if (!tr) {
      // the card left the picture: whatever was going on is not a finished movement
      this.reset();
      return { state: 'idle', action: null, rejected: null };
    }
    if (tr.id !== this.trackId) {
      this.reset();
      this.trackId = tr.id;
    }
    const s: Sample = {
      t,
      x: tr.box.x + tr.box.w / 2,
      y: tr.box.y + tr.box.h / 2,
      h: Math.max(tr.box.h, 1e-6),
    };
    if (this.last && t > this.last.t) {
      const d = Math.hypot(s.x - this.last.x, s.y - this.last.y) / s.h;
      const v = d / ((t - this.last.t) / 1000);
      this.speed = 0.5 * this.speed + 0.5 * v; // light smoothing: one jumpy box neither starts nor ends a movement
    }
    this.last = s;

    if (!this.moving) {
      if (this.speed < TRACK_ACTION.stopSpeed) {
        this.stillSince ??= t;
        if (t - this.stillSince >= TRACK_ACTION.holdBeforeMs) this.heldUntil = t;
      } else this.stillSince = null;
      // a movement may start only soon after a real hold (the speed needs a few frames to rise)
      const afterHold = this.heldUntil !== null && t - this.heldUntil <= TRACK_ACTION.riseMs;
      if (this.speed >= TRACK_ACTION.startSpeed && afterHold) {
        this.moving = true;
        this.slowSince = null;
        this.heldUntil = null;
        this.path = [this.lastStill ?? s, s];
      }
      if (this.speed < TRACK_ACTION.stopSpeed) this.lastStill = s;
      return { state: this.moving ? 'moving' : 'idle', action: null, rejected: null };
    }

    this.path.push(s);
    if (t - this.path[0].t > TRACK_ACTION.maxMs) {
      this.moving = false;
      this.stillSince = null;
      this.path = [];
      return { state: 'idle', action: null, rejected: 'too-long' };
    }
    if (this.speed < TRACK_ACTION.stopSpeed) this.slowSince ??= t;
    else this.slowSince = null;
    if (this.slowSince === null || t - this.slowSince < TRACK_ACTION.endMs) {
      return { state: 'moving', action: null, rejected: null };
    }
    // the movement has ended: judge it
    const seg = this.path.filter((p) => p.t <= this.slowSince!);
    this.moving = false;
    this.stillSince = this.slowSince;
    this.path = [];
    return { state: 'idle', ...this.judge(seg) };
  }

  private judge(seg: Sample[]): Pick<TrackActionStep, 'action' | 'rejected' | 'segment'> {
    if (seg.length < 3 || seg[seg.length - 1].t - seg[0].t < TRACK_ACTION.minMs)
      return { action: null, rejected: 'too-short' };
    const h = seg.reduce((a, p) => a + p.h, 0) / seg.length;
    let len = 0;
    for (let i = 1; i < seg.length; i++)
      len += Math.hypot(seg[i].x - seg[i - 1].x, seg[i].y - seg[i - 1].y);
    if (len / h < TRACK_ACTION.minLength) return { action: null, rejected: 'too-small' };
    const segment = seg.map((p) => [p.x, p.y] as [number, number]);
    const g = classifyPath(this.recognizer, seg);
    if (!g) return { action: null, rejected: 'no-match', segment };
    return {
      segment,
      action: {
        type: 'action',
        kind: 'object',
        name: g.name,
        score: g.score,
        source: 'cards',
        demo: this.demo,
      },
      rejected: null,
    };
  }
}

const isPrototype = (m: DollarModel): boolean =>
  (m.meta as { synthetic?: boolean } | undefined)?.synthetic === true;

/**
 * $P on a card path. A horizontal swipe must go to the RIGHT (the picture is mirrored on screen, so "right" is the
 * person's right: x falls in camera coordinates); a swipe the other way is not "next".
 */
export function classifyPath(
  rec: DollarRecognizer,
  seg: readonly { x: number; y: number }[],
): { name: ObjectAction; score: number } | null {
  const pts: Pt[] = seg.map((p) => ({ x: p.x, y: p.y }));
  const g = rec.recognize(pts);
  if (!g || !(OBJECT_ACTIONS as readonly string[]).includes(g.letter)) return null;
  if (g.letter === 'swipe_right' && seg[seg.length - 1].x - seg[0].x >= 0) return null;
  return { name: g.letter as ObjectAction, score: g.score };
}

/** the one recogniser the camera loop uses; the recording panel (?objects=1) loads recorded templates into it */
export const objectActions = new TrackActionRecognizer();

/* ---------- recording (researcher tool, ?objects=1) ---------- */
type SegListener = (seg: [number, number][]) => void;
const segListeners = new Set<SegListener>();
export function onObjectSegment(f: SegListener): () => void {
  segListeners.add(f);
  return () => segListeners.delete(f);
}
export function offerSegment(seg: [number, number][]): void {
  for (const f of segListeners) f(seg);
}

/** the same file format as tools/dollarpy/record_templates.py, so tools/dollarpy/evaluate_actions.py reads it */
export function templatesFile(
  takes: { label: ObjectAction; points: [number, number][] }[],
  person: string,
) {
  return {
    format: 'signscribe-dollarpy-templates',
    version: 2,
    alphabet: 'object-actions',
    person,
    landmark: -1,
    pose_parts: [],
    synthetic: false,
    templates: takes.map((t) => ({
      label: t.label,
      points: t.points.map(([x, y]) => [+x.toFixed(4), +y.toFixed(4)]),
    })),
  };
}

/** a recorded templates file -> the model the recogniser uses */
export function modelFromTemplates(raw: unknown): DollarModel {
  const o = raw as { format?: string; templates?: { label: string; points: [number, number][] }[] };
  if (!o || o.format !== 'signscribe-dollarpy-templates' || !Array.isArray(o.templates))
    throw new Error('not a templates file');
  const templates = o.templates.filter(
    (t) => (OBJECT_ACTIONS as readonly string[]).includes(t.label) && t.points?.length >= 5,
  );
  if (!templates.length) throw new Error('the file has no object-action templates');
  return {
    ...PROTOTYPE_MODEL,
    templates,
    meta: { alphabet: 'object-actions', dataset: 'recorded', synthetic: false } as never,
  };
}
