import type { Sample } from './core';

/** how far from the middle of a dot's rows a row may be (in robust spreads) before it is thrown away */
export const TRIM_K = 3;

const median = (v: number[]): number => {
  const a = [...v].sort((x, y) => x - y);
  const m = a.length >> 1;
  return a.length % 2 ? a[m]! : (a[m - 1]! + a[m]!) / 2;
};

/**
 * Throws away the camera frames of one dot that are far from the rest (a blink, the face moving, a wrong iris): a row is dropped
 * when ANY feature is more than `k` robust spreads (1.4826 x the median absolute deviation) from that feature's median. The
 * median and the spread do not move when a few rows are wild, unlike a mean. If too few rows would be left, nothing is dropped.
 * Returns the indexes to keep.
 */
export function keepIndexes(rows: number[][], k = TRIM_K, minKeep = 8): number[] {
  const all = rows.map((_, i) => i);
  if (rows.length < minKeep) return all;
  const dims = rows[0]!.length;
  const bad = new Set<number>();
  for (let d = 0; d < dims; d++) {
    const col = rows.map((r) => r[d]!);
    const m = median(col);
    const mad = median(col.map((v) => Math.abs(v - m))) * 1.4826;
    const tol = Math.max(k * mad, 1e-4); // a column that does not move at all is never "wild"
    col.forEach((v, i) => {
      if (Math.abs(v - m) > tol) bad.add(i);
    });
  }
  const keep = all.filter((i) => !bad.has(i));
  return keep.length >= minKeep ? keep : all;
}

export interface DotStep {
  /** index of the dot now shown (== dots.length when finished) */
  idx: number;
  phase: 'settle' | 'collect' | 'done' | 'failed';
  /** 0..1 progress of the dot being collected */
  progress: number;
}

/**
 * Walks a person through a list of dots: show a dot, wait `settleMs` for the eyes to arrive, then collect feature rows for
 * `collectMs`. A dot with fewer than `minSamples` rows (face lost, blinking) is shown again, at most `retries` times; after
 * that the run FAILS, because a calibration with a missing dot would be a silent guess.
 * Pure: the caller passes the clock and the features of each camera frame.
 */
export class DotRun {
  readonly samples: Sample[] = [];
  private idx = 0;
  private t0: number | null = null;
  private attempt = 0;
  private rows: number[][] = [];
  private scales: number[] = [];
  private failed = false;
  /** rows kept and thrown away as outliers over the whole run (for the panel) */
  kept = 0;
  dropped = 0;

  constructor(
    private readonly dots: ReadonlyArray<readonly [number, number]>,
    private readonly settleMs = 800,
    private readonly collectMs = 1500,
    private readonly minSamples = 8,
    private readonly retries = 2,
  ) {}

  step(t: number, f: number[] | null, scale: number | null = null): DotStep {
    if (this.failed) return { idx: this.idx, phase: 'failed', progress: 0 };
    if (this.idx >= this.dots.length) return { idx: this.idx, phase: 'done', progress: 1 };
    if (this.t0 === null) this.t0 = t;
    const dt = t - this.t0;
    if (dt < this.settleMs) return { idx: this.idx, phase: 'settle', progress: 0 };
    if (f) {
      this.rows.push(f);
      this.scales.push(scale ?? NaN);
    }
    if (dt < this.settleMs + this.collectMs)
      return { idx: this.idx, phase: 'collect', progress: (dt - this.settleMs) / this.collectMs };
    // this dot is over
    if (this.rows.length >= this.minSamples) {
      const [x, y] = this.dots[this.idx]!;
      const keep = keepIndexes(this.rows);
      this.kept += keep.length;
      this.dropped += this.rows.length - keep.length;
      keep.forEach((i) => {
        const r = this.rows[i]!;
        const sc = this.scales[i]!;
        this.samples.push(
          Number.isFinite(sc)
            ? { f: r, x, y, group: this.idx, scale: sc }
            : { f: r, x, y, group: this.idx },
        );
      });
      this.idx++;
      this.attempt = 0;
    } else if (++this.attempt > this.retries) {
      this.failed = true;
      return { idx: this.idx, phase: 'failed', progress: 0 };
    }
    this.rows = [];
    this.scales = [];
    this.t0 = t;
    return this.idx >= this.dots.length
      ? { idx: this.idx, phase: 'done', progress: 1 }
      : { idx: this.idx, phase: 'settle', progress: 0 };
  }
}
