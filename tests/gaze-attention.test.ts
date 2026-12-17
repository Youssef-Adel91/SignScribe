import { beforeEach, describe, expect, it } from 'vitest';
import {
  ADAPT,
  addDwell,
  ATTENTION_KEY,
  emptyProfile,
  forgetProfile,
  loadProfile,
  parseProfile,
  saveProfile,
  targetKey,
  topTargets,
} from '../src/gaze/attention';
import { hottest } from '../src/gaze/heat';
import { HighlightRule, nearestTarget } from '../src/gaze/rules';

const A = targetKey({ type: 'CHOOSE_CONTEXT', place: 'clinic' });
const B = targetKey({ type: 'CHOOSE_CONTEXT', place: 'shop' });
const C = targetKey({ type: 'CHOOSE_CONTEXT', place: 'school' });

describe('adaptive layout: what was looked at', () => {
  beforeEach(() => localStorage.clear());
  it('needs enough looking on a screen before anything changes', () => {
    const p = emptyProfile();
    addDwell(p, 4, A, 3000);
    expect(topTargets(p, 4)).toEqual([]); // under minTotalMs
    addDwell(p, 4, B, 2500);
    expect(topTargets(p, 4)).toEqual([A, B]);
  });
  it('keeps at most two, most looked first, and drops small shares', () => {
    const p = emptyProfile();
    addDwell(p, 4, A, 2000);
    addDwell(p, 4, B, 9000);
    addDwell(p, 4, C, 5000);
    addDwell(p, 4, targetKey({ type: 'YES' }), 500);
    expect(topTargets(p, 4)).toEqual([B, C]);
  });
  it('screens are separate, and bad numbers are ignored', () => {
    const p = emptyProfile();
    addDwell(p, 4, A, 8000);
    addDwell(p, 4, A, Number.NaN);
    addDwell(p, 4, A, -5);
    expect(topTargets(p, 10)).toEqual([]);
    expect(p.screens['4']![A]).toBe(8000);
  });
  it('a single button is capped so one long stare cannot freeze the layout forever', () => {
    const p = emptyProfile();
    addDwell(p, 4, A, ADAPT.capMs * 3);
    expect(p.screens['4']![A]).toBe(ADAPT.capMs);
  });
  it('stores only button keys and milliseconds, and survives broken storage', () => {
    const p = emptyProfile();
    addDwell(p, 4, A, 6000);
    p.sessions = 2;
    saveProfile(p);
    const raw = JSON.parse(localStorage.getItem(ATTENTION_KEY)!);
    // only milliseconds per button and per coarse cell of the screen: never gaze points
    expect(raw).toEqual({ v: 1, screens: { '4': { [A]: 6000 } }, sessions: 2, cells: {} });
    expect(loadProfile()).toEqual(p);
    localStorage.setItem(ATTENTION_KEY, '{oops');
    expect(loadProfile()).toEqual(emptyProfile());
    expect(parseProfile({ v: 2, screens: {} })).toEqual(emptyProfile());
    expect(
      parseProfile({ v: 1, screens: { x: { a: 1 }, '4': { a: 'many', b: 50 } }, sessions: -3 }),
    ).toEqual({
      v: 1,
      screens: { '4': { b: 50 } },
      sessions: 0,
      cells: {},
    });
    forgetProfile();
    expect(localStorage.getItem(ATTENTION_KEY)).toBeNull();
  });
});

describe('live highlight', () => {
  it('hottest() finds the cluster, not the middle of all points', () => {
    const pts = [
      ...Array.from({ length: 60 }, (_, i) => ({
        x: 0.8 + (i % 5) * 0.004,
        y: 0.2 + (i % 3) * 0.004,
      })),
      ...Array.from({ length: 20 }, (_, i) => ({ x: (i * 0.37) % 1, y: (i * 0.61) % 1 })),
    ];
    const h = hottest(pts)!;
    expect(Math.abs(h.x - 0.81)).toBeLessThan(0.04);
    expect(Math.abs(h.y - 0.2)).toBeLessThan(0.05);
    expect(h.share).toBeGreaterThan(0.7);
    expect(hottest([])).toBeNull();
    expect(hottest([{ x: 2, y: 0.5 }])).toBeNull();
  });
  it('the rule waits for enough estimates, shows for a while, then rests', () => {
    const r = new HighlightRule(10, 30000, 4000);
    let t = 0;
    const seen: string[] = [];
    for (let i = 0; i < 9; i++) seen.push(r.step((t += 66), 6, true));
    expect(seen.every((s) => s === 'off')).toBe(true);
    expect(r.step((t += 66), 6, true)).toBe('start');
    expect(r.step((t += 1000), 6, true)).toBe('on');
    expect(r.step((t += 3500), 6, true)).toBe('off');
    for (let i = 0; i < 20; i++) expect(r.step((t += 66), 6, true)).toBe('off'); // resting: under everyMs
    t += 30000;
    expect(r.step(t, 6, true)).toBe('start');
  });
  it('a new screen starts counting again and estimates without a point do not count', () => {
    const r = new HighlightRule(3, 0, 1000);
    r.step(0, 6, true);
    r.step(10, 6, true);
    expect(r.step(20, 7, true)).toBe('off'); // new screen: count 1
    expect(r.step(30, 7, false)).toBe('off');
    expect(r.step(40, 7, true)).toBe('off');
    expect(r.step(50, 7, true)).toBe('start');
  });
  it('nearestTarget picks the closest button within the reach', () => {
    const t = [
      { id: 'a', rect: { x: 0, y: 0, w: 100, h: 50 } },
      { id: 'b', rect: { x: 300, y: 0, w: 100, h: 50 } },
    ];
    expect(nearestTarget({ x: 150, y: 25 }, t, 60)).toBe('a');
    expect(nearestTarget({ x: 250, y: 25 }, t, 60)).toBe('b');
    expect(nearestTarget({ x: 200, y: 25 }, t, 60)).toBeNull();
  });
});
