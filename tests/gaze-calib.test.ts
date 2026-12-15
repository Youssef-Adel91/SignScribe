import { describe, expect, it } from 'vitest';
import { DotRun } from '../src/gaze/calib';

const run = (r: DotRun, until: number, f: (t: number) => number[] | null, dt = 50) => {
  let last = r.step(0, f(0));
  for (let t = dt; t <= until; t += dt) last = r.step(t, f(t));
  return last;
};

describe('DotRun', () => {
  const dots = [[0.1, 0.1], [0.9, 0.9]] as const;
  it('collects rows only after the settle time and labels them with the dot', () => {
    const r = new DotRun(dots, 500, 1000, 5);
    const last = run(r, 3200, (t) => [t, 0, 0, 0]);
    expect(last.phase).toBe('done');
    expect(r.samples.length).toBeGreaterThan(10);
    expect(r.samples.every((s) => s.f[0]! >= 500)).toBe(true);
    expect(new Set(r.samples.map((s) => s.group))).toEqual(new Set([0, 1]));
    expect(r.samples.find((s) => s.group === 1)).toMatchObject({ x: 0.9, y: 0.9 });
  });
  it('shows a dot again when the face was lost, then fails instead of guessing', () => {
    const r = new DotRun(dots, 100, 400, 5, 2);
    const last = run(r, 5000, () => null);
    expect(last.phase).toBe('failed');
    expect(r.samples).toHaveLength(0);
  });
  it('a lost face for one attempt is forgiven', () => {
    const r = new DotRun(dots, 100, 400, 5, 2);
    const last = run(r, 6000, (t) => (t < 600 ? null : [1, 2, 3, 4]));
    expect(last.phase).toBe('done');
    expect(new Set(r.samples.map((s) => s.group)).size).toBe(2);
  });
});
