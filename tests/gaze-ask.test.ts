import { describe, expect, it } from 'vitest';
import { ASK, EyeSelector, zoomLayout, type AskCtx, type SelectStep } from '../src/gaze/ask';
import { TileChooser, type HintTarget } from '../src/gaze/rules';

const W = 1366;
const H = 768;
const ctx: AskCtx = { ask: true, allowFire: true, W, H, labelOf: (id) => `Button ${id}` };
const box = (id: string, x: number, y: number): HintTarget => ({
  id,
  rect: { x, y, w: 120, h: 80 },
});
// three small buttons close together, and one far away (like a keyboard row next to a Back button)
const A = box('a', 400, 120);
const B = box('b', 540, 120);
const C = box('c', 680, 120);
const FAR = box('far', 1100, 600);
const TARGETS = [A, B, C, FAR];
const mid = (a: HintTarget, b: HintTarget) => ({
  x: (a.rect.x + b.rect.x + a.rect.w) / 2,
  y: a.rect.y + a.rect.h / 2,
});
const centre = (g: HintTarget) => ({ x: g.rect.x + g.rect.w / 2, y: g.rect.y + g.rect.h / 2 });

function rng(seed: number) {
  let s = seed >>> 0;
  const u = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
  return { n: () => Math.sqrt(-2 * Math.log(u() + 1e-12)) * Math.cos(2 * Math.PI * u()) };
}

/** drive a selector at 15 estimates a second; `gaze(t)` is where the (made-up) estimate is */
function drive(
  sel: EyeSelector,
  from: number,
  to: number,
  gaze: (t: number) => { x: number; y: number } | null,
  sigma = 150,
  options = ctx,
): { steps: SelectStep[]; first: (f: (s: SelectStep) => boolean) => number | null } {
  const steps: SelectStep[] = [];
  const times: number[] = [];
  for (let t = from; t <= to; t += 66) {
    steps.push(sel.step(t, gaze(t), TARGETS, sigma, options));
    times.push(t);
  }
  return {
    steps,
    first: (f) => {
      const i = steps.findIndex(f);
      return i < 0 ? null : times[i];
    },
  };
}

describe('zoomLayout', () => {
  it('puts 2 or 3 big choices side by side, left to right, inside the screen, with a gap between them', () => {
    for (const n of [2, 3]) {
      const r = zoomLayout(n, W, H);
      expect(r).toHaveLength(n);
      for (let i = 0; i < n; i++) {
        expect(r[i].x).toBeGreaterThanOrEqual(0);
        expect(r[i].x + r[i].w).toBeLessThanOrEqual(W);
        expect(r[i].y).toBeGreaterThanOrEqual(0);
        expect(r[i].y + r[i].h).toBeLessThanOrEqual(H);
        // far bigger than the 150-350 px error of the guess was measured to be on one person
        expect(r[i].w).toBeGreaterThan(300);
        if (i > 0)
          expect(r[i].x - (r[i - 1].x + r[i - 1].w)).toBeGreaterThanOrEqual(ASK.gapFrac * W - 1);
      }
    }
  });
});

describe('TileChooser.snapshot', () => {
  it('is not unsure when one button clearly leads, and is unsure with two or three in the running', () => {
    const ch = new TileChooser();
    for (let t = 0; t <= 400; t += 66) ch.step(t, centre(FAR), TARGETS, 150, false);
    expect(ch.snapshot(ASK.minBest, ASK.keep, ASK.floor, ASK.max).unsure).toBe(false);

    const two = new TileChooser();
    for (let t = 0; t <= 1500; t += 66) two.step(t, mid(A, B), TARGETS, 150, false);
    const s2 = two.snapshot(ASK.minBest, ASK.keep, ASK.floor, ASK.max);
    expect(s2.unsure).toBe(true);
    expect(s2.ids).toEqual(expect.arrayContaining(['a', 'b']));

    const three = new TileChooser();
    for (let t = 0; t <= 1500; t += 66) three.step(t, centre(B), TARGETS, 190, false);
    const s3 = three.snapshot(ASK.minBest, ASK.keep, ASK.floor, ASK.max);
    expect(s3.unsure).toBe(true);
    expect(s3.ids.length).toBeLessThanOrEqual(ASK.max);
    expect(s3.ids).toContain('b');
  });
});

describe('EyeSelector (ask when unsure)', () => {
  it('chooses a clear target exactly as before and never opens the big choices', () => {
    const sel = new EyeSelector();
    const r = rng(1);
    const d = drive(sel, 0, 4000, () => ({
      x: centre(FAR).x + r.n() * 40,
      y: centre(FAR).y + r.n() * 40,
    }));
    expect(d.first((s) => s.fire === 'far')).not.toBeNull();
    expect(d.first((s) => s.fire === 'far')!).toBeLessThan(2000);
    expect(d.steps.some((s) => s.view !== null)).toBe(false);
    expect(sel.stats.opened).toBe(0);
  });

  it('without the ask setting it never opens, even between two buttons', () => {
    const sel = new EyeSelector();
    const d = drive(sel, 0, 6000, () => mid(A, B), 150, { ...ctx, ask: false });
    expect(d.steps.some((s) => s.view !== null)).toBe(false);
  });

  it('between two buttons: numbers first, then two big choices; looking at the second picks the second button', () => {
    const sel = new EyeSelector();
    const r = rng(7);
    const between = () => ({ x: mid(A, B).x + r.n() * 12, y: mid(A, B).y + r.n() * 12 });
    const d1 = drive(sel, 0, 3500, between);
    const opened = d1.first((s) => s.view?.phase === 'numbering');
    expect(opened).not.toBeNull();
    // about a second and a half of looking before it asks (heuristic budget, not a measured number)
    expect(opened!).toBeLessThan(3000);
    // nothing was chosen by guessing in the meantime
    expect(d1.steps.every((s) => s.fire === null)).toBe(true);
    const view = d1.steps.find((s) => s.view)!.view!;
    expect(view.items.map((i) => i.id)).toEqual(['a', 'b']);
    expect(view.items.map((i) => i.n)).toEqual([1, 2]);
    expect(view.items[0].label).toBe('Button a');

    // the numbers turn into big choices; the eyes travel to the second one
    const bigB = view.items[1].big;
    const bigA = view.items[0].big;
    const t0 = opened!;
    const at = (t: number) =>
      t < t0 + ASK.numberMs + ASK.settleMs
        ? mid(A, B) // still looking at the old place while the eyes travel
        : { x: bigB.x + bigB.w / 2 + r.n() * 40, y: bigB.y + bigB.h / 2 + r.n() * 40 };
    const d2 = drive(sel, t0 + 66, t0 + 6000, at);
    expect(d2.steps.some((s) => s.view?.phase === 'zoom')).toBe(true);
    const picked = d2.first((s) => s.fire !== null);
    expect(picked).not.toBeNull();
    expect(d2.steps.find((s) => s.fire)!.fire).toBe('b');
    expect(d2.steps.find((s) => s.fire)!.closed).toBe('picked');
    expect(picked! - t0).toBeLessThan(ASK.numberMs + ASK.settleMs + 2500);
    // the two big choices really are apart: a guess in the middle of one is nowhere near the other
    expect(bigA.x + bigA.w).toBeLessThan(bigB.x);
    expect(sel.stats).toMatchObject({ opened: 1, picked: 1 });
    expect(sel.active).toBe(false);
  });

  it('three candidates give three numbered big choices, and the first one can be picked', () => {
    const sel = new EyeSelector();
    const r = rng(11);
    // between all three, estimate spread wide like the real error
    const wide = () => ({ x: centre(B).x + r.n() * 70, y: centre(B).y + r.n() * 30 });
    // stop as soon as it asks, so the next part starts from the moment the numbers appear
    const d1 = { steps: [] as SelectStep[] };
    let opened: number | null = null;
    for (let t = 0; t <= 6000 && opened === null; t += 66) {
      const st = sel.step(t, wide(), TARGETS, 200, ctx);
      d1.steps.push(st);
      if (st.view) opened = t;
    }
    const view = d1.steps.find((s) => s.view)?.view;
    expect(view).toBeDefined();
    expect(view!.items.length).toBe(3);
    expect(view!.items.map((i) => i.id)).toEqual(['a', 'b', 'c']);
    const t0 = opened!;
    const big1 = view!.items[0].big;
    const d2 = drive(
      sel,
      t0 + 66,
      t0 + 6000,
      (t) =>
        t < t0 + ASK.numberMs + ASK.settleMs
          ? centre(B)
          : { x: big1.x + big1.w / 2 + r.n() * 40, y: big1.y + big1.h / 2 + r.n() * 40 },
      200,
    );
    expect(d2.steps.find((s) => s.fire)?.fire).toBe('a');
  });

  it('ignores where the eyes are while they travel to the big choices (no pick from the old spot)', () => {
    const sel = new EyeSelector();
    const d1 = drive(sel, 0, 3500, () => mid(A, B));
    const t0 = d1.first((s) => s.view !== null)!;
    // keep staring at the old place: the settling time must not pick anything, and nothing gathers evidence for a big choice
    const d2 = drive(sel, t0 + 66, t0 + ASK.numberMs + ASK.settleMs - 70, () => mid(A, B));
    expect(d2.steps.every((s) => s.fire === null)).toBe(true);
  });

  it('closes without choosing when nobody picks (timeout)', () => {
    const sel = new EyeSelector();
    const d1 = drive(sel, 0, 3500, () => mid(A, B));
    const t0 = d1.first((s) => s.view !== null)!;
    // the face is lost: no estimates at all
    const d2 = drive(sel, t0 + 66, t0 + ASK.numberMs + ASK.zoomMs + 500, () => null);
    expect(d2.steps.every((s) => s.fire === null)).toBe(true);
    expect(d2.steps.find((s) => s.closed)?.closed).toBe('timeout');
    expect(sel.stats.timeout).toBe(1);
  });

  it('closes without choosing when the eyes stay away from every big choice', () => {
    const sel = new EyeSelector();
    const d1 = drive(sel, 0, 3500, () => mid(A, B));
    const t0 = d1.first((s) => s.view !== null)!;
    const start = t0 + ASK.numberMs + ASK.settleMs;
    // far outside all of them: the top-left corner, farther than awayPx from the big choices
    const d2 = drive(sel, t0 + 66, start + ASK.awayMs + 1500, () => ({ x: 5, y: 5 }));
    expect(d2.steps.every((s) => s.fire === null)).toBe(true);
    expect(d2.steps.find((s) => s.closed)?.closed).toBe('away');
  });

  it('does not ask again straight after it closed (cooldown), then can ask again', () => {
    const sel = new EyeSelector();
    const d1 = drive(sel, 0, 3500, () => mid(A, B));
    const t0 = d1.first((s) => s.view !== null)!;
    // the face is lost until it times out (the clock keeps going forward)
    const dClose = drive(sel, 3566, t0 + ASK.numberMs + ASK.zoomMs + 500, () => null);
    const tc = dClose.first((s) => s.closed !== null)!;
    const tEnd = t0 + ASK.numberMs + ASK.zoomMs + 500;
    // looking between the two again right away: quiet during the cooldown
    const d3 = drive(sel, tEnd + 66, tc + ASK.cooldownMs - 200, () => mid(A, B));
    expect(d3.steps.some((s) => s.view !== null)).toBe(false);
    const d4 = drive(sel, tc + ASK.cooldownMs, tc + ASK.cooldownMs + 5000, () => mid(A, B));
    expect(d4.steps.some((s) => s.view !== null)).toBe(true);
    expect(sel.stats.opened).toBe(2);
  });

  it('closes when the hand takes over or the setting is turned off', () => {
    const sel = new EyeSelector();
    const d1 = drive(sel, 0, 3500, () => mid(A, B));
    const t0 = d1.first((s) => s.view !== null)!;
    expect(sel.active).toBe(true);
    const r = sel.step(t0 + 100, mid(A, B), TARGETS, 150, { ...ctx, allowFire: false });
    expect(r.view).toBeNull();
    expect(sel.active).toBe(false);
    expect(sel.stats.cancel).toBe(1);
  });

  it('closes when the real buttons are gone (the screen changed)', () => {
    const sel = new EyeSelector();
    const d1 = drive(sel, 0, 3500, () => mid(A, B));
    const t0 = d1.first((s) => s.view !== null)!;
    const later = t0 + ASK.numberMs + 200;
    const r = sel.step(later, mid(A, B), [FAR], 150, ctx);
    expect(r.closed).toBe('cancel');
    expect(sel.active).toBe(false);
  });
});
