import { CHOOSER, TileChooser, type ChooserStep, type HintTarget, type Rect } from './rules';

/**
 * "Ask when unsure" (Phase IV, eyes only). A webcam guess is off by a few hundred pixels, so two or three small buttons that
 * sit close together cannot be told apart by looking. When the chooser has gathered real evidence but no button leads
 * clearly, it does NOT guess: the candidates get numbers on the screen, and then they come up as a few BIG choices side by
 * side. Big choices are far apart compared with the error, so looking at one of them is enough to pick it.
 * Heuristics, not measured; docs/GAZE.md. Pure (no browser), tested with made-up gaze tracks and clocks.
 */
export const ASK = {
  /** the best button needs at least this much evidence before "no clear leader" counts as unsure */
  minBest: 0.5,
  /** the candidates: within this fraction of the best evidence, and at least `floor` */
  keep: 0.45,
  floor: 0.25,
  max: 3,
  /** how long "no clear leader" must last before the app asks (ms) */
  unsureMs: 1000,
  /** the numbers show on the real buttons for this long before the big choices come up (ms) */
  numberMs: 700,
  /** after the big choices come up the eyes need time to travel there: no evidence is gathered in this time (ms) */
  settleMs: 600,
  /** nobody picked: the big choices go away after this long, nothing is chosen (ms) */
  zoomMs: 8000,
  /** eyes farther than this (px) from every big choice for `awayMs` close it without choosing */
  awayPx: 120,
  awayMs: 3000,
  /** after the big choices closed the app does not ask again for this long (ms) */
  cooldownMs: 2500,
  /** big choices: side margin and gap as a share of the width, height as a share of the height */
  marginFrac: 0.06,
  gapFrac: 0.04,
  heightFrac: 0.5,
} as const;

export interface AskItem {
  id: string;
  /** 1, 2, 3 from left to right as the real buttons sit on the screen */
  n: number;
  label: string;
  /** where the real button is, and where its big copy is */
  orig: Rect;
  big: Rect;
  /** how much evidence the eyes gave this big choice, 0..1 of what choosing needs */
  heat: number;
}
export interface AskView {
  phase: 'numbering' | 'zoom';
  items: AskItem[];
}
export type AskClosed = 'picked' | 'timeout' | 'away' | 'cancel';
export interface AskStats {
  opened: number;
  picked: number;
  timeout: number;
  away: number;
  cancel: number;
}

/** the big choices side by side in the middle of the viewport, left to right; none overlaps another or leaves the screen */
export function zoomLayout(n: number, W: number, H: number): Rect[] {
  if (n < 1) return [];
  const mx = ASK.marginFrac * W;
  const gap = ASK.gapFrac * W;
  const tw = (W - 2 * mx - (n - 1) * gap) / n;
  const th = ASK.heightFrac * H;
  const y = (H - th) / 2 + 0.04 * H;
  return Array.from({ length: n }, (_, i) => ({ x: mx + i * (tw + gap), y, w: tw, h: th }));
}

const dist = (g: { x: number; y: number }, r: Rect): number => {
  const dx = Math.max(r.x - g.x, 0, g.x - (r.x + r.w));
  const dy = Math.max(r.y - g.y, 0, g.y - (r.y + r.h));
  return Math.hypot(dx, dy);
};

export interface AskCtx {
  ask: boolean;
  /** the eyes may choose (eye pointer on, hand not pointing) */
  allowFire: boolean;
  W: number;
  H: number;
  labelOf: (id: string) => string;
}

export interface SelectStep extends ChooserStep {
  view: AskView | null;
  /** set on the one estimate the big choices closed */
  closed: AskClosed | null;
}

/**
 * The eye chooser plus "ask when unsure". Without trouble it is exactly TileChooser. With trouble (see ASK) it numbers the
 * candidates, shows them big, and picks by looking at one of the big ones.
 */
export class EyeSelector {
  readonly stats: AskStats = { opened: 0, picked: 0, timeout: 0, away: 0, cancel: 0 };
  // the big choices need the eyes ON them (evidence not relative to the nearest one): a guess that is merely near one must not pick it
  private readonly zoom = new TileChooser({ ...CHOOSER, minBest: 1 });
  private view: AskView | null = null;
  private since: number | null = null;
  private openedAt = 0;
  private awaySince: number | null = null;
  private closedAt = -Infinity;
  private bigs: HintTarget[] = [];

  constructor(private readonly chooser = new TileChooser()) {}

  get active(): boolean {
    return this.view !== null;
  }

  step(
    t: number,
    gaze: { x: number; y: number } | null,
    targets: ReadonlyArray<HintTarget>,
    sigma: number,
    o: AskCtx,
  ): SelectStep {
    if (this.view && !(o.ask && o.allowFire)) this.close(t, 'cancel');
    if (this.view) return this.stepOpen(t, gaze, targets, sigma);
    if (!gaze) {
      this.chooser.reset();
      this.since = null;
      return { id: null, progress: 0, fire: null, heat: {}, view: null, closed: null };
    }
    const r = this.chooser.step(t, gaze, targets, sigma, o.allowFire);
    if (r.fire || !o.ask || !o.allowFire) {
      this.since = null;
      return { ...r, view: null, closed: null };
    }
    const snap = this.chooser.snapshot(ASK.minBest, ASK.keep, ASK.floor, ASK.max);
    if (!snap.unsure || t - this.closedAt < ASK.cooldownMs) {
      this.since = snap.unsure ? (this.since ?? t) : null;
      return { ...r, view: null, closed: null };
    }
    this.since ??= t;
    if (t - this.since < ASK.unsureMs) return { ...r, view: null, closed: null };
    this.open(t, snap.ids, targets, o);
    this.chooser.reset();
    return { id: null, progress: 0, fire: null, heat: {}, view: this.view, closed: null };
  }

  private open(t: number, ids: string[], targets: ReadonlyArray<HintTarget>, o: AskCtx): void {
    const found = ids
      .map((id) => targets.find((g) => g.id === id))
      .filter((g): g is HintTarget => g !== undefined)
      .sort((a, b) => a.rect.x - b.rect.x || a.rect.y - b.rect.y);
    if (found.length < 2) return;
    const bigs = zoomLayout(found.length, o.W, o.H);
    this.bigs = found.map((g, i) => ({ id: g.id, rect: bigs[i] }));
    this.view = {
      phase: 'numbering',
      items: found.map((g, i) => ({
        id: g.id,
        n: i + 1,
        label: o.labelOf(g.id),
        orig: g.rect,
        big: bigs[i],
        heat: 0,
      })),
    };
    this.openedAt = t;
    this.awaySince = null;
    this.zoom.reset();
    this.stats.opened++;
  }

  private stepOpen(
    t: number,
    gaze: { x: number; y: number } | null,
    targets: ReadonlyArray<HintTarget>,
    sigma: number,
  ): SelectStep {
    const none = { id: null, progress: 0, fire: null, heat: {} };
    const v = this.view!;
    const zoomAt = this.openedAt + ASK.numberMs;
    if (t < zoomAt) return { ...none, view: v, closed: null };
    if (t - zoomAt >= ASK.zoomMs) return this.finish(t, 'timeout', none);
    if (v.phase === 'numbering') {
      this.view = { ...v, phase: 'zoom' };
      this.zoom.reset();
    }
    // the real buttons moved away (the screen changed): nothing to choose any more
    if (v.items.some((it) => !targets.some((g) => g.id === it.id)))
      return this.finish(t, 'cancel', none);
    const settling = t < zoomAt + ASK.settleMs;
    const g = settling ? null : gaze;
    if (g && this.bigs.every((b) => dist(g, b.rect) > ASK.awayPx)) {
      this.awaySince ??= t;
      if (t - this.awaySince >= ASK.awayMs) return this.finish(t, 'away', none);
    } else this.awaySince = null;
    const r = this.zoom.step(t, g, this.bigs, sigma, true);
    if (r.fire) return this.finish(t, 'picked', { ...none, fire: r.fire, id: r.fire, progress: 1 });
    const next: AskView = {
      phase: 'zoom',
      items: v.items.map((it) => ({ ...it, heat: r.heat[it.id] ?? 0 })),
    };
    this.view = next;
    return { id: r.id, progress: r.progress, fire: null, heat: {}, view: next, closed: null };
  }

  private finish(
    t: number,
    why: AskClosed,
    base: {
      id: string | null;
      progress: number;
      fire: string | null;
      heat: Record<string, number>;
    },
  ): SelectStep {
    this.close(t, why);
    return { ...base, view: null, closed: why };
  }

  private close(t: number, why: AskClosed): void {
    this.view = null;
    this.bigs = [];
    this.closedAt = t;
    this.since = null;
    this.awaySince = null;
    this.stats[why]++;
    this.zoom.reset();
    this.chooser.reset();
  }

  reset(): void {
    this.view = null;
    this.bigs = [];
    this.since = null;
    this.awaySince = null;
    this.zoom.reset();
    this.chooser.reset();
  }
}
