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

/** how far (px) around a button still counts as "on it", because the estimate is never exact */
export const HINT_SLOP_PX = 24;

/**
 * Rule 1, "hint": when the eyes rest on one button for `holdMs` that button gets a stronger outline. Feedback only: choosing
 * is still done by pointing with the hand, so a wrong guess costs nothing. A short gap in the estimate (`graceMs`) does not
 * flicker the outline off.
 */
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
  step(t: number, gaze: { x: number; y: number } | null, targets: HintTarget[]): string | null {
    const hit = gaze ? this.hit(gaze, targets) : null;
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

  private hit(g: { x: number; y: number }, targets: HintTarget[]): string | null {
    let best: { id: string; d: number } | null = null;
    for (const { id, rect: r } of targets) {
      const dx = Math.max(r.x - g.x, 0, g.x - (r.x + r.w));
      const dy = Math.max(r.y - g.y, 0, g.y - (r.y + r.h));
      const d = Math.hypot(dx, dy);
      if (d <= HINT_SLOP_PX && (!best || d < best.d)) best = { id, d };
    }
    return best?.id ?? null;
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
    private readonly awayMs = 6000,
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
      if (this.shownAt === null && this.armed && t - this.awaySince >= this.awayMs) this.shownAt = t;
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
