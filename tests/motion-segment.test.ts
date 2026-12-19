import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MOTION_CONFIG } from '../src/recognition/letterController';
import { MotionSegmenter, type MotionReject } from '../src/recognition/motionSegment';

interface Track {
  name: string;
  points: [number, number][];
  segments: { start: number; end: number; frames: number; length: number }[];
  rejects: MotionReject[];
}
const golden = JSON.parse(readFileSync('tests/fixtures/motion-golden.json', 'utf8')) as {
  fps: number;
  palm: number;
  cooldown_ms: number;
  tracks: Track[];
};

/** the same loop as tools/dollarpy/make_motion_golden.py, including the 800 ms pause after an accepted movement */
function run(points: [number, number][]) {
  const seg = new MotionSegmenter(MOTION_CONFIG);
  const dt = 1000 / golden.fps;
  const segments: Track['segments'] = [];
  const rejects: MotionReject[] = [];
  let cooldownUntil = -Infinity;
  points.forEach(([x, y], i) => {
    const t = i * dt;
    if (t < cooldownUntil) return;
    const r = seg.feed(t, x, y, golden.palm);
    if (r.rejected && rejects[rejects.length - 1] !== r.rejected) rejects.push(r.rejected);
    if (r.segment) {
      segments.push({ start: r.segment.startT, end: r.segment.endT, frames: r.segment.path.length, length: r.segment.length });
      cooldownUntil = t + golden.cooldown_ms;
    }
  });
  return { segments, rejects };
}

describe('moving signs: which frames are the sign (generated tracks, same as tools/dollarpy)', () => {
  it('the golden file has the cases it should', () => {
    expect(golden.tracks.map((t) => t.name)).toEqual(
      expect.arrayContaining([
        'one letter between two holds',
        'hand travelling into place, no hold first',
        'one jumpy landmark frame',
        'two letters with a pause',
        'too long for one sign',
      ]),
    );
  });
  for (const tr of golden.tracks)
    it(`cuts the same frames as the Python Segmenter: ${tr.name}`, () => {
      const r = run(tr.points);
      expect(r.rejects).toEqual(tr.rejects);
      expect(r.segments.length).toBe(tr.segments.length);
      r.segments.forEach((s, i) => {
        const g = tr.segments[i]!;
        expect(s.start).toBeCloseTo(g.start, 6);
        expect(s.end).toBeCloseTo(g.end, 6);
        expect(s.frames).toBe(g.frames);
        expect(s.length).toBeCloseTo(g.length, 4);
      });
    });
  it('what each case means', () => {
    const by = Object.fromEntries(golden.tracks.map((t) => [t.name, t]));
    expect(by['one letter between two holds']!.segments).toHaveLength(1);
    expect(by['hand travelling into place, no hold first']!.segments).toHaveLength(0);
    expect(by['hand travelling into place, no hold first']!.rejects).toContain('no-hold');
    expect(by['one jumpy landmark frame']!.segments).toHaveLength(0);
    expect(by['two letters with a pause']!.segments).toHaveLength(2);
    expect(by['too long for one sign']!.rejects[0]).toBe('too-long');
    // the cut starts at the last still frame and ends where the closing hold begins: no long still tail in the path
    const s = by['one letter between two holds']!.segments[0]!;
    expect(s.start).toBeGreaterThanOrEqual(500);
    expect(s.end - s.start).toBeLessThan(900);
  });
});
