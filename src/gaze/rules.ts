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

/** how far (px) the gaze is from the nearest button, Infinity when there are no buttons */
export function nearestDistance(
  g: { x: number; y: number },
  targets: ReadonlyArray<HintTarget>,
): number {
  let best = Infinity;
  for (const { rect: r } of targets) {
    const dx = Math.max(r.x - g.x, 0, g.x - (r.x + r.w));
    const dy = Math.max(r.y - g.y, 0, g.y - (r.y + r.h));
    best = Math.min(best, Math.hypot(dx, dy));
  }
  return best;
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

/** Evidence chooser settings (heuristics, not measured; docs/GAZE.md). Times in ms, sigma in px. */
export const CHOOSER = {
  /** how fast old evidence fades: a look 2 s ago counts about a third */
  tauMs: 2000,
  /** evidence (about "seconds of looking at it") a button needs before it is chosen */
  fireScore: 0.8,
  /** the leading button needs this many times the evidence of the runner-up to be chosen */
  margin: 1.5,
  /** another button takes the lead only with this many times the evidence of the current one (no flicker) */
  switchRatio: 1.3,
  /** the spread of the "this is where the eyes are" guess; follows the person's own measured error between these */
  minSigma: 60,
  maxSigma: 200,
  /** evidence falls off with this fraction of sigma: the guess is trusted most near the middle, not over the whole error range */
  sharp: 0.6,
  /**
   * each estimate gives its evidence relative to the NEAREST button, but never less than this share of a full "right on it":
   * a guess that is a bit off every button (the usual case: off by 150-350 px) still counts fully for the button it is nearest
   * to, as long as that button is clearly nearer than the others (the margin rule); a guess far from all of them still counts little
   */
  minBest: 0.2,
  /** after a choice the same button needs the eyes to leave it for this long before it can be chosen again */
  rearmMs: 800,
  /** evidence below this is not shown */
  showFrom: 0.05,
} as const;

export interface ChooserStep {
  /** the button in the lead (null while nothing has enough evidence), and how close it is to being chosen (0..1) */
  id: string | null;
  progress: number;
  /** set on the one estimate a button is chosen */
  fire: string | null;
  /** every button's evidence as 0..1 of what choosing needs: drives the live tint */
  heat: Record<string, number>;
}

/**
 * Choosing with the eyes by EVIDENCE instead of by one point. A webcam estimate is off by a few hundred pixels and jumps around,
 * so "the point rested on a button for 1.5 s" almost never happens. Here every estimate gives each button a share of the
 * evidence (a Gaussian of its distance to the button: 1 when the guess is on it); the evidence
 * of every button fades with time, and a button is chosen when it has enough evidence AND clearly more than the runner-up.
 * A guess that jumps to a neighbour for a moment adds a little to the neighbour and takes nothing away from the real one.
 * Estimates that are missing (a blink) only let the evidence fade. Pure, so tested with made-up tracks.
 */
export class TileChooser {
  private score = new Map<string, number>();
  private last: number | null = null;
  private current: string | null = null;
  private locked: string | null = null;
  private leftAt = -Infinity;

  constructor(private readonly cfg: { readonly [K in keyof typeof CHOOSER]: number } = CHOOSER) {}

  step(
    t: number,
    gaze: { x: number; y: number } | null,
    targets: ReadonlyArray<HintTarget>,
    sigma: number,
    allowFire = true,
  ): ChooserStep {
    const c = this.cfg;
    const dt = this.last === null ? 0 : Math.max(0, Math.min(250, t - this.last));
    this.last = t;
    const fade = Math.exp(-dt / c.tauMs);
    const next = new Map<string, number>();
    for (const g of targets) next.set(g.id, (this.score.get(g.id) ?? 0) * fade);
    this.score = next;

    const s = c.sharp * Math.min(c.maxSigma, Math.max(c.minSigma, sigma));
    if (gaze && dt > 0) {
      const w = new Map<string, number>();
      let sum = 0;
      for (const { id, rect: r } of targets) {
        const dx = Math.max(r.x - gaze.x, 0, gaze.x - (r.x + r.w));
        const dy = Math.max(r.y - gaze.y, 0, gaze.y - (r.y + r.h));
        const v = Math.exp(-(dx * dx + dy * dy) / (2 * s * s));
        w.set(id, v);
        sum += v;
      }
      void sum;
      // relative to the nearest button (see CHOOSER.minBest); the clear-lead rule (margin) keeps neighbours from winning
      let m = 0;
      for (const v of w.values()) if (v > m) m = v;
      const norm = Math.max(m, c.minBest);
      if (this.locked) {
        const share = (w.get(this.locked) ?? 0) / norm;
        if (share < 0.3) {
          if (this.leftAt === -Infinity) this.leftAt = t;
          if (t - this.leftAt >= c.rearmMs) this.locked = null;
        } else this.leftAt = -Infinity;
      }
      // right after a choice nothing gathers evidence until the eyes have left the chosen button: its neighbours would win
      if (!this.locked)
        for (const [id, v] of w)
          this.score.set(id, (this.score.get(id) ?? 0) + (dt / 1000) * (v / norm));
    }

    // who leads: a challenger needs clearly more than the current leader
    let best: string | null = null;
    for (const [id, v] of this.score)
      if (best === null || v > (this.score.get(best) ?? 0)) best = id;
    const cur = this.current && this.score.has(this.current) ? this.current : null;
    if (best !== null && (this.score.get(best) ?? 0) >= c.showFrom) {
      if (
        !cur ||
        best === cur ||
        (this.score.get(best) ?? 0) >= c.switchRatio * (this.score.get(cur) ?? 0)
      )
        this.current = best;
      else this.current = cur;
    } else this.current = null;

    const heat: Record<string, number> = {};
    for (const [id, v] of this.score) heat[id] = v < c.showFrom ? 0 : Math.min(1, v / c.fireScore);
    if (!this.current) return { id: null, progress: 0, fire: null, heat };
    const mine = this.score.get(this.current) ?? 0;
    let second = 0;
    for (const [id, v] of this.score) if (id !== this.current && v > second) second = v;
    const clear = second === 0 || mine >= c.margin * second;
    if (mine >= c.fireScore && clear && !allowFire)
      return { id: this.current, progress: 1, fire: null, heat };
    if (mine >= c.fireScore && clear) {
      const fire = this.current;
      this.locked = fire;
      this.leftAt = -Infinity;
      this.current = null;
      for (const id of this.score.keys()) this.score.set(id, 0);
      return { id: fire, progress: 1, fire, heat: {} };
    }
    // enough evidence but not clearly ahead: stays just below full so the tint says "still deciding"
    const progress = Math.min(clear ? 1 : 0.95, mine / c.fireScore);
    return { id: this.current, progress, fire: null, heat };
  }

  /**
   * Who is still in the running right now, for "ask when unsure" (ask.ts). `unsure` = somebody has gathered real evidence
   * (`minBest`) but no button leads clearly, so the chooser will not fire by itself. `ids` = the buttons within `keep` of
   * the best one (at least `floor`), best first, at most `max`.
   */
  snapshot(
    minBest: number,
    keep: number,
    floor: number,
    max: number,
  ): { unsure: boolean; ids: string[] } {
    const all = [...this.score.entries()].sort((a, b) => b[1] - a[1]);
    const best = all[0]?.[1] ?? 0;
    if (best <= 0) return { unsure: false, ids: [] };
    const second = all[1]?.[1] ?? 0;
    const clear = second === 0 || best >= this.cfg.margin * second;
    const ids = all
      .filter(([, v]) => v >= Math.max(floor, keep * best))
      .slice(0, max)
      .map(([id]) => id);
    return { unsure: best >= minBest && !clear && ids.length >= 2, ids };
  }

  reset(): void {
    this.score.clear();
    this.current = null;
    this.last = null;
  }
}

/**
 * Drift correction learned from the hand. While the hand is resting on a button the eyes are almost always on it too, so an
 * estimate that falls outside that button is evidence of how far the estimate is off. Each such moment moves a small offset
 * (px) toward putting the estimate inside the button; an estimate already inside changes nothing. The offset is limited to
 * `maxPx` so a person looking away while pointing cannot pull it far. Reset on every new calibration.
 */
export class DriftLearner {
  dx = 0;
  dy = 0;
  samples = 0;

  constructor(
    private readonly maxPx = 150,
    private readonly rate = 0.05,
  ) {}

  /** the estimate already moved by the current offset */
  apply(p: { x: number; y: number }): { x: number; y: number } {
    return { x: p.x + this.dx, y: p.y + this.dy };
  }

  /** `corrected` is the estimate (px) after apply(); `rect` the button the hand is resting on */
  learn(
    corrected: { x: number; y: number },
    rect: { x: number; y: number; w: number; h: number },
  ): void {
    const cx = Math.min(rect.x + rect.w, Math.max(rect.x, corrected.x));
    const cy = Math.min(rect.y + rect.h, Math.max(rect.y, corrected.y));
    const ex = cx - corrected.x;
    const ey = cy - corrected.y;
    this.samples++;
    if (ex === 0 && ey === 0) return;
    this.dx = Math.max(-this.maxPx, Math.min(this.maxPx, this.dx + this.rate * ex));
    this.dy = Math.max(-this.maxPx, Math.min(this.maxPx, this.dy + this.rate * ey));
  }

  reset(): void {
    this.dx = 0;
    this.dy = 0;
    this.samples = 0;
  }
}
