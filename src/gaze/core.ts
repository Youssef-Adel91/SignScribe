/**
 * Gaze estimate (Phase IV, Person A). Pure functions, no browser, no camera: everything here is tested with generated data.
 *
 * Idea (same as the webcam eye trackers of Lab 7, written from scratch): the face mesh gives the iris centre and the eye
 * corners. Where the iris sits inside the eye, plus how the head is turned, is a small vector of numbers (the FEATURES).
 * A short calibration (the person looks at known dots) fits a ridge regression from features to a screen position.
 * The result is a GUESS with an error of its own: the app only uses it for soft feedback, never to choose anything.
 */

export interface Pt {
  x: number;
  y: number;
  z?: number;
}

/** MediaPipe face mesh indices (478 points with the iris). Right/left = the person's own side. */
export const LM = {
  rightIris: 468,
  leftIris: 473,
  rightOuter: 33,
  rightInner: 133,
  rightUpper: 159,
  rightLower: 145,
  leftOuter: 263,
  leftInner: 362,
  leftUpper: 386,
  leftLower: 374,
  nose: 1,
  cheekRight: 234,
  cheekLeft: 454,
  forehead: 10,
  chin: 152,
} as const;

/** an eye whose lids are closer than this (as a part of the eye width) is a blink: the frame is skipped */
export const BLINK_OPEN = 0.12;

export const FEATURE_NAMES = ['u', 'v', 'yaw', 'pitch'] as const;

/**
 * [u, v, yaw, pitch] or null (no face, a blink, or a broken face).
 * u, v: iris offset from the eye centre, as a part of the eye width (u to the right of the picture, v downwards), mean of both eyes.
 * yaw, pitch: where the nose sits between the cheeks / between forehead and chin (head turn).
 */
export function eyeFeatures(lm: ReadonlyArray<Pt>, w: number, h: number): number[] | null {
  if (lm.length < 478 || w <= 0 || h <= 0) return null;
  const px = (i: number) => ({ x: lm[i]!.x * w, y: lm[i]!.y * h });
  const eye = (iris: number, a: number, b: number, up: number, lo: number) => {
    const A = px(a);
    const B = px(b);
    const I = px(iris);
    const U = px(up);
    const L = px(lo);
    // axis pointing to the right of the picture, whichever corner is which
    const ax = A.x <= B.x ? { x: B.x - A.x, y: B.y - A.y } : { x: A.x - B.x, y: A.y - B.y };
    const width = Math.hypot(ax.x, ax.y);
    if (width < 1e-6) return null;
    const mid = { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2 };
    const open = Math.hypot(U.x - L.x, U.y - L.y) / width;
    if (open < BLINK_OPEN) return null;
    const lidMid = { x: (U.x + L.x) / 2, y: (U.y + L.y) / 2 };
    return {
      u: ((I.x - mid.x) * ax.x + (I.y - mid.y) * ax.y) / (width * width),
      v: (I.y - lidMid.y) / width,
    };
  };
  const r = eye(LM.rightIris, LM.rightOuter, LM.rightInner, LM.rightUpper, LM.rightLower);
  const l = eye(LM.leftIris, LM.leftOuter, LM.leftInner, LM.leftUpper, LM.leftLower);
  if (!r || !l) return null;
  const n = px(LM.nose);
  const cr = px(LM.cheekRight);
  const cl = px(LM.cheekLeft);
  const fo = px(LM.forehead);
  const ch = px(LM.chin);
  const faceW = Math.abs(cl.x - cr.x);
  const faceH = Math.abs(ch.y - fo.y);
  if (faceW < 1e-6 || faceH < 1e-6) return null;
  const yaw = (n.x - (cr.x + cl.x) / 2) / faceW;
  const pitch = (n.y - (fo.y + ch.y) / 2) / faceH;
  return [(r.u + l.u) / 2, (r.v + l.v) / 2, yaw, pitch];
}

/* ---------- distance: how far the head is now, compared with the calibration ---------- */

/**
 * A size for the face that grows when the head comes closer: the distance between the two OUTER eye corners (a rigid piece of
 * the face), measured in 3D (the mesh z has about the same scale as x), as a part of the picture width. Using z as well keeps a
 * turned head from looking "farther away". Null without a face.
 */
export function faceScale(lm: ReadonlyArray<Pt>, w: number, h: number): number | null {
  if (lm.length < 478 || w <= 0 || h <= 0) return null;
  const a = lm[LM.rightOuter]!;
  const b = lm[LM.leftOuter]!;
  const d = Math.hypot((b.x - a.x) * w, (b.y - a.y) * h, ((b.z ?? 0) - (a.z ?? 0)) * w) / w;
  return d > 1e-6 ? d : null;
}

/** distance now / distance at the calibration = scale at the calibration / scale now. 0.5 = twice as close. Clamped to 0.25..4. */
export function distanceRatio(refScale: number, scale: number): number {
  if (!(refScale > 0) || !(scale > 0)) return 1;
  return Math.min(4, Math.max(0.25, refScale / scale));
}

/**
 * Why a correction exists (a HYPOTHESIS, to be checked on a real camera, see docs/GAZE.md): the same eye turn covers more of the
 * screen when the head is farther. A model fitted at one distance therefore overshoots when the person comes closer and falls
 * short when the person leans back. The estimate's offset from the screen centre is scaled by the distance ratio. At ratio 1
 * (the same distance as the calibration) nothing changes.
 */
export function compensate(
  p: { x: number; y: number },
  ratio: number,
  cx = 0.5,
  cy = 0.5,
): { x: number; y: number } {
  return { x: cx + (p.x - cx) * ratio, y: cy + (p.y - cy) * ratio };
}

/** the head is too far from where it was at the calibration for the estimate to be trusted. A heuristic from ONE person
 * (docs/GAZE.md): at 116% of the calibration distance the error was already about three times the usual one. */
export const MOVE_LOW = 0.9;
export const MOVE_HIGH = 1.1;
export const outOfRange = (ratio: number): boolean => ratio < MOVE_LOW || ratio > MOVE_HIGH;

/* ---------- ridge regression, from scratch ---------- */

export interface GazeModel {
  mean: number[];
  std: number[];
  /** weights for the expanded terms, one set per screen axis (x then y), term 0 = constant */
  wx: number[];
  wy: number[];
  lambda: number;
  quad: boolean;
}

export interface Sample {
  f: number[];
  /** the dot, as a part of the screen (0..1) */
  x: number;
  y: number;
  /** which dot (leave-one-dot-out needs it) */
  group: number;
  /** face scale (faceScale) when the row was taken; only used to know the calibration distance */
  scale?: number;
}

/** z-scored features -> [1, f..., (u², v², u·v if quad)] */
export function expand(z: number[], quad: boolean): number[] {
  const out = [1, ...z];
  if (quad) out.push(z[0]! * z[0]!, z[1]! * z[1]!, z[0]! * z[1]!);
  return out;
}

/** solve A x = b (A small, symmetric positive definite after the ridge term) by Gaussian elimination with pivoting */
export function solve(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]!]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r]![c]!) > Math.abs(M[p]![c]!)) p = r;
    [M[c], M[p]] = [M[p]!, M[c]!];
    const d = M[c]![c]!;
    if (Math.abs(d) < 1e-12) throw new Error('singular');
    for (let r = c + 1; r < n; r++) {
      const k = M[r]![c]! / d;
      for (let j = c; j <= n; j++) M[r]![j] = M[r]![j]! - k * M[c]![j]!;
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r]![n]!;
    for (let j = r + 1; j < n; j++) s -= M[r]![j]! * x[j]!;
    x[r] = s / M[r]![r]!;
  }
  return x;
}

/** ridge: (XᵀX + λI') w = Xᵀy, the constant term is not penalised */
export function ridge(X: number[][], y: number[], lambda: number): number[] {
  const p = X[0]!.length;
  const A = Array.from({ length: p }, () => new Array<number>(p).fill(0));
  const b = new Array<number>(p).fill(0);
  for (let i = 0; i < X.length; i++) {
    const row = X[i]!;
    for (let a = 0; a < p; a++) {
      b[a] = b[a]! + row[a]! * y[i]!;
      for (let c = 0; c < p; c++) A[a]![c] = A[a]![c]! + row[a]! * row[c]!;
    }
  }
  for (let a = 1; a < p; a++) A[a]![a] = A[a]![a]! + lambda;
  return solve(A, b);
}

function stats(samples: Sample[]): { mean: number[]; std: number[] } {
  const k = samples[0]!.f.length;
  const mean = new Array<number>(k).fill(0);
  for (const s of samples) s.f.forEach((v, i) => (mean[i] = mean[i]! + v / samples.length));
  const std = new Array<number>(k).fill(0);
  for (const s of samples)
    s.f.forEach((v, i) => (std[i] = std[i]! + (v - mean[i]!) ** 2 / samples.length));
  return { mean, std: std.map((v) => Math.sqrt(v) || 1) };
}

/** fit with a given λ (no search): used by the golden test against tools/gaze/gaze_core.py */
export function fitWithLambda(samples: Sample[], lambda: number, quad: boolean): GazeModel {
  if (samples.length < 6) throw new Error('too few samples');
  const { mean, std } = stats(samples);
  const X = samples.map((s) =>
    expand(
      s.f.map((v, i) => (v - mean[i]!) / std[i]!),
      quad,
    ),
  );
  return {
    mean,
    std,
    wx: ridge(
      X,
      samples.map((s) => s.x),
      lambda,
    ),
    wy: ridge(
      X,
      samples.map((s) => s.y),
      lambda,
    ),
    lambda,
    quad,
  };
}

export function predict(m: GazeModel, f: number[]): { x: number; y: number } {
  const t = expand(
    f.map((v, i) => (v - m.mean[i]!) / m.std[i]!),
    m.quad,
  );
  let x = 0;
  let y = 0;
  for (let i = 0; i < t.length; i++) {
    x += m.wx[i]! * t[i]!;
    y += m.wy[i]! * t[i]!;
  }
  return { x, y };
}

export interface FitResult {
  model: GazeModel;
  /** mean distance (as a part of the screen width) on dots the model did not see: leave-one-dot-out */
  cvError: number;
  lambda: number;
  quad: boolean;
}

const LAMBDAS = [1e-3, 1e-2, 1e-1, 1, 10];

/** the leave-one-dot-out error of one setting; Infinity when a fit is impossible */
export function cvError(samples: Sample[], lambda: number, quad: boolean, aspect: number): number {
  const groups = [...new Set(samples.map((s) => s.group))];
  if (groups.length < 3) return Infinity;
  let sum = 0;
  let n = 0;
  for (const g of groups) {
    const train = samples.filter((s) => s.group !== g);
    const test = samples.filter((s) => s.group === g);
    try {
      const m = fitWithLambda(train, lambda, quad);
      for (const s of test) {
        const p = predict(m, s.f);
        sum += Math.hypot(p.x - s.x, (p.y - s.y) / aspect);
        n++;
      }
    } catch {
      return Infinity;
    }
  }
  return n ? sum / n : Infinity;
}

/**
 * Fit the calibration. Chooses λ and linear / quadratic by leave-one-dot-out error, so a setting that only memorises the nine
 * dots does not win. `aspect` = screen width / height (the error is measured in screen widths).
 */
export function fitGaze(samples: Sample[], aspect = 16 / 9): FitResult | null {
  if (samples.length < 20 || new Set(samples.map((s) => s.group)).size < 5) return null;
  let best: { lambda: number; quad: boolean; err: number } | null = null;
  for (const quad of [false, true])
    for (const lambda of LAMBDAS) {
      const err = cvError(samples, lambda, quad, aspect);
      if (!best || err < best.err) best = { lambda, quad, err };
    }
  if (!best || !Number.isFinite(best.err)) return null;
  return {
    model: fitWithLambda(samples, best.lambda, best.quad),
    cvError: best.err,
    lambda: best.lambda,
    quad: best.quad,
  };
}

/* ---------- accuracy report ---------- */

export interface Trial {
  tx: number;
  ty: number;
  ex: number;
  ey: number;
  /** the same estimate after the distance correction, and the ratio that was used */
  cx?: number;
  cy?: number;
  ratio?: number;
}

/** mean and median distance between the dot and the estimate, in pixels of a screen w x h; degrees from the screen width (cm) and the eye-screen distance (cm) */
export function accuracy(
  trials: Trial[],
  w: number,
  h: number,
  screenWidthCm: number,
  distanceCm: number,
): { n: number; meanPx: number; medianPx: number; meanDeg: number } | null {
  if (!trials.length || w <= 0 || h <= 0) return null;
  const d = trials
    .map((t) => Math.hypot((t.ex - t.tx) * w, (t.ey - t.ty) * h))
    .sort((a, b) => a - b);
  const mean = d.reduce((a, b) => a + b, 0) / d.length;
  const median =
    d.length % 2 ? d[(d.length - 1) / 2]! : (d[d.length / 2 - 1]! + d[d.length / 2]!) / 2;
  const cmPerPx = screenWidthCm / w;
  const meanDeg = (Math.atan((mean * cmPerPx) / distanceCm) * 180) / Math.PI;
  return { n: d.length, meanPx: mean, medianPx: median, meanDeg };
}

/** the nine calibration dots (as parts of the screen) and nine other dots for the accuracy test (A-3: nine targets, 3 s each) */
export const CALIB_DOTS: ReadonlyArray<readonly [number, number]> = [
  [0.1, 0.1],
  [0.5, 0.1],
  [0.9, 0.1],
  [0.1, 0.5],
  [0.5, 0.5],
  [0.9, 0.5],
  [0.1, 0.9],
  [0.5, 0.9],
  [0.9, 0.9],
];
/** how many calibration dots can be chosen: more dots = more data and a better fit, but a longer calibration (2.3 s a dot: about 21, 37, 58 and 83 s) */
export const CALIB_SIZES = [9, 16, 25, 36] as const;
export type CalibSize = (typeof CALIB_SIZES)[number];
/**
 * the positions along one side of the 6x6 grid. An even, evenly spaced six (0.10, 0.26, ... 0.90) would put four calibration
 * dots almost on top of the accuracy test's corner dots (0.25 and 0.75) and make the test look better than it is, so the six are
 * 0.10, 0.30, 0.42, 0.58, 0.70, 0.90: each at least 0.05 from 0.25 and 0.75, and none on the test's centre dot either.
 */
const SIDE_36 = [0.1, 0.3, 0.42, 0.58, 0.7, 0.9] as const;
/** a square grid of `n` dots (3x3, 4x4, 5x5 or 6x6) from 10% to 90% of the screen: the same corners and edges as the nine dots */
export function calibGrid(n: CalibSize): ReadonlyArray<readonly [number, number]> {
  const k = Math.round(Math.sqrt(n));
  const at = (i: number) => (n === 36 ? SIDE_36[i]! : 0.1 + (0.8 * i) / (k - 1));
  const out: Array<readonly [number, number]> = [];
  for (let r = 0; r < k; r++) for (let c = 0; c < k; c++) out.push([at(c), at(r)] as const);
  return out;
}
export const TEST_DOTS: ReadonlyArray<readonly [number, number]> = [
  [0.25, 0.25],
  [0.5, 0.25],
  [0.75, 0.25],
  [0.25, 0.5],
  [0.5, 0.5],
  [0.75, 0.5],
  [0.25, 0.75],
  [0.5, 0.75],
  [0.75, 0.75],
];
/** how long each dot is collected: calibration 1.5 s, accuracy test 3 s (after 0.8 s for the eyes to arrive) */
export const CALIB_COLLECT_MS = 1500;
export const TEST_COLLECT_MS = 3000;
