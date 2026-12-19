import { describe, expect, it } from 'vitest';
import { AwayRule, EYE_REACH_PX, EyeDwell, HINT_SLOP_PX, HintRule, hintSlop, MoveGuard, type HintTarget } from '../src/gaze/rules';

const btn = (id: string, x: number, y: number): HintTarget => ({ id, rect: { x, y, w: 100, h: 50 } });
const T = [btn('a', 100, 100), btn('b', 400, 100)];

describe('HintRule', () => {
  it('outlines a button only after the eyes rested on it for the hold time', () => {
    const r = new HintRule(800, 300);
    expect(r.step(0, { x: 150, y: 120 }, T)).toBeNull();
    expect(r.step(700, { x: 152, y: 121 }, T)).toBeNull();
    expect(r.step(800, { x: 150, y: 120 }, T)).toBe('a');
  });
  it('never fires on empty space', () => {
    const r = new HintRule();
    for (let t = 0; t < 3000; t += 100) expect(r.step(t, { x: 300, y: 300 }, T)).toBeNull();
  });
  it('a point just outside the button still counts (the estimate is never exact), a far one does not', () => {
    const r = new HintRule(0, 300);
    expect(r.step(0, { x: 90, y: 120 }, T)).toBe('a');
    const r2 = new HintRule(0, 300);
    expect(r2.step(0, { x: 60, y: 120 }, T)).toBeNull();
  });
  it('a short gap in the estimate does not flicker it off, a long one does', () => {
    const r = new HintRule(500, 300);
    r.step(0, { x: 150, y: 120 }, T);
    expect(r.step(500, { x: 150, y: 120 }, T)).toBe('a');
    expect(r.step(650, null, T)).toBe('a');
    expect(r.step(900, null, T)).toBeNull();
  });
  it('looking at another button takes the outline away at once and starts the timer again', () => {
    const r = new HintRule(500, 300);
    r.step(0, { x: 150, y: 120 }, T);
    expect(r.step(500, { x: 150, y: 120 }, T)).toBe('a');
    expect(r.step(550, { x: 450, y: 120 }, T)).toBeNull();
    expect(r.step(1050, { x: 450, y: 120 }, T)).toBe('b');
  });
});

describe('AwayRule', () => {
  const off = { faceSeen: true, gaze: { x: 1.6, y: 0.5 }, active: true };
  const on = { faceSeen: true, gaze: { x: 0.5, y: 0.5 }, active: true };

  it('shows the note after the eyes were off the screen long enough, then hides it by itself', () => {
    const r = new AwayRule(6000, 6000, 1500);
    expect(r.step(0, off)).toBe(false);
    expect(r.step(5900, off)).toBe(false);
    expect(r.step(6000, off)).toBe(true);
    expect(r.step(11900, off)).toBe(true);
    expect(r.step(12000, off)).toBe(false); // timed out
  });
  it('does not come back while the eyes stay away, only after they were back', () => {
    const r = new AwayRule(1000, 1000, 500);
    r.step(0, off);
    expect(r.step(1000, off)).toBe(true);
    expect(r.step(2000, off)).toBe(false);
    expect(r.step(9000, off)).toBe(false);
    r.step(9100, on);
    r.step(9700, on); // back for 600 ms >= 500
    r.step(9800, off);
    expect(r.step(10800, off)).toBe(true);
  });
  it('the eyes coming back remove the note at once', () => {
    const r = new AwayRule(1000, 5000, 500);
    r.step(0, off);
    expect(r.step(1000, off)).toBe(true);
    expect(r.step(1100, on)).toBe(false);
  });
  it('a lost face is not "looking away" and resets everything', () => {
    const r = new AwayRule(1000, 1000, 500);
    r.step(0, off);
    expect(r.step(800, { ...off, faceSeen: false })).toBe(false);
    expect(r.step(1500, off)).toBe(false); // clock restarted
  });
  it('is silent on screens where it does not apply', () => {
    const r = new AwayRule(100, 100, 50);
    r.step(0, { ...off, active: false });
    expect(r.step(5000, { ...off, active: false })).toBe(false);
  });
  it('a small error at the edge of the screen does not count as off the screen', () => {
    const r = new AwayRule(100, 100, 50);
    r.step(0, { faceSeen: true, gaze: { x: 1.05, y: 0.5 }, active: true });
    expect(r.step(5000, { faceSeen: true, gaze: { x: 1.05, y: 0.5 }, active: true })).toBe(false);
  });
  it('any activity clears the note and restarts the clock', () => {
    const r = new AwayRule(1000, 5000, 500);
    r.step(0, off);
    expect(r.step(1000, off)).toBe(true);
    r.activity(1100);
    expect(r.step(1200, off)).toBe(false);
    expect(r.step(2200, off)).toBe(true);
  });
});

describe('HintRule reach follows the measured error', () => {
  const far = [btn('a', 100, 100)];
  it('a gaze 120 px from the button is not "on it" with the default reach, but is with a reach measured for this person', () => {
    const g = { x: 100 - 120, y: 125 };
    const a = new HintRule(100, 100);
    a.step(0, g, far);
    expect(a.step(500, g, far)).toBeNull();
    const b = new HintRule(100, 100);
    b.step(0, g, far, 170);
    expect(b.step(500, g, far, 170)).toBe('a');
  });
  it('hintSlop: test median first, then the calibration error, then the default, always inside 24..220 px', () => {
    expect(hintSlop(184, 0.118, 1536)).toBe(184);
    expect(hintSlop(null, 0.118, 1536)).toBeCloseTo(0.118 * 1536, 9);
    expect(hintSlop(null, null, 1536)).toBe(HINT_SLOP_PX);
    expect(hintSlop(5, null, 1536)).toBe(HINT_SLOP_PX);
    expect(hintSlop(1142, null, 1536)).toBe(220);
    expect(hintSlop(Number.NaN, 0.1, 1000)).toBe(HINT_SLOP_PX);
  });
});

describe('MoveGuard', () => {
  const g = () => new MoveGuard(0.8, 1.25, 1000, 0.05);
  it('stays off while the head is near the calibration distance', () => {
    const m = g();
    for (let t = 0; t < 5000; t += 100) expect(m.step(t, 1.1)).toBe(false);
  });
  it('turns on only after the head stayed out of range for the hold time (a short lean does not count)', () => {
    const m = g();
    expect(m.step(0, 0.5)).toBe(false);
    expect(m.step(600, 0.5)).toBe(false);
    expect(m.step(700, 1.0)).toBe(false); // came back in time
    expect(m.step(800, 0.5)).toBe(false);
    expect(m.step(1900, 0.5)).toBe(true);
  });
  it('turns off again only when well inside the range (no flicker at the edge)', () => {
    const m = g();
    m.step(0, 1.5);
    expect(m.step(1200, 1.5)).toBe(true);
    expect(m.step(1300, 1.22)).toBe(true); // inside the limit but not inside the margin
    expect(m.step(1400, 1.1)).toBe(false);
  });
  it('no ratio (no face, no calibration) keeps the state; reset clears it', () => {
    const m = g();
    m.step(0, 0.5);
    m.step(1500, 0.5);
    expect(m.step(1600, null)).toBe(true);
    m.reset();
    expect(m.step(1700, null)).toBe(false);
  });
});

describe('EyeDwell (eye pointer: choose by looking)', () => {
  const T2 = [btn('a', 100, 100), btn('b', 400, 100)];
  const on = { x: 150, y: 125 };
  const run = (d: EyeDwell, from: number, to: number, g: { x: number; y: number } | null) => {
    let last = d.step(from, g, T2);
    const fired: string[] = [];
    for (let t = from; t <= to; t += 66) {
      last = d.step(t, g, T2);
      if (last.fire) fired.push(last.fire);
    }
    return { last, fired };
  };
  it('fills while the eyes rest on a button and chooses it once after the hold time', () => {
    const d = new EyeDwell(1500, 250, 600);
    const half = run(d, 0, 700, on);
    expect(half.last.id).toBe('a');
    expect(half.last.progress).toBeGreaterThan(0.4);
    expect(half.fired).toEqual([]);
    const rest = run(d, 766, 3000, on);
    expect(rest.fired).toEqual(['a']); // once, not again while still looking at it
  });
  it('the same button again needs the eyes to leave it first', () => {
    const d = new EyeDwell(1000, 250, 600);
    expect(run(d, 0, 1200, on).fired).toEqual(['a']);
    run(d, 1266, 2000, { x: 900, y: 600 }); // away for more than the re-arm time
    expect(run(d, 2066, 3200, on).fired).toEqual(['a']);
  });
  it('a blink keeps the progress, looking at another button starts again', () => {
    const d = new EyeDwell(1000, 250, 600);
    run(d, 0, 500, on);
    const blink = d.step(600, null, T2);
    expect(blink.id).toBe('a');
    const other = d.step(700, { x: 450, y: 125 }, T2);
    expect(other.id).toBe('b');
    expect(other.progress).toBe(0);
  });
  it('a guess well outside a button chooses nothing (the reach is small)', () => {
    const d = new EyeDwell(500, 250, 600);
    expect(run(d, 0, 2000, { x: 260, y: 125 }).fired).toEqual([]); // 60 px right of "a", 140 px left of "b"
    expect(EYE_REACH_PX).toBeLessThan(HINT_SLOP_PX * 2);
  });
});
