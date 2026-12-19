import { describe, expect, it } from 'vitest';
import { liveHot, MARKS_MIN_POINTS } from '../src/gaze/heat';

/** the live mark is the most looked-at place of ALL the points, a button or not */
describe('liveHot (the live mark)', () => {
  const cluster = (cx: number, cy: number, n: number) =>
    Array.from({ length: n }, (_, i) => ({
      x: cx + 0.01 * Math.sin(i * 1.7),
      y: cy + 0.01 * Math.cos(i * 2.3),
    }));

  it('says nothing while there are too few points', () => {
    expect(liveHot(cluster(0.5, 0.5, MARKS_MIN_POINTS - 1))).toBeNull();
    expect(liveHot([])).toBeNull();
  });

  it('finds the busiest place even where nothing is on the page (an empty corner)', () => {
    const pts = [...cluster(0.85, 0.15, 90), ...cluster(0.3, 0.6, 20)];
    const hot = liveHot(pts)!;
    expect(hot.x).toBeCloseTo(0.85, 1);
    expect(hot.y).toBeCloseTo(0.15, 1);
    expect(hot.share).toBeGreaterThan(0.6);
  });

  it('moves when the eyes move to another place', () => {
    const first = cluster(0.2, 0.2, 40);
    const then = [...first, ...cluster(0.8, 0.8, 200)];
    expect(liveHot(first)!.x).toBeLessThan(0.4);
    expect(liveHot(then)!.x).toBeGreaterThan(0.6);
  });
});
