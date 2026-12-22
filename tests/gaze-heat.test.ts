import { describe, expect, it } from 'vitest';
import { colour, density, GazeLog } from '../src/gaze/heat';

describe('density', () => {
  it('peaks at the densest point and is scaled to 1', () => {
    const pts = [...Array(30)].map(() => ({ x: 0.5, y: 0.5 }));
    pts.push({ x: 0.1, y: 0.1 }, { x: 0.9, y: 0.9 });
    const d = density(pts, 40, 20, 1.5);
    let best = 0;
    d.forEach((v, i) => v > d[best]! && (best = i));
    expect([best % 40, Math.floor(best / 40)]).toEqual([20, 10]);
    expect(d[best]).toBeCloseTo(1, 6);
  });
  it('drops points off the screen instead of clipping them to the border', () => {
    const d = density([{ x: 1.5, y: 0.5 }, { x: -0.1, y: 0.5 }], 20, 10, 1);
    expect(Math.max(...d)).toBe(0);
  });
  it('empty input is all zero', () => {
    expect(Math.max(...density([], 8, 8, 1))).toBe(0);
  });
});

describe('colour', () => {
  it('empty is transparent, the peak is opaque-ish red, the middle is green-yellow', () => {
    expect(colour(0)[3]).toBe(0);
    expect(colour(1).slice(0, 3)).toEqual([255, 0, 0]);
    const mid = colour(0.5);
    expect(mid[1]).toBeGreaterThan(200);
  });
});

describe('GazeLog', () => {
  it('keeps points per screen and exports pixels for heatmap.py', () => {
    const l = new GazeLog();
    l.record(1, 0.5, 0.25, 10);
    l.record(6, 0.1, 0.9, 20);
    expect(l.screens()).toEqual([1, 6]);
    expect(l.points(6)).toHaveLength(1);
    expect(l.toCsv(1, 1000, 800)).toBe('x,y,screen,t_ms\n500,200,1,10\n');
    l.clear();
    expect(l.size).toBe(0);
  });
  it('never grows without limit', () => {
    const l = new GazeLog(100);
    for (let i = 0; i < 1000; i++) l.record(1, 0.5, 0.5, i);
    expect(l.size).toBeLessThanOrEqual(100);
  });
});
