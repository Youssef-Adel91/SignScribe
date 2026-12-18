import { describe, expect, it } from 'vitest';
import { limitByNeighbours, limitScale } from '../src/vision/targets';
import {
  heavyButton,
  addDwell,
  addEmpty,
  ADAPT,
  EMPTY,
  emptyHotspot,
  emptyProfile,
  GROW,
  growScales,
  parseProfile,
  placeChip,
  targetKey,
} from '../src/gaze/attention';

const A = targetKey({ type: 'A' });
const B = targetKey({ type: 'B' });

describe('live growth (growScales)', () => {
  it('nothing grows before there is enough looking on the screen', () => {
    const p = emptyProfile();
    addDwell(p, 4, A, 1500);
    expect(growScales(p, 4).size).toBe(0);
  });
  it('a button grows more the longer the eyes rest on it, between the base and the top size', () => {
    const at = (ms: number) => {
      const p = emptyProfile();
      addDwell(p, 4, A, ms);
      addDwell(p, 4, B, 2500);
      return growScales(p, 4).get(A)!;
    };
    expect(at(GROW.minMs)).toBeCloseTo(GROW.base, 3);
    expect(at(6000)).toBeGreaterThan(at(2000));
    expect(at(60000)).toBeCloseTo(GROW.max, 3);
    expect(at(6000)).toBeLessThan(GROW.max);
  });
  it('up to four buttons grow, small shares do not, and it works on any screen number', () => {
    const p = emptyProfile();
    for (const k of ['a', 'b', 'c', 'd', 'e'].map((t) => targetKey({ type: t })))
      addDwell(p, 9, k, 3000);
    expect(growScales(p, 9).size).toBe(GROW.maxCount);
    const q = emptyProfile();
    addDwell(q, 12, A, 9000);
    addDwell(q, 12, B, 600);
    expect([...growScales(q, 12).keys()]).toEqual([A]);
  });
});

describe('empty places', () => {
  it('rest on an empty place is counted per cell and found again as one place with its centre', () => {
    const p = emptyProfile();
    for (let i = 0; i < 100; i++)
      addEmpty(p, 4, 0.8 + 0.01 * Math.sin(i), 0.3 + 0.01 * Math.cos(i), 80);
    const h = emptyHotspot(p, 4)!;
    expect(h).not.toBeNull();
    expect(h.ms).toBeGreaterThanOrEqual(EMPTY.minMs);
    expect(h.x).toBeCloseTo(0.8, 1);
    expect(h.y).toBeCloseTo(0.3, 1);
    expect(h.share).toBeCloseTo(1, 5);
  });
  it('too little time, or a small share of the screen time, gives no place', () => {
    const few = emptyProfile();
    addEmpty(few, 4, 0.5, 0.5, 1500);
    expect(emptyHotspot(few, 4)).toBeNull();
    const small = emptyProfile();
    addEmpty(small, 4, 0.5, 0.5, 3000);
    addDwell(small, 4, A, 30000); // the buttons took most of the looking
    expect(emptyHotspot(small, 4)).toBeNull();
  });
  it('looking spread all over the screen gives no place; two places: the bigger one wins', () => {
    const spread = emptyProfile();
    for (let c = 0; c < EMPTY.cols; c += 3)
      for (let r = 0; r < EMPTY.rows; r += 3)
        addEmpty(spread, 4, (c + 0.5) / EMPTY.cols, (r + 0.5) / EMPTY.rows, 700);
    expect(emptyHotspot(spread, 4)).toBeNull();
    const two = emptyProfile();
    addEmpty(two, 4, 0.2, 0.8, 6000);
    addEmpty(two, 4, 0.9, 0.1, 9000);
    const h = emptyHotspot(two, 4)!;
    expect(h.x).toBeGreaterThan(0.85);
    expect(h.y).toBeLessThan(0.2);
  });
  it('bad numbers and places outside the screen are ignored, screens are separate', () => {
    const p = emptyProfile();
    addEmpty(p, 4, Number.NaN, 0.5, 100);
    addEmpty(p, 4, 0.5, 0.5, -3);
    addEmpty(p, 4, 1.4, 0.5, 100);
    expect(p.cells?.['4']).toBeUndefined();
    addEmpty(p, 4, 0.5, 0.5, 9000);
    expect(emptyHotspot(p, 10)).toBeNull();
  });
  it('a single cell is capped, and the saved profile round-trips with its cells; old profiles without cells still load', () => {
    const p = emptyProfile();
    addEmpty(p, 4, 0.5, 0.5, ADAPT.capMs * 3);
    expect(Object.values(p.cells!['4']!)[0]).toBe(ADAPT.capMs);
    const back = parseProfile(JSON.parse(JSON.stringify(p)));
    expect(back.cells).toEqual(p.cells);
    const old = parseProfile({ v: 1, sessions: 2, screens: { 4: { [A]: 100 } } });
    expect(old.cells).toEqual({});
    expect(old.screens['4']![A]).toBe(100);
    const junk = parseProfile({
      v: 1,
      sessions: 0,
      screens: {},
      cells: { 4: { '99,99': 100, x: 5, '3,3': 'no', '2,2': 700 } },
    });
    expect(junk.cells).toEqual({ '4': { '2,2': 700 } });
  });
});

describe('freezeFor (what a screen changes into is decided when it is entered)', () => {
  it('freezes once per entry of a screen, and coming back shows what happened since', async () => {
    const { gazeStore } = await import('../src/gaze/store');
    gazeStore.attention = emptyProfile();
    gazeStore.attentionAtStart = emptyProfile();
    gazeStore.frozenFor = null;
    addEmpty(gazeStore.attention, 4, 0.9, 0.9, 6000);
    gazeStore.freezeFor(4);
    expect(emptyHotspot(gazeStore.attentionAtStart, 4)).not.toBeNull();
    addEmpty(gazeStore.attention, 4, 0.1, 0.1, 40000);
    gazeStore.freezeFor(4); // same entry: nothing moves while the screen is used
    expect(emptyHotspot(gazeStore.attentionAtStart, 4)!.x).toBeGreaterThan(0.8);
    gazeStore.freezeFor(5); // another screen, then back to 4: the new looking is in
    gazeStore.freezeFor(4);
    expect(emptyHotspot(gazeStore.attentionAtStart, 4)!.x).toBeLessThan(0.2);
  });
});

describe('limitScale (a grown button never spoils the design)', () => {
  const view = { w: 1366, h: 768 };
  it('a big tile gets only a few px per side, a small button may use the whole top size', () => {
    const tile = limitScale(1.18, { w: 400, h: 200, cx: 600, cy: 400 }, view, 20);
    expect(tile).toBeCloseTo(1.1, 2); // 20 px a side on a 400 px tile
    expect(((tile - 1) * 400) / 2).toBeLessThanOrEqual(20.01);
    expect(limitScale(1.18, { w: 100, h: 80, cx: 600, cy: 400 }, view, 20)).toBeCloseTo(1.18, 3);
  });
  it('never reaches past the window edge, and never shrinks', () => {
    const atEdge = limitScale(1.18, { w: 200, h: 100, cx: 100, cy: 400 }, view, 400);
    expect((atEdge * 200) / 2).toBeLessThanOrEqual(100 + 1e-6);
    expect(
      limitScale(1.18, { w: 200, h: 100, cx: 100, cy: 400 }, view, 400),
    ).toBeGreaterThanOrEqual(1);
    expect(limitScale(1.06, { w: 200, h: 100, cx: 0, cy: 0 }, view, 20)).toBe(1);
  });
});

describe('limitByNeighbours (a grown button never sticks to the next one)', () => {
  const me = { l: 100, t: 100, r: 300, b: 180 }; // 200 x 80
  it('keeps at least minGap free: only half of the free gap is used, so two growing neighbours never meet', () => {
    // neighbour 40 px to the right -> free after the gap 26 px -> the button may add 26/200 = 13 %
    const s = limitByNeighbours(1.18, me, [{ l: 340, t: 100, r: 500, b: 180 }], 14);
    expect(s).toBeCloseTo(1.13, 3);
    // the grown box (scale about its centre) stays 14 px away from the neighbour even when that one grows by the same rule
    const edge = 300 + ((s - 1) * 200) / 2;
    expect(340 - edge).toBeGreaterThanOrEqual(14 + 13 - 1e-6);
  });
  it('does not grow at all when the gap is already smaller than minGap, and looks above/below too', () => {
    expect(limitByNeighbours(1.18, me, [{ l: 308, t: 100, r: 500, b: 180 }], 14)).toBe(1);
    expect(limitByNeighbours(1.18, me, [{ l: 100, t: 190, r: 300, b: 250 }], 14)).toBe(1);
    expect(limitByNeighbours(1.18, me, [{ l: 100, t: 200, r: 300, b: 250 }], 14)).toBeCloseTo(
      1 + 6 / 80,
      3,
    );
  });
  it('ignores far or diagonal buttons', () => {
    expect(
      limitByNeighbours(
        1.18,
        me,
        [
          { l: 340, t: 400, r: 500, b: 480 },
          { l: 320, t: 200, r: 420, b: 260 },
        ],
        14,
      ),
    ).toBe(1.18);
  });
});

describe('a neighbour that does not grow gives its whole gap', () => {
  const me = { l: 100, t: 100, r: 300, b: 180 };
  it('uses twice as much room as when the neighbour grows too, and still keeps minGap free', () => {
    const shared = limitByNeighbours(1.5, me, [{ l: 340, t: 100, r: 500, b: 180, grows: true }], 8);
    const whole = limitByNeighbours(1.5, me, [{ l: 340, t: 100, r: 500, b: 180, grows: false }], 8);
    expect(shared).toBeCloseTo(1 + 32 / 200, 3);
    expect(whole).toBeCloseTo(1 + 64 / 200, 3);
    expect(340 - (300 + ((whole - 1) * 200) / 2)).toBeGreaterThanOrEqual(8 - 1e-6);
  });
});

describe('heavyButton (one card gets most of the looking)', () => {
  it('names the clear favourite, and nothing when the looking is spread or short', () => {
    const p = emptyProfile();
    addDwell(p, 4, A, 6000);
    addDwell(p, 4, B, 2000);
    expect(heavyButton(p, 4)).toBe(A);
    const spread = emptyProfile();
    addDwell(spread, 4, A, 5000);
    addDwell(spread, 4, B, 5000);
    addDwell(spread, 4, 'c', 5000);
    expect(heavyButton(spread, 4)).toBeNull();
    const short = emptyProfile();
    addDwell(short, 4, A, 3000);
    expect(heavyButton(short, 4)).toBeNull();
    expect(heavyButton(emptyProfile(), 4)).toBeNull();
  });
});

describe('placeChip', () => {
  const view = { w: 1366, h: 768 };
  const size = { w: 280, h: 104 };
  it('puts the chip centred on a free place', () => {
    const at = placeChip({ x: 1000, y: 400 }, size, view, [])!;
    expect(at.x + size.w / 2).toBeCloseTo(1000, 0);
    expect(at.y + size.h / 2).toBeCloseTo(400, 0);
  });
  it('stays inside the window even when the place is at the edge', () => {
    const at = placeChip({ x: 1360, y: 760 }, size, view, [])!;
    expect(at.x + size.w).toBeLessThanOrEqual(view.w);
    expect(at.y + size.h).toBeLessThanOrEqual(view.h);
    expect(at.x).toBeGreaterThanOrEqual(0);
  });
  it('never covers a button: it moves to the nearest free place', () => {
    const button = { x: 880, y: 340, w: 240, h: 120 };
    const at = placeChip({ x: 1000, y: 400 }, size, view, [button])!;
    const overlap = !(
      at.x + size.w <= button.x ||
      button.x + button.w <= at.x ||
      at.y + size.h <= button.y ||
      button.y + button.h <= at.y
    );
    expect(overlap).toBe(false);
    expect(Math.hypot(at.x + size.w / 2 - 1000, at.y + size.h / 2 - 400)).toBeLessThan(700);
  });
  it('returns null when the window is full of buttons', () => {
    expect(
      placeChip({ x: 600, y: 300 }, size, view, [{ x: 0, y: 0, w: view.w, h: view.h }]),
    ).toBeNull();
  });
});
