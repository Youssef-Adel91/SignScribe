import { DollarRecognizer, type DollarModel, type Pt } from '../recognition/dollarP';
import type { ActionPush } from '../nlp/protocol';
import type { SortOptions, Track } from './sort';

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

/**
 * The detector runs as fast as the computer allows: about 10 times a second at best, 3 to 5 on a slow laptop, and it
 * misses the card now and then while it moves. So "still" and "moving" are judged by how FAR the card went in a short
 * time window, not by the speed between two updates, and a short gap or a new track id does not end a movement.
 */
export const TRACK_ACTION = {
  /** the card is still when it stayed within this distance (card heights) for `stillMs` */
  stillSpan: 0.25,
  stillMs: 300,
  /** the path starts and ends at the samples this close (card heights) to the resting places, so its ends are not cut off */
  restSpan: 0.1,
  /** this far (card heights) from the place where it was still, and a movement has started */
  startDist: 0.35,
  /** and it must get that far within this long after it was still (it is not just being brought in) */
  riseMs: 1200,
  /** no card seen for longer than this ends everything; a shorter gap is a missed detection */
  gapMs: 700,
  /** a box further away than this (card heights) from the last one is another card */
  maxJump: 4,
  minMs: 250,
  maxMs: 3500,
  /** path length in card heights */
  minLength: 1.2,
  /** below this a match is reported with its score but the app ignores it (src/nlp/remoteAction.ts) */
  minScore: 0.6,
} as const;

/** the tracker for the path: one card at a time, so the nearest box continues the track even without overlap (a card
 * moved quickly jumps further than its own width between two updates) */
export const PATH_TRACKER: SortOptions = {
  iouThreshold: 0,
  maxMissed: 5,
  minHits: 1,
  voteWindow: 8,
};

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
  /** centre in picture HEIGHTS (x is multiplied by the picture's aspect ratio, so a circle is round) */
  x: number;
  y: number;
  /** height of the card, same unit */
  h: number;
}
const dist = (a: Sample, b: Sample) => Math.hypot(a.x - b.x, a.y - b.y);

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
  /** samples since the card was last still (idle), or since the movement started (moving) */
  private path: Sample[] = [];
  /** the card has been still, so a movement may start from there */
  private rested = false;
  private moving = false;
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
    this.path = [];
    this.rested = false;
    this.moving = false;
  }

  /** index of the first sample of the closing still window, or -1 when the card is not still now */
  private stillFrom(): number {
    const p = this.path;
    const now = p[p.length - 1];
    let i = p.length - 1;
    while (i > 0 && now.t - p[i].t < TRACK_ACTION.stillMs) i--;
    if (now.t - p[i].t < TRACK_ACTION.stillMs) return -1; // not watched for long enough
    const win = p.slice(i);
    return win.every((a) => dist(a, now) <= TRACK_ACTION.stillSpan * now.h) ? i : -1;
  }

  /** one tracker update. `tracks` from SortTracker.update; t in ms; aspect = picture width / height */
  step(tracks: readonly Track[], t: number, aspect = 1): TrackActionStep {
    const state = () => (this.moving ? ('moving' as const) : ('idle' as const));
    const live = tracks.filter((tr) => tr.missed === 0);
    const tr =
      live.find((x) => x.id === this.trackId) ??
      live.sort((a, b) => b.box.w * b.box.h - a.box.w * a.box.h)[0];
    const last = this.path[this.path.length - 1];
    if (last && t - last.t > TRACK_ACTION.gapMs) this.reset(); // the card was gone: not a finished movement
    if (!tr) return { state: state(), action: null, rejected: null };
    const s: Sample = {
      t,
      x: (tr.box.x + tr.box.w / 2) * aspect,
      y: tr.box.y + tr.box.h / 2,
      h: Math.max(tr.box.h, 1e-6),
    };
    if (tr.id !== this.trackId) {
      if (last && dist(s, last) > TRACK_ACTION.maxJump * s.h) this.reset();
      this.trackId = tr.id;
    }
    this.path.push(s);
    const still = this.stillFrom();

    if (!this.moving) {
      if (still >= 0) {
        this.rested = true;
        this.path = this.path.slice(still);
      } else if (this.rested) {
        // the newest sample that is still at the resting place is where the movement starts
        const home = this.path[0];
        const away = this.path.findIndex((p) => dist(p, home) > TRACK_ACTION.stillSpan * p.h);
        let from = away - 1;
        while (from > 0 && dist(this.path[from], home) > TRACK_ACTION.restSpan * home.h) from--;
        if (from >= 0 && t - this.path[from].t > TRACK_ACTION.riseMs) {
          this.rested = false; // drifted away slowly: not a movement
        } else if (dist(s, home) >= TRACK_ACTION.startDist * s.h) {
          this.moving = true;
          this.path = this.path.slice(Math.max(0, from));
        }
      } else {
        this.path = this.path.filter(
          (p) => t - p.t <= 2 * TRACK_ACTION.stillMs + TRACK_ACTION.gapMs,
        );
      }
      return { state: state(), action: null, rejected: null };
    }

    if (t - this.path[0].t > TRACK_ACTION.maxMs) {
      this.moving = false;
      this.rested = false;
      this.path = [s];
      return { state: 'idle', action: null, rejected: 'too-long' };
    }
    if (still < 0) return { state: 'moving', action: null, rejected: null };
    // the movement has ended: judge it
    let end = still;
    while (end < this.path.length - 1 && dist(this.path[end], s) > TRACK_ACTION.restSpan * s.h)
      end++;
    const seg = this.path.slice(0, end + 1);
    this.moving = false;
    this.rested = true;
    this.path = this.path.slice(still);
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
