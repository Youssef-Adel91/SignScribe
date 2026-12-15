import { describe, expect, it } from 'vitest';
import { AwayRule, HintRule, type HintTarget } from '../src/gaze/rules';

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
