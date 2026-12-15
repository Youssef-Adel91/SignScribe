import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  accuracy,
  BLINK_OPEN,
  CALIB_DOTS,
  eyeFeatures,
  fitGaze,
  fitWithLambda,
  LM,
  predict,
  solve,
  type Pt,
  type Sample,
} from '../src/gaze/core';

/** a face of 478 points: only the ones the features read are set, the rest sit in the middle */
function face(opts: { irisDx?: number; irisDy?: number; noseDx?: number; open?: number } = {}): Pt[] {
  const { irisDx = 0, irisDy = 0, noseDx = 0, open = 0.3 } = opts;
  const pts: Pt[] = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5 }));
  // picture 1000 x 1000 so pixels = value * 1000. Eye width 60 px.
  const eye = (cx: number, iris: number, outer: number, inner: number, up: number, lo: number, flip: boolean) => {
    const a = flip ? cx + 0.03 : cx - 0.03;
    const b = flip ? cx - 0.03 : cx + 0.03;
    pts[outer] = { x: a, y: 0.4 };
    pts[inner] = { x: b, y: 0.4 };
    pts[up] = { x: cx, y: 0.4 - (open * 0.06) / 2 };
    pts[lo] = { x: cx, y: 0.4 + (open * 0.06) / 2 };
    pts[iris] = { x: cx + irisDx * 0.06, y: 0.4 + irisDy * 0.06 };
  };
  eye(0.4, LM.rightIris, LM.rightOuter, LM.rightInner, LM.rightUpper, LM.rightLower, false);
  eye(0.6, LM.leftIris, LM.leftOuter, LM.leftInner, LM.leftUpper, LM.leftLower, true);
  pts[LM.cheekRight] = { x: 0.3, y: 0.5 };
  pts[LM.cheekLeft] = { x: 0.7, y: 0.5 };
  pts[LM.forehead] = { x: 0.5, y: 0.3 };
  pts[LM.chin] = { x: 0.5, y: 0.7 };
  pts[LM.nose] = { x: 0.5 + noseDx * 0.4, y: 0.5 };
  return pts;
}

describe('eyeFeatures', () => {
  it('centred iris and straight head give zeros', () => {
    const f = eyeFeatures(face(), 1000, 1000)!;
    expect(f[0]).toBeCloseTo(0, 6);
    expect(f[1]).toBeCloseTo(0, 6);
    expect(f[2]).toBeCloseTo(0, 6);
    expect(f[3]).toBeCloseTo(0, 6);
  });
  it('an iris moved to the right of the picture gives u > 0 in BOTH eyes (corner order does not matter)', () => {
    const f = eyeFeatures(face({ irisDx: 0.25 }), 1000, 1000)!;
    expect(f[0]).toBeCloseTo(0.25, 6);
  });
  it('an iris moved down gives v > 0', () => {
    expect(eyeFeatures(face({ irisDy: 0.2 }), 1000, 1000)![1]).toBeCloseTo(0.2, 6);
  });
  it('a head turned to the right of the picture gives yaw > 0', () => {
    expect(eyeFeatures(face({ noseDx: 0.2 }), 1000, 1000)![2]).toBeGreaterThan(0.05);
  });
  it('a blink is skipped, not turned into a wild value', () => {
    expect(eyeFeatures(face({ open: BLINK_OPEN * 0.5 /* lids closer than the limit */ }), 1000, 1000)).toBeNull();
  });
  it('too few points, or a zero-size picture, is null', () => {
    expect(eyeFeatures(face().slice(0, 400), 1000, 1000)).toBeNull();
    expect(eyeFeatures(face(), 0, 1000)).toBeNull();
  });
});

describe('ridge regression', () => {
  it('solve() solves a small system', () => {
    const x = solve([[2, 1], [1, 3]], [5, 10]);
    expect(x[0]).toBeCloseTo(1, 9);
    expect(x[1]).toBeCloseTo(3, 9);
  });
  it('solve() refuses a singular matrix', () => {
    expect(() => solve([[1, 2], [2, 4]], [1, 2])).toThrow('singular');
  });

  const golden = JSON.parse(readFileSync('tests/fixtures/gaze-golden.json', 'utf8')) as {
    samples: Sample[];
    cases: { lambda: number; quad: boolean; wx: number[]; wy: number[]; queries: number[][]; predictions: number[][] }[];
  };
  it('reproduces the numbers of tools/gaze/gaze_core.py (golden file)', () => {
    for (const c of golden.cases) {
      const m = fitWithLambda(golden.samples, c.lambda, c.quad);
      m.wx.forEach((w, i) => expect(w).toBeCloseTo(c.wx[i]!, 8));
      m.wy.forEach((w, i) => expect(w).toBeCloseTo(c.wy[i]!, 8));
      c.queries.forEach((q, i) => {
        const p = predict(m, q);
        expect(p.x).toBeCloseTo(c.predictions[i]![0]!, 8);
        expect(p.y).toBeCloseTo(c.predictions[i]![1]!, 8);
      });
    }
  });
  it('fitGaze finds the mapping and reports an error on unseen dots (generated data: logic only)', () => {
    const fit = fitGaze(golden.samples)!;
    expect(fit).not.toBeNull();
    expect(fit.cvError).toBeLessThan(0.08);
  });
  it('fitGaze gives null for thin data', () => {
    expect(fitGaze(golden.samples.slice(0, 10))).toBeNull();
    expect(fitGaze(golden.samples.map((s) => ({ ...s, group: 0 })))).toBeNull();
  });
});

describe('accuracy', () => {
  it('mean, median and degrees', () => {
    const r = accuracy(
      [
        { tx: 0.5, ty: 0.5, ex: 0.5, ey: 0.5 },
        { tx: 0.5, ty: 0.5, ex: 0.6, ey: 0.5 },
      ],
      1000,
      500,
      40,
      60,
    )!;
    expect(r.meanPx).toBeCloseTo(50, 9);
    expect(r.medianPx).toBeCloseTo(50, 9);
    expect(r.meanDeg).toBeCloseTo((Math.atan(2 / 60) * 180) / Math.PI, 9);
  });
  it('nothing to report is null', () => {
    expect(accuracy([], 100, 100, 30, 60)).toBeNull();
  });
});

describe('dots', () => {
  it('there are nine calibration dots inside the screen', () => {
    expect(CALIB_DOTS).toHaveLength(9);
    for (const [x, y] of CALIB_DOTS) {
      expect(x).toBeGreaterThan(0);
      expect(y).toBeLessThan(1);
    }
  });
});
