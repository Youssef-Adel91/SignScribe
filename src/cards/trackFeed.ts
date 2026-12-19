import { CARD_CLASSES } from '../screens/cardPack';
import type { Track } from './sort';

/**
 * What the card tracker sees, for tools outside the hold-to-add rule: the dev panel (boxes with id and class) and
 * Person E's object actions ($P on the path of a tracked card, docs/CARDS.md "Card tracks"). Only numbers: no
 * picture is kept or passed on.
 */
export interface CardTrackView {
  /** stable id of the track (SORT) */
  id: number;
  /** detector class id and its word from src/data/contexts.json */
  classId: number;
  word: string | null;
  /** 0..1 of the un-mirrored camera picture, top-left corner plus size */
  box: { x: number; y: number; w: number; h: number };
  /** mean score of the recent votes, share of the votes for this class */
  score: number;
  share: number;
  /** picture heights per second (smoothed) */
  speed: number;
}

export const viewOf = (tr: Track): CardTrackView => ({
  id: tr.id,
  classId: tr.classId,
  word: (CARD_CLASSES[tr.classId] as string | undefined) ?? null,
  box: tr.box,
  score: tr.score,
  share: tr.share,
  speed: tr.speed,
});

type Listener = (tracks: readonly CardTrackView[], t: number) => void;
const listeners = new Set<Listener>();
let latest: { tracks: readonly CardTrackView[]; t: number } = { tracks: [], t: 0 };

/**
 * Every tracker update (about 10 a second while screen 10 runs the detector), the confirmed tracks.
 * Returns the function that stops listening. This is the hook Person E reads live.
 */
export function subscribeCardTracks(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** the last update (empty list when no card is tracked) */
export function latestCardTracks(): { tracks: readonly CardTrackView[]; t: number } {
  return latest;
}

/** called by VisionProvider after each tracker update */
export function publishCardTracks(tracks: readonly Track[], t: number): void {
  latest = { tracks: tracks.map(viewOf), t };
  for (const l of listeners) l(latest.tracks, t);
}

/* ---------- a recorded track (the file Person E reads) ---------- */

export const TRACK_FORMAT = 'signscribe-card-track';

export interface CardTrackPoint {
  /** ms since the recording started */
  t: number;
  /** centre of the box, 0..1 of the un-mirrored camera picture (x to the right of the camera, y down) */
  x: number;
  y: number;
  /** box size, 0..1 */
  w: number;
  h: number;
}

export interface CardTrackFile {
  format: typeof TRACK_FORMAT;
  version: 1;
  /** the track that was followed and its card */
  trackId: number;
  classId: number;
  word: string | null;
  /** ISO time the recording started (no name, no picture) */
  recordedAt: string;
  /** a free label typed by the person recording, e.g. 'swipe' (optional) */
  label: string;
  /** ms with no point inside the recording (the card was not seen): gaps longer than one update */
  gaps: number;
  points: CardTrackPoint[];
}

/**
 * Records the path of ONE card: the largest confirmed track at the first update after start(), followed by its id
 * until stop() or `maxMs`. Points are the box centres; nothing else is kept.
 */
export class TrackRecorder {
  private startedAt: number | null = null;
  private wall = '';
  private follow: { id: number; classId: number; word: string | null } | null = null;
  private points: CardTrackPoint[] = [];
  private lastT: number | null = null;
  private gapMs = 0;

  constructor(
    private readonly maxMs = 5000,
    private readonly gapAfterMs = 250,
  ) {}

  get recording(): boolean {
    return this.startedAt !== null;
  }

  get pointCount(): number {
    return this.points.length;
  }

  get followedId(): number | null {
    return this.follow?.id ?? null;
  }

  start(t: number, now: Date = new Date()): void {
    this.startedAt = t;
    this.wall = now.toISOString();
    this.follow = null;
    this.points = [];
    this.lastT = null;
    this.gapMs = 0;
  }

  /** feed one tracker update; returns the finished file when maxMs was reached, else null */
  push(tracks: readonly CardTrackView[], t: number, label = ''): CardTrackFile | null {
    if (this.startedAt === null) return null;
    if (!this.follow && tracks.length) {
      const big = [...tracks].sort((a, b) => b.box.w * b.box.h - a.box.w * a.box.h)[0];
      this.follow = { id: big.id, classId: big.classId, word: big.word };
    }
    const tr = this.follow ? tracks.find((x) => x.id === this.follow!.id) : undefined;
    if (tr) {
      if (this.lastT !== null && t - this.lastT > this.gapAfterMs) this.gapMs += t - this.lastT;
      this.lastT = t;
      this.points.push({
        t: Math.round(t - this.startedAt),
        x: round(tr.box.x + tr.box.w / 2),
        y: round(tr.box.y + tr.box.h / 2),
        w: round(tr.box.w),
        h: round(tr.box.h),
      });
    }
    return t - this.startedAt >= this.maxMs ? this.stop(label) : null;
  }

  /** ends the recording; null when no card was followed */
  stop(label = ''): CardTrackFile | null {
    if (this.startedAt === null) return null;
    this.startedAt = null;
    if (!this.follow || this.points.length === 0) return null;
    return {
      format: TRACK_FORMAT,
      version: 1,
      trackId: this.follow.id,
      classId: this.follow.classId,
      word: this.follow.word,
      recordedAt: this.wall,
      label: label.slice(0, 40),
      gaps: Math.round(this.gapMs),
      points: this.points,
    };
  }
}

const round = (v: number) => Math.round(v * 10000) / 10000;

/** strict check of a track file (what Person E's tools can rely on); null when it does not fit */
export function parseCardTrack(text: string): CardTrackFile | null {
  let o: unknown;
  try {
    o = JSON.parse(text);
  } catch {
    return null;
  }
  if (!o || typeof o !== 'object') return null;
  const f = o as Record<string, unknown>;
  if (f.format !== TRACK_FORMAT || f.version !== 1) return null;
  if (!Array.isArray(f.points) || f.points.length === 0) return null;
  const num01 = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;
  let prev = -1;
  for (const p of f.points as unknown[]) {
    if (!p || typeof p !== 'object') return null;
    const q = p as Record<string, unknown>;
    if (typeof q.t !== 'number' || !Number.isFinite(q.t) || q.t < prev) return null;
    if (![q.x, q.y, q.w, q.h].every(num01)) return null;
    prev = q.t;
  }
  return f as unknown as CardTrackFile;
}
