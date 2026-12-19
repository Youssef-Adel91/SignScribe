import { describe, expect, it } from 'vitest';
import { SORT_DEFAULTS, SortTracker } from '../src/cards/sort';
import {
  TrackRecorder,
  latestCardTracks,
  parseCardTrack,
  publishCardTracks,
  subscribeCardTracks,
  viewOf,
  type CardTrackView,
} from '../src/cards/trackFeed';
import type { Detection } from '../src/cards/types';
import { countIds } from '../src/dev/CardTracksDebug';
import { CARD_CLASSES } from '../src/screens/cardPack';

/* All of this runs on GENERATED boxes: it proves the tracker's logic, not how it behaves with a real detector. */

const STEP = 100; // the app runs the detector about every 100 ms (CARD_EVERY_MS)
const card = (x: number, y = 0.3, classId = 0, score = 0.9): Detection => ({
  x,
  y,
  w: 0.2,
  h: 0.3,
  classId,
  score,
});

describe('SORT with the app timing (C3, synthetic boxes)', () => {
  it('a card moving across the picture for 20 s keeps one id', () => {
    const s = new SortTracker();
    const ids = new Set<number>();
    for (let i = 0; i < 200; i++) {
      // back and forth, 0.6 of the picture width every 4 s
      const x = 0.1 + 0.3 * (1 - Math.cos((i * STEP * Math.PI) / 4000));
      for (const tr of s.update([card(x)], i * STEP)) ids.add(tr.id);
    }
    expect(ids.size).toBe(1);
  });
  it('a hand passing over the card (no detection for up to maxMissed updates) keeps the id', () => {
    const s = new SortTracker();
    let t = 0;
    let x = 0.2;
    const ids = new Set<number>();
    for (let i = 0; i < 10; i++, t += STEP, x += 0.01)
      for (const tr of s.update([card(x)], t)) ids.add(tr.id);
    // the hand covers the card for maxMissed updates (0.5 s at 10 a second); the card keeps moving slowly
    for (let i = 0; i < SORT_DEFAULTS.maxMissed; i++, t += STEP, x += 0.01) s.update([], t);
    for (let i = 0; i < 10; i++, t += STEP, x += 0.01)
      for (const tr of s.update([card(x)], t)) ids.add(tr.id);
    expect(ids.size).toBe(1);
  });
  it('a card hidden longer than maxMissed updates is removed and comes back with a new id', () => {
    const s = new SortTracker();
    let t = 0;
    const first = new Set<number>();
    for (let i = 0; i < 5; i++, t += STEP)
      for (const tr of s.update([card(0.3)], t)) first.add(tr.id);
    for (let i = 0; i <= SORT_DEFAULTS.maxMissed; i++, t += STEP) s.update([], t);
    const later = new Set<number>();
    for (let i = 0; i < 5; i++, t += STEP)
      for (const tr of s.update([card(0.3)], t)) later.add(tr.id);
    expect(first.size).toBe(1);
    expect(later.size).toBe(1);
    expect([...later][0]).not.toBe([...first][0]);
  });
  it('a lost track stops being returned at once, and nothing is returned while it is missing', () => {
    const s = new SortTracker();
    for (let i = 0; i < 5; i++) s.update([card(0.3)], i * STEP);
    expect(s.update([], 5 * STEP)).toEqual([]);
  });
  it('a card moved by up to 0.05 of the picture per update (0.5 a second) keeps its id; this is the limit to watch on real video', () => {
    // a box 0.2 wide moved by 0.05 still overlaps its prediction well above iouThreshold 0.3
    const run = (dx: number) => {
      const s = new SortTracker();
      const ids = new Set<number>();
      for (let i = 0; i < 12; i++)
        for (const tr of s.update([card(0.05 + i * dx)], i * STEP)) ids.add(tr.id);
      return ids.size;
    };
    expect(run(0.05)).toBe(1);
  });
  it('two cards crossing keep their own classes', () => {
    const s = new SortTracker();
    const byId = new Map<number, Set<number>>();
    for (let i = 0; i < 20; i++) {
      const a = card(0.05 + i * 0.01, 0.1, 0);
      const b = card(0.6 - i * 0.01, 0.6, 1);
      for (const tr of s.update([a, b], i * STEP)) {
        if (!byId.has(tr.id)) byId.set(tr.id, new Set());
        byId.get(tr.id)!.add(tr.classId);
      }
    }
    expect(byId.size).toBe(2);
    for (const classes of byId.values()) expect(classes.size).toBe(1);
  });
});

describe('card track feed (for the dev panel and Person E)', () => {
  it('publishes the confirmed tracks with their words, and stops after unsubscribe', () => {
    const s = new SortTracker();
    const got: (readonly CardTrackView[])[] = [];
    const stop = subscribeCardTracks((list) => got.push(list));
    for (let i = 0; i < 4; i++)
      publishCardTracks(s.update([card(0.3, 0.3, 1)], i * STEP), i * STEP);
    stop();
    publishCardTracks([], 999);
    expect(got).toHaveLength(4);
    const last = got[3][0];
    expect(last.word).toBe(CARD_CLASSES[1]);
    expect(Object.keys(last).sort()).toEqual(
      ['box', 'classId', 'id', 'score', 'share', 'speed', 'word'].sort(),
    );
    expect(latestCardTracks()).toEqual({ tracks: [], t: 999 });
  });
  it('countIds counts different ids and keeps the same set when nothing is new', () => {
    const v = (id: number) => ({
      ...viewOf({
        id,
        classId: 0,
        box: card(0),
        hits: 3,
        missed: 0,
        share: 1,
        score: 0.9,
        speed: 0,
        bornAt: 0,
      }),
    });
    const a = countIds(new Set(), [v(1), v(2)]);
    expect(a.size).toBe(2);
    expect(countIds(a, [v(1)])).toBe(a);
    expect(countIds(a, [v(3)]).size).toBe(3);
  });
});

describe('TrackRecorder (check C-8: the file Person E reads)', () => {
  const views = (s: SortTracker, dets: Detection[], t: number) => s.update(dets, t).map(viewOf);
  it('follows the largest card, records centres and times only, ends after maxMs', () => {
    const s = new SortTracker();
    const r = new TrackRecorder(1000);
    r.start(0, new Date('2026-12-17T10:00:00Z'));
    let file = null;
    for (let i = 0; i < 20 && !file; i++) {
      const small = { ...card(0.7, 0.6, 2), w: 0.1, h: 0.1 };
      file = r.push(views(s, [card(0.1 + i * 0.02), small], i * STEP), i * STEP, 'swipe');
    }
    expect(file).not.toBeNull();
    expect(r.recording).toBe(false);
    expect(file!.word).toBe(CARD_CLASSES[0]);
    expect(file!.label).toBe('swipe');
    expect(file!.recordedAt).toBe('2026-12-17T10:00:00.000Z');
    // points start once the track is confirmed (minHits), then one per update
    expect(file!.points.length).toBeGreaterThanOrEqual(7);
    expect(file!.points[0]).toEqual({ t: 200, x: 0.24, y: 0.45, w: 0.2, h: 0.3 });
    const xs = file!.points.map((p) => p.x);
    expect(xs).toEqual([...xs].sort((a, b) => a - b)); // the card moved right
    expect(Object.keys(file!).sort()).toEqual(
      [
        'classId',
        'format',
        'gaps',
        'label',
        'points',
        'recordedAt',
        'trackId',
        'version',
        'word',
      ].sort(),
    );
    expect(parseCardTrack(JSON.stringify(file))).toEqual(file);
  });
  it('counts a gap when the card was not seen, and gives nothing when no card was there', () => {
    const s = new SortTracker();
    const r = new TrackRecorder(5000);
    r.start(0);
    for (let i = 0; i < 5; i++) r.push(views(s, [card(0.3)], i * STEP), i * STEP);
    for (let i = 5; i < 8; i++) r.push(views(s, [], i * STEP), i * STEP);
    for (let i = 8; i < 10; i++) r.push(views(s, [card(0.3)], i * STEP), i * STEP);
    const f = r.stop()!;
    expect(f.gaps).toBe(400);
    const empty = new TrackRecorder();
    empty.start(0);
    empty.push([], 100);
    expect(empty.stop()).toBeNull();
  });
  it('parseCardTrack refuses files that do not fit', () => {
    const ok = {
      format: 'signscribe-card-track',
      version: 1,
      trackId: 1,
      classId: 0,
      word: 'Doctor',
      recordedAt: '',
      label: '',
      gaps: 0,
      points: [{ t: 0, x: 0.5, y: 0.5, w: 0.2, h: 0.3 }],
    };
    expect(parseCardTrack(JSON.stringify(ok))).not.toBeNull();
    for (const bad of [
      { ...ok, format: 'x' },
      { ...ok, points: [] },
      { ...ok, points: [{ t: 0, x: 1.5, y: 0.5, w: 0.2, h: 0.3 }] },
      { ...ok, points: [ok.points[0], { ...ok.points[0], t: -1 }] },
    ])
      expect(parseCardTrack(JSON.stringify(bad))).toBeNull();
    expect(parseCardTrack('nope')).toBeNull();
  });
});
