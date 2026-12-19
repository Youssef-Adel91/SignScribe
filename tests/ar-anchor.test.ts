import { describe, expect, it } from 'vitest';
import {
  AR_SCREENS,
  PoseSmoother,
  REF_PALM_FRACTION,
  SCALE_MAX,
  SCALE_MIN,
  SMOOTHING,
  TAG_CARD,
  TAG_SIGN,
  keepInside,
  palmPx,
  pickHand,
  poseAboveBox,
  poseOf,
  tagText,
  toPanel,
} from '../src/ar/anchor';
import { makeHand } from '../src/vision/testing/fixtures';

// SYNTHETIC hands: these tests prove the maths only, not how the tag looks on a real camera (docs/AR.md).
const video = { w: 1280, h: 720 };
const panel = { w: 1280, h: 720 };

describe('AR anchor: mapping to the panel', () => {
  it('mirrors x like the camera picture and keeps y', () => {
    expect(toPanel(0.25, 0.5, video, panel)).toEqual({ x: 960, y: 360 });
  });
  it('crops like object-fit: cover (a 4:3 panel cuts the sides of a 16:9 picture)', () => {
    const p43 = { w: 960, h: 720 };
    // the centre stays the centre, the visible edge is 160 px into the picture
    expect(toPanel(0.5, 0.5, video, p43)).toEqual({ x: 480, y: 360 });
    expect(toPanel(1 - 160 / 1280, 0, video, p43).x).toBeCloseTo(0, 6);
  });
});

describe('AR anchor: the tag follows the hand', () => {
  it('moves with the hand left / right (mirrored) and up / down', () => {
    const left = poseOf(makeHand('open', { cx: 0.3, cy: 0.6 }), video, panel);
    const right = poseOf(makeHand('open', { cx: 0.7, cy: 0.6 }), video, panel);
    // a hand at x = 0.3 of the un-mirrored frame is on the RIGHT of the mirrored panel
    expect(left.x - right.x).toBeCloseTo(0.4 * 1280, 0);
    const high = poseOf(makeHand('open', { cx: 0.5, cy: 0.4 }), video, panel);
    const low = poseOf(makeHand('open', { cx: 0.5, cy: 0.7 }), video, panel);
    expect(low.y - high.y).toBeCloseTo(0.3 * 720, 0);
  });

  it('floats above the fingers of an upright hand, not on the palm', () => {
    const hand = makeHand('open', { cx: 0.5, cy: 0.7, size: 0.15 });
    const p = poseOf(hand, video, panel);
    const tipY = toPanel(hand.landmarks[12].x, hand.landmarks[12].y, video, panel).y;
    expect(p.y).toBeLessThan(tipY);
    expect(Math.abs(p.roll)).toBeLessThan(0.05);
  });

  it('the tip anchor sits just above the index fingertip', () => {
    const hand = makeHand('point', { cx: 0.5, cy: 0.7, size: 0.15 });
    const p = poseOf(hand, video, panel, 'tip');
    const tip = toPanel(hand.landmarks[8].x, hand.landmarks[8].y, video, panel);
    expect(Math.abs(p.x - tip.x)).toBeLessThan(5);
    expect(p.y).toBeLessThan(tip.y);
    expect(tip.y - p.y).toBeLessThan(palmPx(hand, video, panel));
  });

  it('tilts with the hand and stays above the fingers when the hand is rolled', () => {
    const tilted = makeHand('open', { cx: 0.5, cy: 0.6, rot: 30, size: 0.15 });
    const p = poseOf(tilted, video, panel);
    expect(Math.abs(p.roll)).toBeGreaterThan(0.4);
    expect(Math.abs(p.roll)).toBeLessThan(0.65);
    // lifted along the hand's own up, so it moved sideways too
    const centre = toPanel(0.5, 0.6, video, panel);
    expect(Math.abs(p.x - centre.x)).toBeGreaterThan(20);
  });
});

describe('AR anchor: scale follows hand size (near / far)', () => {
  it('a hand of the reference size gives scale 1', () => {
    const p = poseOf(makeHand('open', { size: REF_PALM_FRACTION }), video, panel);
    expect(p.scale).toBeCloseTo(1, 2);
  });
  it('a hand 1.5 times as big (nearer) gives a tag 1.5 times as big', () => {
    const near = poseOf(makeHand('open', { size: REF_PALM_FRACTION * 1.5 }), video, panel);
    expect(near.scale).toBeCloseTo(1.5, 2);
  });
  it('is clamped, so a tiny or huge hand does not make a dot or a wall', () => {
    expect(poseOf(makeHand('open', { size: 0.01 }), video, panel).scale).toBe(SCALE_MIN);
    expect(poseOf(makeHand('open', { size: 0.9 }), video, panel).scale).toBe(SCALE_MAX);
  });
});

describe('AR anchor: which hand carries the tag', () => {
  it('the nearest (biggest) hand', () => {
    const small = makeHand('open', { cx: 0.3, size: 0.1 });
    const big = makeHand('open', { cx: 0.7, size: 0.2 });
    expect(pickHand([small, big], video, null)).toBe(1);
    expect(pickHand([], video, null)).toBeNull();
  });
  it('does not flip between two hands of almost the same size', () => {
    const a = makeHand('open', { cx: 0.3, size: 0.15 });
    const b = makeHand('open', { cx: 0.7, size: 0.16 });
    expect(pickHand([a, b], video, 0)).toBe(0);
    const c = makeHand('open', { cx: 0.7, size: 0.25 });
    expect(pickHand([a, c], video, 0)).toBe(1);
  });
  it('never the hand in the command zone, even when it is the bigger one', () => {
    const signing = makeHand('open', { cx: 0.3, size: 0.1 });
    const zone = makeHand('fist', { cx: 0.8, size: 0.2 });
    const zoneWrist = { x: zone.landmarks[0].x, y: zone.landmarks[0].y };
    expect(pickHand([signing, zone], video, null, [zoneWrist])).toBe(0);
    // only the zone hand on screen: no tag
    expect(pickHand([zone], video, null, [zoneWrist])).toBeNull();
  });
});

describe('AR anchor: smoothing (lag and jitter)', () => {
  const pose = (x: number) => ({ x, y: 100, scale: 1, roll: 0 });
  const frameMs = 1000 / 30;

  it('the first frame is used as it is', () => {
    const s = new PoseSmoother();
    expect(s.step(pose(50), 0)).toEqual(pose(50));
  });

  it('after a jump it is 95 % of the way there within 3 time constants (no more lag than that)', () => {
    const s = new PoseSmoother();
    s.step(pose(0), 0);
    let t = 0;
    let out = pose(0);
    while (t < 3 * SMOOTHING.tauMs) {
      t += frameMs;
      out = s.step(pose(100), t);
    }
    expect(out.x).toBeGreaterThanOrEqual(95);
    // and the whole lag is short: 3 tau must stay under 200 ms
    expect(3 * SMOOTHING.tauMs).toBeLessThanOrEqual(200);
  });

  it('does not depend on the frame rate', () => {
    const run = (fps: number) => {
      const s = new PoseSmoother();
      s.step(pose(0), 0);
      let out = pose(0);
      // the same 100 ms of movement, cut into 3 or 6 frames
      const n = Math.round((100 * fps) / 1000);
      for (let i = 1; i <= n; i++) out = s.step(pose(100), (i * 1000) / fps);
      return out.x;
    };
    expect(run(30)).toBeCloseTo(run(60), 0);
  });

  it('cuts frame-to-frame jitter', () => {
    const s = new PoseSmoother();
    let out = s.step(pose(100), 0);
    let maxStep = 0;
    for (let i = 1; i < 60; i++) {
      const prev = out.x;
      out = s.step(pose(100 + (i % 2 ? 6 : -6)), i * frameMs);
      maxStep = Math.max(maxStep, Math.abs(out.x - prev));
    }
    // the input jumps 12 px every frame; the tag moves clearly less
    expect(maxStep).toBeLessThan(10);
  });

  it('snaps after the hand was lost instead of sliding across the screen', () => {
    const s = new PoseSmoother();
    s.step(pose(0), 0);
    expect(s.step(pose(500), SMOOTHING.resetMs + 50).x).toBe(500);
  });

  it('turns the short way round between -179 and 179 degrees', () => {
    const s = new PoseSmoother();
    s.step({ ...pose(0), roll: Math.PI - 0.01 }, 0);
    const out = s.step({ ...pose(0), roll: -Math.PI + 0.01 }, frameMs);
    expect(Math.abs(out.roll)).toBeGreaterThan(Math.PI - 0.02);
  });
});

describe('AR anchor: stays on the panel', () => {
  it('a hand at the top edge keeps its whole tag visible', () => {
    const p = keepInside({ x: 640, y: -40, scale: 1, roll: 0 }, panel, { w: 100, h: 30 });
    expect(p.y).toBe(30);
    const q = keepInside({ x: 1275, y: 300, scale: 1, roll: 0 }, panel, { w: 100, h: 30 });
    expect(q.x).toBe(1180);
  });
});

describe('AR tag: what it says and where it shows', () => {
  const base = { word: '', candidate: null, suggestion: null, card: null };
  it('while spelling: the letters so far and the letter being held', () => {
    expect(tagText({ ...base, screen: 7, word: 'HEL', candidate: 'O' })).toBe('HELO');
    // nothing recognised yet: the tag says what to do, so it is there from the first frame
    expect(tagText({ ...base, screen: 6 })).toBe(TAG_SIGN);
  });
  it('on the word suggestion: the suggested word; on the picture card: the card', () => {
    expect(tagText({ ...base, screen: 9, suggestion: 'hello' })).toBe('hello');
    expect(tagText({ ...base, screen: 10, card: 'doctor' })).toBe('doctor');
    expect(tagText({ ...base, screen: 10 })).toBe(TAG_CARD);
  });
  it('never on the setup, review or share screens', () => {
    for (const s of [1, 2, 3, 4, 5, 8, 11, 12, 13, 14]) {
      expect(AR_SCREENS.has(s)).toBe(false);
      expect(tagText({ ...base, screen: s, word: 'X' })).toBeNull();
    }
  });
  it('a card tag sits centred above the card box', () => {
    const p = poseAboveBox({ x: 0.4, y: 0.4, w: 0.2, h: 0.2 }, video, panel);
    expect(p.x).toBeCloseTo(640, 0);
    expect(p.y).toBeLessThan(0.4 * 720);
  });
});
