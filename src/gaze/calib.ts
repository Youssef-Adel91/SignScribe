import type { Sample } from './core';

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
      this.rows.forEach((r, i) => {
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
