/**
 * Which frames ARE the moving sign (J, Z, and body actions in the Python tool). A port of `Segmenter` in
 * tools/dollarpy/dollar_logic.py: tests/fixtures/motion-golden.json (written by tools/dollarpy/make_motion_golden.py) proves
 * that both cut the same frames out of the same fingertip tracks.
 *
 * 1. The fingertip, smoothed with a median of its last `smooth` positions (one jumpy landmark frame disappears, so it neither
 *    starts nor ends a movement), and its speed in palm sizes per second.
 * 2. HOLD, then MOVE (the movement-hold model of sign phonology): a movement may only start right after the hand was still for
 *    `holdBeforeMs`, and it must get fast within `riseMs` of that hold. The hand travelling into place has no hold before it,
 *    so it is never taken for a letter.
 * 3. The path starts at the LAST still frame (the very start of the stroke is kept) and ends at the first frame of the closing
 *    still period of `endMs` (the closing hold is not part of the path).
 * 4. It must be long enough in time (`minMs`) and space (`minLength` palm sizes) and not longer than `maxMs` (then it is
 *    dropped, not judged, because it is more than one sign).
 * All numbers are heuristics (not measured on people): docs/GAZE.md, "Moving signs".
 */

export interface MotionConfig {
  startSpeed: number;
  stopSpeed: number;
  endMs: number;
  minMs: number;
  maxMs: number;
  minLength: number;
  holdBeforeMs: number;
  riseMs: number;
  smooth: number;
}

export type MotionReject = 'no-hold' | 'slow-rise' | 'too-long' | 'too-short' | 'too-small';

export interface MotionSegment {
  /** the fingertip path in pixels of the picture, one point per frame */
  path: { x: number; y: number }[];
  startT: number;
  endT: number;
  /** path length in palm sizes */
  length: number;
}

export interface MotionStep {
  state: 'idle' | 'moving';
  segment: MotionSegment | null;
  /** set on the frame a movement was dropped (or a start refused), for the debug panel */
  rejected: MotionReject | null;
  /** smoothed speed, palm sizes per second */
  speed: number;
}

const median = (v: number[]): number => {
  const s = [...v].sort((a, b) => a - b);
  const n = s.length;
  return n % 2 ? s[(n - 1) / 2]! : (s[n / 2 - 1]! + s[n / 2]!) / 2;
};

export class MotionSegmenter {
  private trail: { t: number; x: number; y: number }[] = [];
  private raw: { x: number; y: number }[] = [];
  private moving = false;
  private slowSince: number | null = null;
  private startT = 0;
  private stillStart: number | null = null;
  private lastStill: number | null = null;
  private prevRun: [number, number] | null = null;

  constructor(private readonly c: MotionConfig) {}

  get isMoving(): boolean {
    return this.moving;
  }

  reset(): void {
    this.trail = [];
    this.raw = [];
    this.moving = false;
    this.slowSince = null;
    this.stillStart = this.lastStill = null;
    this.prevRun = null;
  }

  /** one frame: fingertip (px) and the palm size (px) of that frame */
  feed(t: number, rawX: number, rawY: number, palm: number): MotionStep {
    const c = this.c;
    const ps = palm || 1;
    this.raw = [...this.raw, { x: rawX, y: rawY }].slice(-c.smooth);
    const x = median(this.raw.map((q) => q.x));
    const y = median(this.raw.map((q) => q.y));
    const prev = this.trail[this.trail.length - 1];
    const speed =
      prev && t > prev.t ? Math.hypot(x - prev.x, y - prev.y) / ps / ((t - prev.t) / 1000) : 0;
    this.trail.push({ t, x, y });
    const keep = c.maxMs + c.holdBeforeMs + c.riseMs + 500;
    while (this.trail.length > 0 && t - this.trail[0]!.t > keep) this.trail.shift();
    // stillness bookkeeping, every frame
    if (speed < c.stopSpeed) {
      if (this.stillStart === null) this.stillStart = t;
      this.lastStill = t;
    } else if (this.stillStart !== null) {
      this.prevRun = [this.stillStart, this.lastStill!];
      this.stillStart = null;
    }
    const out = (
      state: 'idle' | 'moving',
      segment: MotionSegment | null = null,
      rejected: MotionReject | null = null,
    ): MotionStep => ({
      state,
      segment,
      rejected,
      speed,
    });

    if (!this.moving) {
      if (speed < c.startSpeed) return out('idle');
      const run: [number, number] | null =
        this.stillStart !== null ? [this.stillStart, this.lastStill!] : this.prevRun;
      if (!run || run[1] - run[0] < c.holdBeforeMs) return out('idle', null, 'no-hold');
      if (t - run[1] > c.riseMs) return out('idle', null, 'slow-rise');
      this.moving = true;
      this.slowSince = null;
      this.startT = run[1];
      this.prevRun = null;
      return out('moving');
    }
    if (speed < c.stopSpeed) {
      if (this.slowSince === null) this.slowSince = t;
    } else this.slowSince = null;
    const ended = this.slowSince !== null && t - this.slowSince >= c.endMs;
    const tooLong = t - this.startT > c.maxMs;
    if (!ended && !tooLong) return out('moving');
    this.moving = false;
    if (tooLong && !ended) {
      this.slowSince = null;
      this.stillStart = null;
      this.prevRun = null;
      return out('idle', null, 'too-long');
    }
    const endT = this.slowSince!;
    this.slowSince = null;
    const path = this.trail
      .filter((q) => q.t >= this.startT && q.t <= endT)
      .map((q) => ({ x: q.x, y: q.y }));
    let length = 0;
    for (let i = 1; i < path.length; i++)
      length += Math.hypot(path[i]!.x - path[i - 1]!.x, path[i]!.y - path[i - 1]!.y);
    if (endT - this.startT < c.minMs || path.length < 2) return out('idle', null, 'too-short');
    if (length / ps < c.minLength) return out('idle', null, 'too-small');
    const seg = { path, startT: this.startT, endT, length: length / ps };
    this.trail = [];
    this.raw = [];
    this.stillStart = this.lastStill = null;
    this.prevRun = null;
    return out('idle', seg);
  }
}
