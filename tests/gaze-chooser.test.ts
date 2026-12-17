import { describe, expect, it } from 'vitest';
import { CHOOSER, DriftLearner, EyeDwell, TileChooser, type HintTarget } from '../src/gaze/rules';

// four tiles like screen 04 (2 x 2, a gap between them)
const tile = (id: string, x: number, y: number): HintTarget => ({
  id,
  rect: { x, y, w: 300, h: 180 },
});
const TILES = [tile('a', 100, 100), tile('b', 440, 100), tile('c', 100, 320), tile('d', 440, 320)];
const centre = (g: HintTarget) => ({ x: g.rect.x + g.rect.w / 2, y: g.rect.y + g.rect.h / 2 });

/** small seeded random numbers, so the made-up tracks are the same every run */
function rng(seed: number) {
  let s = seed >>> 0;
  const u = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
  const n = () => Math.sqrt(-2 * Math.log(u() + 1e-12)) * Math.cos(2 * Math.PI * u());
  return { u, n };
}

/** a guess like the real one (docs/GAZE.md: off by 150-350 px): the right tile's centre + a fixed offset + noise, and now and then it jumps to another tile */
function track(
  target: HintTarget,
  seed: number,
  noise: number,
  jumpRate: number,
  bias = { x: 0, y: 0 },
) {
  const r = rng(seed);
  return () => {
    const c = r.u() < jumpRate ? centre(TILES[Math.floor(r.u() * TILES.length)]) : centre(target);
    return { x: c.x + bias.x + r.n() * noise, y: c.y + bias.y + r.n() * noise };
  };
}

/** run a chooser for `seconds` at 15 estimates a second; the id it chose first, or null, and when */
function runChooser(next: () => { x: number; y: number }, seconds: number, sigma = 150) {
  const ch = new TileChooser();
  for (let t = 0; t <= seconds * 1000; t += 66) {
    const r = ch.step(t, next(), TILES, sigma);
    if (r.fire) return { id: r.fire, at: t };
  }
  return { id: null, at: null };
}

function runDwell(next: () => { x: number; y: number }, seconds: number) {
  const d = new EyeDwell();
  for (let t = 0; t <= seconds * 1000; t += 66) {
    const r = d.step(t, next(), TILES);
    if (r.fire) return { id: r.fire, at: t };
  }
  return { id: null, at: null };
}

describe('TileChooser (a steady guess that is off by about the reach)', () => {
  const alone = [tile('a', 300, 200), tile('z', 1000, 600)];
  const run = (dx: number, sigma: number) => {
    const ch = new TileChooser();
    for (let t = 0; t <= 6000; t += 66) {
      const r = ch.step(t, { x: 300 - dx, y: 290 }, alone, sigma);
      if (r.fire) return { id: r.fire, at: t };
    }
    return { id: null, at: null };
  };
  it('chooses the nearest button although the guess is 100-150 px away from it (it used to only grow)', () => {
    for (const dx of [60, 100, 150]) {
      const r = run(dx, 150);
      expect(r.id, `dx ${dx}`).toBe('a');
      expect(r.at ?? 99999, `dx ${dx}`).toBeLessThan(5000);
    }
  });
  it('still does nothing when the guess is far from every button', () => {
    expect(run(560, 150).id).toBeNull();
  });
});

describe('TileChooser', () => {
  it('chooses the tile the eyes are on although the estimate is noisy and sometimes jumps away', () => {
    let right = 0;
    let wrong = 0;
    for (let seed = 1; seed <= 20; seed++) {
      for (const g of TILES) {
        const r = runChooser(track(g, seed * 7, 110, 0.08, { x: 30, y: 20 }), 5);
        if (r.id === g.id) right++;
        else if (r.id) wrong++;
      }
    }
    expect(right).toBeGreaterThanOrEqual(70); // of 80 tries
    expect(wrong).toBeLessThanOrEqual(5);
  });

  it('the first version (the point must rest on one button) fails on the same tracks', () => {
    let right = 0;
    for (let seed = 1; seed <= 20; seed++)
      for (const g of TILES)
        if (runDwell(track(g, seed * 7, 110, 0.08, { x: 30, y: 20 }), 5).id === g.id) right++;
    const smart = (() => {
      let n = 0;
      for (let seed = 1; seed <= 20; seed++)
        for (const g of TILES)
          if (runChooser(track(g, seed * 7, 110, 0.08, { x: 30, y: 20 }), 5).id === g.id) n++;
      return n;
    })();
    expect(smart).toBeGreaterThan(right);
  });

  it('a single jump to a neighbour does not choose it and does not lose the real one', () => {
    const ch = new TileChooser();
    let fired: string | null = null;
    for (let t = 0; t <= 600; t += 66) ch.step(t, centre(TILES[0]), TILES, 120);
    ch.step(700, centre(TILES[1]), TILES, 120); // one wild guess
    for (let t = 766; t <= 3000 && !fired; t += 66)
      fired = ch.step(t, centre(TILES[0]), TILES, 120).fire;
    expect(fired).toBe('a');
  });

  it('looking between two tiles chooses neither (no clear lead)', () => {
    const ch = new TileChooser();
    let fired: string | null = null;
    for (let t = 0; t <= 6000; t += 66) {
      // exactly in the middle of a and b
      fired = ch.step(t, { x: 390, y: 190 }, TILES, 150).fire ?? fired;
    }
    expect(fired).toBeNull();
  });

  it('looking at empty space far from every tile chooses nothing', () => {
    const ch = new TileChooser();
    let fired: string | null = null;
    for (let t = 0; t <= 8000; t += 66)
      fired = ch.step(t, { x: 1500, y: 900 }, TILES, 100).fire ?? fired;
    expect(fired).toBeNull();
  });

  it('a blink (no estimate) only lets the evidence fade, a long gap forgets it', () => {
    const ch = new TileChooser();
    for (let t = 0; t <= 500; t += 66) ch.step(t, centre(TILES[0]), TILES, 100);
    const before = ch.step(566, centre(TILES[0]), TILES, 100).heat['a'];
    const after = ch.step(716, null, TILES, 100).heat['a'];
    expect(after).toBeGreaterThan(0.6 * before);
    let h = after;
    for (let t = 782; t <= 12000; t += 66) h = ch.step(t, null, TILES, 100).heat['a'];
    expect(h).toBe(0);
  });

  it('after a choice the same tile is not chosen again while the eyes stay on it, only after they left', () => {
    const ch = new TileChooser();
    let fires = 0;
    for (let t = 0; t <= 8000; t += 66) if (ch.step(t, centre(TILES[0]), TILES, 100).fire) fires++;
    expect(fires).toBe(1);
    for (let t = 8066; t <= 9500; t += 66) ch.step(t, centre(TILES[3]), TILES, 100); // eyes leave (and start on d)
    let again = false;
    for (let t = 9566; t <= 13000; t += 66)
      if (ch.step(t, centre(TILES[0]), TILES, 100).fire === 'a') again = true;
    expect(again).toBe(true);
  });

  it('allowFire=false never chooses but shows full evidence (outline only)', () => {
    const ch = new TileChooser();
    let last = null;
    for (let t = 0; t <= 4000; t += 66) {
      last = ch.step(t, centre(TILES[2]), TILES, 100, false);
      expect(last.fire).toBeNull();
    }
    expect(last?.id).toBe('c');
    expect(last?.progress).toBe(1);
  });

  it('takes about a second of steady looking, not an instant', () => {
    const r = runChooser(() => centre(TILES[1]), 5, 100);
    expect(r.id).toBe('b');
    expect(r.at).toBeGreaterThan(700);
    expect(r.at).toBeLessThan(1600);
  });

  it('heat is 0..1 for every tile and never above what choosing needs', () => {
    const ch = new TileChooser();
    for (let t = 0; t <= 600; t += 66) {
      const r = ch.step(t, centre(TILES[0]), TILES, 150);
      for (const v of Object.values(r.heat)) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      }
    }
    expect(CHOOSER.fireScore).toBeGreaterThan(0);
  });
});

describe('DriftLearner', () => {
  const rect = { x: 100, y: 100, w: 300, h: 180 };
  it('moves the offset toward the button when the estimate falls outside it', () => {
    const d = new DriftLearner();
    // the estimate is 120 px too far left and 90 px too high
    for (let i = 0; i < 200; i++) {
      const q = d.apply({ x: 60, y: 40 });
      d.learn(q, rect);
    }
    const q = d.apply({ x: 60, y: 40 });
    expect(q.x).toBeGreaterThanOrEqual(rect.x - 3);
    expect(q.y).toBeGreaterThanOrEqual(rect.y - 3);
    expect(d.dx).toBeGreaterThan(0);
    expect(d.dy).toBeGreaterThan(0);
  });
  it('an estimate already inside changes nothing', () => {
    const d = new DriftLearner();
    for (let i = 0; i < 50; i++) d.learn(d.apply({ x: 200, y: 150 }), rect);
    expect(d.dx).toBe(0);
    expect(d.dy).toBe(0);
    expect(d.samples).toBe(50);
  });
  it('the offset is limited, so looking away while pointing cannot pull it far', () => {
    const d = new DriftLearner(150);
    for (let i = 0; i < 2000; i++) d.learn(d.apply({ x: -3000, y: 5000 }), rect);
    expect(Math.abs(d.dx)).toBeLessThanOrEqual(150);
    expect(Math.abs(d.dy)).toBeLessThanOrEqual(150);
  });
  it('reset forgets it', () => {
    const d = new DriftLearner();
    d.learn(d.apply({ x: 0, y: 0 }), rect);
    d.reset();
    expect([d.dx, d.dy, d.samples]).toEqual([0, 0, 0]);
  });
  it('with a learned offset the chooser picks the right tile on a biased estimate', () => {
    const d = new DriftLearner();
    const bias = { x: -120, y: -90 }; // the estimate sits up and left of where the eyes are
    const target = TILES[3];
    // the hand rests on d for a while, learning the offset
    const r = rng(5);
    for (let i = 0; i < 120; i++) {
      const c = centre(target);
      d.learn(d.apply({ x: c.x + bias.x + r.n() * 40, y: c.y + bias.y + r.n() * 40 }), target.rect);
    }
    let right = 0;
    for (const g of TILES) {
      const c = centre(g);
      const rr = rng(11);
      const ch = new TileChooser();
      let fired: string | null = null;
      for (let t = 0; t <= 4000 && !fired; t += 66) {
        const q = d.apply({ x: c.x + bias.x + rr.n() * 40, y: c.y + bias.y + rr.n() * 40 });
        fired = ch.step(t, q, TILES, 100).fire;
      }
      if (fired === g.id) right++;
    }
    expect(right).toBe(4);
  });
});
