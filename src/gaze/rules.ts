/**
 * The two gaze rules (Phase IV). Both are small state machines with no browser inside, so they are tested with made-up
 * gaze points and clocks. Both are OFF by default (settings gazeHints / gazeAway) and neither ever chooses anything:
 * the gaze is a guess with an error of its own, so it only gives soft feedback.
 */

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface HintTarget {
  id: string;
  rect: Rect;
}

/** how far (px) around a button still counts as "on it" when nothing has been measured yet */
export const HINT_SLOP_PX = 24;
const SLOP_MAX_PX = 220;

/**
 * The slop follows the error of THIS person on THIS screen, because a 24 px reach is useless when the estimate is off by
 * 170 px (measured once on a real camera, see docs/GAZE.md). Order of trust: the median error of the last accuracy test, then
 * the calibration's leave-one-dot-out error, then the fixed default. Kept between 24 and 220 px so one wild number cannot
 * outline half the screen. A heuristic, not a measured limit.
 */
export function hintSlop(
  testMedianPx: number | null,
  cvError: number | null,
  screenWidthPx: number,
): number {
  const measured = testMedianPx ?? (cvError !== null ? cvError * screenWidthPx : null);
  if (measured === null || !Number.isFinite(measured)) return HINT_SLOP_PX;
  return Math.min(SLOP_MAX_PX, Math.max(HINT_SLOP_PX, measured));
}

/**
 * Rule 1, "hint": when the eyes rest on one button for `holdMs` that button gets a stronger outline. Feedback only: choosing
 * is still done by pointing with the hand, so a wrong guess costs nothing. A short gap in the estimate (`graceMs`) does not
 * flicker the outline off.
 */
/** the button nearest to the gaze (px) within `slop`, or null */
export function nearestTarget(
  g: { x: number; y: number },
  targets: ReadonlyArray<HintTarget>,
  slop: number,
): string | null {
  let best: { id: string; d: number } | null = null;
  for (const { id, rect: r } of targets) {
    const dx = Math.max(r.x - g.x, 0, g.x - (r.x + r.w));
    const dy = Math.max(r.y - g.y, 0, g.y - (r.y + r.h));
    const d = Math.hypot(dx, dy);
    if (d <= slop && (!best || d < best.d)) best = { id, d };
  }
  return best?.id ?? null;
}

export class HintRule {
  private on: string | null = null;
  private since = 0;
  private lastSeen = 0;
  private current: string | null = null;

  constructor(
    private readonly holdMs = 800,
    private readonly graceMs = 300,
  ) {}

  /** gaze in pixels of the viewport, or null (no estimate); returns the id to outline now, or null */
  step(
    t: number,
    gaze: { x: number; y: number } | null,
    targets: HintTarget[],
    slopPx = HINT_SLOP_PX,
  ): string | null {
    const hit = gaze ? this.hit(gaze, targets, slopPx) : null;
    if (hit) {
      if (hit !== this.on) {
        this.on = hit;
        this.since = t;
      }
      this.lastSeen = t;
      if (t - this.since >= this.holdMs) this.current = hit;
    } else if (t - this.lastSeen > this.graceMs) {
      this.on = null;
      this.current = null;
    }
    // looking at a different button takes the outline away at once
    if (this.current && this.on !== this.current) this.current = null;
    return this.current;
  }

  private hit(g: { x: number; y: number }, targets: HintTarget[], slop: number): string | null {
    return nearestTarget(g, targets, slop);
  }

  reset(): void {
    this.on = null;
    this.current = null;
  }
}

export interface AwayInput {
  /** a face is in the picture (no face = the person left or covers the camera: not the same as looking away) */
  faceSeen: boolean;
  /** the estimate, as parts of the screen, or null */
  gaze: { x: number; y: number } | null;
  /** the rule applies on this screen (spelling) */
  active: boolean;
}

/** estimates this far outside the screen (as a part of it) are "off the screen", so a small error at the edge does not count */
export const OFF_SCREEN_MARGIN = 0.12;

/**
 * Rule 2, "still there?": while spelling, if the eyes stay off the screen for `awayMs` the app shows a calm note for
 * `noticeMs`. It goes away by itself, when the eyes come back, or when the person does anything. It is shown once per time
 * away: after it has gone the eyes must come back for `backMs` before it can appear again.
 */
export class AwayRule {
  private awaySince: number | null = null;
  private shownAt: number | null = null;
  private backSince: number | null = null;
  private armed = true;

  constructor(
    /** the setting "still there? after N s" (screen 14) changes it while the app runs */
    public awayMs = 6000,
    private readonly noticeMs = 6000,
    private readonly backMs = 1500,
  ) {}

  /** true while the note should be on screen */
  step(t: number, i: AwayInput): boolean {
    if (!i.active || !i.faceSeen) {
      this.reset();
      return false;
    }
    const off =
      i.gaze === null ||
      i.gaze.x < -OFF_SCREEN_MARGIN ||
      i.gaze.x > 1 + OFF_SCREEN_MARGIN ||
      i.gaze.y < -OFF_SCREEN_MARGIN ||
      i.gaze.y > 1 + OFF_SCREEN_MARGIN;
    if (off) {
      this.backSince = null;
      if (this.awaySince === null) this.awaySince = t;
      if (this.shownAt === null && this.armed && t - this.awaySince >= this.awayMs)
        this.shownAt = t;
    } else {
      if (this.backSince === null) this.backSince = t;
      this.awaySince = null;
      if (this.shownAt !== null) this.shownAt = null; // the eyes are back: the note goes
      if (t - this.backSince >= this.backMs) this.armed = true;
    }
    if (this.shownAt !== null && t - this.shownAt >= this.noticeMs) {
      this.shownAt = null;
      this.armed = false; // timed out while still away: not again until the eyes have been back
    }
    return this.shownAt !== null;
  }

  /** the person did something (a gesture, a letter): the note goes and the clock starts again */
  activity(t: number): void {
    this.awaySince = null;
    this.shownAt = null;
    this.backSince = t;
  }

  reset(): void {
    this.awaySince = null;
    this.shownAt = null;
    this.backSince = null;
    this.armed = true;
  }
}

/**
 * "You moved": the head is too far from where it was at the calibration (distance ratio outside MOVE_LOW..MOVE_HIGH) for
 * `holdMs`. While true the app does not use the estimate (no outline, no "still there?", no heatmap points) because it
 * would be wrong, and the panel says so. It clears only when the ratio is back well inside the range (`margin`), so it does not
 * flicker at the edge. Null ratio (no face, or no calibration) leaves the state as it is.
 */
export class MoveGuard {
  private since: number | null = null;
  private moved = false;

  constructor(
    private readonly low: number,
    private readonly high: number,
    private readonly holdMs = 1000,
    private readonly margin = 0.05,
  ) {}

  step(t: number, ratio: number | null): boolean {
    if (ratio === null) return this.moved;
    const out = ratio < this.low || ratio > this.high;
    const back = ratio >= this.low + this.margin && ratio <= this.high - this.margin;
    if (this.moved) {
      if (back) {
        this.moved = false;
        this.since = null;
      }
    } else if (out) {
      this.since ??= t;
      if (t - this.since >= this.holdMs) this.moved = true;
    } else this.since = null;
    return this.moved;
  }

  reset(): void {
    this.since = null;
    this.moved = false;
  }
}

/**
 * Live heatmap highlight ("Where I look", screen 14). Once enough of the gaze has been collected on the screen that is open
 * (`minPoints` estimates since the last highlight, about 10 s at 15 a second), the part looked at most lights up for `showMs`,
 * then not again for `everyMs`. A new screen starts counting again. Feedback only: it never chooses and never moves anything.
 */
export class HighlightRule {
  private screen: number | null = null;
  private count = 0;
  private lastShown = -Infinity;
  private shownAt: number | null = null;

  constructor(
    private readonly minPoints = 150,
    private readonly everyMs = 30000,
    private readonly showMs = 4000,
  ) {}

  /** one estimate on `screen` (or null when there is none); returns 'start' the moment a highlight should appear,
   * 'on' while it stays, 'off' otherwise */
  step(t: number, screen: number, hasPoint: boolean): 'start' | 'on' | 'off' {
    if (screen !== this.screen) {
      this.screen = screen;
      this.count = 0;
      this.shownAt = null;
    }
    if (hasPoint) this.count++;
    if (this.shownAt !== null) {
      if (t - this.shownAt < this.showMs) return 'on';
      this.shownAt = null;
    }
    if (this.count >= this.minPoints && t - this.lastShown >= this.everyMs) {
      this.shownAt = t;
      this.lastShown = t;
      this.count = 0;
      return 'start';
    }
    return 'off';
  }

  reset(): void {
    this.screen = null;
    this.count = 0;
    this.shownAt = null;
  }
}

/** how long the eyes must rest on a button to choose it (longer than the hand's 0.8 s: the eyes also read). Heuristic. */
export const EYE_HOLD_MS = 1500;
/** a button chosen by the eyes can be chosen again only after the eyes left it for this long */
export const EYE_REARM_MS = 600;
/** how far outside a button (px) still counts for choosing; much smaller than the outline's reach, so a guess near the
 * edge of a button does not choose it */
export const EYE_REACH_PX = 40;

export interface EyeStep {
  /** the button being filled, and how full (0..1) */
  id: string | null;
  progress: number;
  /** set on the one frame a button is chosen */
  fire: string | null;
}

/**
 * Choosing with the eyes ("Eye pointer", off by default): rest on one button for `holdMs` and it is chosen, like pointing and
 * holding with the hand. A gap in the estimate shorter than `graceMs` (a blink) keeps the progress; moving to another button
 * starts again. After a choice the same button needs the eyes to leave it for `rearmMs` first (no repeated choosing while the
 * person keeps looking at it). The caller stops it whenever the hand points (the hand wins).
 */
export class EyeDwell {
  private id: string | null = null;
  private since = 0;
  private lastSeen = -Infinity;
  private locked: string | null = null;
  private leftAt = -Infinity;

  constructor(
    private readonly holdMs = EYE_HOLD_MS,
    private readonly graceMs = 250,
    private readonly rearmMs = EYE_REARM_MS,
  ) {}

  step(
    t: number,
    gaze: { x: number; y: number } | null,
    targets: ReadonlyArray<HintTarget>,
    reach = EYE_REACH_PX,
  ): EyeStep {
    const hit = gaze ? nearestTarget(gaze, targets, reach) : null;
    if (this.locked && hit !== this.locked) {
      if (this.leftAt === -Infinity) this.leftAt = t;
      if (t - this.leftAt >= this.rearmMs) this.locked = null;
    } else if (this.locked) this.leftAt = -Infinity;
    if (hit && hit !== this.locked) {
      if (hit !== this.id) {
        this.id = hit;
        this.since = t;
      }
      this.lastSeen = t;
    } else if (!hit && this.id && t - this.lastSeen <= this.graceMs) {
      // a short gap (a blink): keep filling
    } else {
      this.id = null;
    }
    if (!this.id) return { id: null, progress: 0, fire: null };
    const progress = Math.min(1, (t - this.since) / this.holdMs);
    if (progress >= 1) {
      const fire = this.id;
      this.locked = fire;
      this.leftAt = -Infinity;
      this.id = null;
      return { id: fire, progress: 1, fire };
    }
    return { id: this.id, progress, fire: null };
  }

  reset(): void {
    this.id = null;
  }
}
