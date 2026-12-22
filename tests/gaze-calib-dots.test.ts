import { beforeEach, describe, expect, it } from 'vitest';
import { DotRun, keepIndexes } from '../src/gaze/calib';
import { CALIB_DOTS, CALIB_SIZES, calibGrid, TEST_DOTS } from '../src/gaze/core';
import { advance, last, startRun } from '../src/gaze/session';
import { gazeStore } from '../src/gaze/store';

describe('calibGrid', () => {
  it('has the sizes asked for, all inside the screen, no dot twice', () => {
    for (const n of CALIB_SIZES) {
      const g = calibGrid(n);
      expect(g).toHaveLength(n);
      for (const [x, y] of g) {
        expect(x).toBeGreaterThanOrEqual(0.1 - 1e-9);
        expect(x).toBeLessThanOrEqual(0.9 + 1e-9);
        expect(y).toBeGreaterThanOrEqual(0.1 - 1e-9);
        expect(y).toBeLessThanOrEqual(0.9 + 1e-9);
      }
      expect(new Set(g.map(([x, y]) => `${x.toFixed(4)},${y.toFixed(4)}`)).size).toBe(n);
    }
  });
  it('36 dots are a 6x6 grid from 0.10 to 0.90 with no dot closer than 0.1 to its neighbour', () => {
    const g = calibGrid(36);
    expect(g).toHaveLength(36);
    const xs = [...new Set(g.map(([x]) => +x.toFixed(4)))].sort((a, b) => a - b);
    expect(xs).toEqual([0.1, 0.3, 0.42, 0.58, 0.7, 0.9]);
    for (let i = 1; i < xs.length; i++)
      expect(xs[i]! - xs[i - 1]!).toBeGreaterThanOrEqual(0.1 - 1e-9);
  });
  it('nine dots are the same nine as before', () => {
    expect(calibGrid(9).map(([x, y]) => [+x.toFixed(6), +y.toFixed(6)])).toEqual(
      CALIB_DOTS.map(([x, y]) => [x, y]),
    );
  });
  it('at most one test dot (the centre one) is also a calibration dot; every other test dot is at least 0.04 of the screen away from all of them', () => {
    for (const n of CALIB_SIZES) {
      let same = 0;
      for (const [tx, ty] of TEST_DOTS) {
        const d = Math.min(...calibGrid(n).map(([x, y]) => Math.hypot(x - tx, y - ty)));
        if (d < 1e-9) same++;
        else expect(d).toBeGreaterThan(0.04);
      }
      expect(same).toBeLessThanOrEqual(1);
    }
  });
});

describe('keepIndexes (outlier rows of one dot)', () => {
  const calm = (n: number) =>
    Array.from({ length: n }, (_, i) => [
      0.3 + 0.001 * Math.sin(i),
      0.2 + 0.001 * Math.cos(i),
      0,
      0,
    ]);
  it('drops the wild frames (a blink, a jump) and keeps the calm ones', () => {
    const rows = calm(30);
    rows[4] = [0.9, 0.2, 0, 0];
    rows[17] = [0.3, -0.5, 0.2, 0];
    const keep = keepIndexes(rows);
    expect(keep).not.toContain(4);
    expect(keep).not.toContain(17);
    expect(keep).toHaveLength(28);
  });
  it('keeps everything when nothing is wild', () => {
    expect(keepIndexes(calm(25))).toHaveLength(25);
  });
  it('a column that never moves does not throw rows away', () => {
    const rows = Array.from({ length: 20 }, () => [0.3, 0.2, 0, 0]);
    expect(keepIndexes(rows)).toHaveLength(20);
  });
  it('keeps all rows when dropping would leave too few', () => {
    const rows = [...calm(5), [5, 5, 5, 5], [6, 6, 6, 6], [7, 7, 7, 7]];
    expect(keepIndexes(rows, 3, 8)).toHaveLength(8);
    expect(keepIndexes(calm(6))).toHaveLength(6);
  });
});

describe('DotRun with outliers', () => {
  it('the wild frames never reach the samples and are counted', () => {
    const run = new DotRun([[0.5, 0.5]], 0, 1000);
    for (let t = 0; t <= 1200; t += 50) {
      const wild = t === 300 || t === 700;
      run.step(t, wild ? [0.9, -0.4, 0.3, 0.3] : [0.3 + 0.0005 * (t % 3), 0.2, 0, 0], 0.2);
    }
    expect(run.dropped).toBe(2);
    expect(run.kept).toBe(run.samples.length);
    expect(run.samples.every((s) => s.f[0]! < 0.5)).toBe(true);
  });
});

describe('a calibration with 16 and 25 dots', () => {
  beforeEach(() => {
    gazeStore.reset();
    gazeStore.set({ status: 'running' });
    last.calib = [];
    last.trials = [];
  });
  for (const n of [9, 16, 25] as const) {
    it(`${n} dots: every dot is shown once, the model is made and the panel can say how many dots and rows`, () => {
      gazeStore.set({ calibDots: n });
      expect(startRun('calibrating')).toBeNull();
      const seen = new Set<string>();
      let t = 0;
      for (let i = 0; i < 4000 && gazeStore.state.phase === 'calibrating'; i++) {
        const d = gazeStore.state.dot;
        gazeStore.scale = 0.2;
        gazeStore.features = d ? [0.3 * (d.x - 0.5), 0.2 * (d.y - 0.5), 0, 0] : null;
        if (d) seen.add(`${d.n}/${d.of}`);
        advance(t);
        t += 50;
      }
      expect(seen.size).toBe(n);
      expect(gazeStore.state.hasModel).toBe(true);
      expect(gazeStore.state.modelInfo?.dots).toBe(n);
      expect(gazeStore.state.modelInfo!.kept).toBe(last.calib.length);
      expect(new Set(last.calib.map((s) => s.group)).size).toBe(n);
    });
  }
  it('the accuracy report remembers how many dots the calibration had', () => {
    gazeStore.set({ calibDots: 16 });
    startRun('calibrating');
    let t = 0;
    const drive = () => {
      for (
        let i = 0;
        i < 4000 && gazeStore.state.phase !== 'idle' && gazeStore.state.phase !== 'report';
        i++
      ) {
        const d = gazeStore.state.dot;
        gazeStore.scale = 0.2;
        gazeStore.features = d ? [0.3 * (d.x - 0.5), 0.2 * (d.y - 0.5), 0, 0] : null;
        advance(t);
        t += 50;
      }
    };
    drive();
    startRun('testing');
    drive();
    expect(gazeStore.state.report?.dots).toBe(16);
  });
});
