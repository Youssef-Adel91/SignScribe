import type { HandObs } from '../vision/types';

/**
 * Pure maths for the AR word tag: where on the camera panel it sits, how big it is, how it tilts, and how it is
 * smoothed. No DOM, no three.js, so every rule here is tested in `tests/ar-anchor.test.ts`.
 *
 * Coordinates: landmarks are MediaPipe's (0..1 of the UN-mirrored frame). The panel shows the picture mirrored and
 * cropped like `object-fit: cover`, so the same mapping as the skeleton canvas (`SkeletonCanvas` in vision/bits.tsx)
 * is used: the tag lands exactly where the person sees their hand.
 */

export interface Size {
  w: number;
  h: number;
}

/** What the tag is attached to. */
export type AnchorPoint = 'palm' | 'tip';

export interface Pose {
  /** panel pixels, from the top-left corner */
  x: number;
  y: number;
  /** 1 = a hand whose palm is REF_PALM_FRACTION of the panel height */
  scale: number;
  /** radians, roll of the hand in the picture (0 = fingers straight up); clockwise on screen is positive */
  roll: number;
}

/** palm size (wrist to middle knuckle) as a fraction of the panel height that gives scale 1 (a hand at about one metre) */
export const REF_PALM_FRACTION = 0.12;
/** the tag never shrinks or grows past these, so a hand at the edge of tracking does not give a dot or a wall */
export const SCALE_MIN = 0.5;
export const SCALE_MAX = 2.5;
/** how far above the anchor the tag floats, in palm sizes (above the fingertips for the palm anchor) */
export const LIFT_PALM = 2.3;
export const LIFT_TIP = 0.7;

const PALM_POINTS = [0, 5, 9, 13, 17] as const;

/** Map one normalised landmark to panel pixels: mirrored, cropped as object-fit: cover. */
export function toPanel(
  x: number,
  y: number,
  video: Size,
  panel: Size,
): { x: number; y: number } {
  const s = Math.max(panel.w / video.w, panel.h / video.h);
  const ox = (video.w * s - panel.w) / 2;
  const oy = (video.h * s - panel.h) / 2;
  return { x: (1 - x) * video.w * s - ox, y: y * video.h * s - oy };
}

/** Wrist to middle-finger knuckle, in panel pixels (the same palm size the gestures are measured in). */
export function palmPx(hand: HandObs, video: Size, panel: Size): number {
  const a = toPanel(hand.landmarks[0].x, hand.landmarks[0].y, video, panel);
  const b = toPanel(hand.landmarks[9].x, hand.landmarks[9].y, video, panel);
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/**
 * The pose of the tag for one hand on one frame, before smoothing. The tag sits above the palm centre (or the index
 * fingertip), lifted along the hand's own "up" so it stays above the fingers when the hand tilts.
 */
export function poseOf(hand: HandObs, video: Size, panel: Size, at: AnchorPoint = 'palm'): Pose {
  const palm = palmPx(hand, video, panel);
  const scale = clamp(palm / (REF_PALM_FRACTION * panel.h), SCALE_MIN, SCALE_MAX);
  const wrist = toPanel(hand.landmarks[0].x, hand.landmarks[0].y, video, panel);
  const knuckle = toPanel(hand.landmarks[9].x, hand.landmarks[9].y, video, panel);
  // the hand's "up" on screen: wrist -> middle knuckle
  const ux = palm > 0 ? (knuckle.x - wrist.x) / palm : 0;
  const uy = palm > 0 ? (knuckle.y - wrist.y) / palm : -1;
  const roll = Math.atan2(ux, -uy);
  let base: { x: number; y: number };
  if (at === 'tip') {
    base = toPanel(hand.landmarks[8].x, hand.landmarks[8].y, video, panel);
  } else {
    let sx = 0;
    let sy = 0;
    for (const i of PALM_POINTS) {
      const p = toPanel(hand.landmarks[i].x, hand.landmarks[i].y, video, panel);
      sx += p.x;
      sy += p.y;
    }
    base = { x: sx / PALM_POINTS.length, y: sy / PALM_POINTS.length };
  }
  const lift = (at === 'tip' ? LIFT_TIP : LIFT_PALM) * palm;
  return { x: base.x + ux * lift, y: base.y + uy * lift, scale, roll };
}

/**
 * Which hand carries the tag: the biggest one on screen (nearest the camera). With two hands this is the signing hand
 * far more often than the command-zone hand, and it never flips on a one-frame size tie (`HAND_SWITCH_RATIO`).
 */
export const HAND_SWITCH_RATIO = 1.25;
export function pickHand(
  hands: readonly HandObs[],
  video: Size,
  previous: number | null,
): number | null {
  if (hands.length === 0) return null;
  let best = 0;
  let bestSize = -1;
  hands.forEach((h, i) => {
    const s = palmPx(h, video, { w: video.w, h: video.h });
    if (s > bestSize) {
      bestSize = s;
      best = i;
    }
  });
  if (previous !== null && previous < hands.length && previous !== best) {
    const prevSize = palmPx(hands[previous], video, { w: video.w, h: video.h });
    if (bestSize < prevSize * HAND_SWITCH_RATIO) return previous;
  }
  return best;
}

/**
 * Keeps the whole tag on the panel (a hand near the top edge would otherwise lift its tag out of sight).
 * `half` is half the tag's size in panel pixels; a tag wider than the panel is centred.
 */
export function keepInside(p: Pose, panel: Size, half: Size): Pose {
  const inside = (v: number, h: number, size: number) =>
    2 * h >= size ? size / 2 : clamp(v, h, size - h);
  return { ...p, x: inside(p.x, half.w, panel.w), y: inside(p.y, half.h, panel.h) };
}

/**
 * Exponential smoothing with a time constant, so the result does not depend on the frame rate. A short time constant
 * keeps lag small (the tag must stay on the hand); the jitter of the landmarks is cut by the same filter.
 *
 * - `tauMs`: after `tauMs` the tag has moved 63 % of a jump, after 3 x `tauMs` 95 %.
 * - A gap longer than `resetMs` (the hand was lost) snaps to the new place instead of sliding across the screen.
 */
export interface SmootherOptions {
  tauMs: number;
  resetMs: number;
}
export const SMOOTHING: SmootherOptions = { tauMs: 60, resetMs: 300 };

export class PoseSmoother {
  private last: Pose | null = null;
  private lastT = 0;
  constructor(private readonly opt: SmootherOptions = SMOOTHING) {}

  reset(): void {
    this.last = null;
  }

  step(p: Pose, tMs: number): Pose {
    const prev = this.last;
    const dt = tMs - this.lastT;
    this.lastT = tMs;
    if (!prev || dt > this.opt.resetMs || dt < 0) {
      this.last = { ...p };
      return this.last;
    }
    const a = 1 - Math.exp(-dt / this.opt.tauMs);
    // roll is an angle: blend along the shorter way round
    let dr = p.roll - prev.roll;
    if (dr > Math.PI) dr -= 2 * Math.PI;
    if (dr < -Math.PI) dr += 2 * Math.PI;
    this.last = {
      x: prev.x + (p.x - prev.x) * a,
      y: prev.y + (p.y - prev.y) * a,
      scale: prev.scale + (p.scale - prev.scale) * a,
      roll: prev.roll + dr * a,
    };
    return this.last;
  }
}

/** The tag text for the screen the person is on. Null = nothing worth showing, so no tag is drawn. */
export function tagText(input: {
  screen: number;
  word: string;
  candidate: string | null;
  suggestion: string | null;
  card: string | null;
}): string | null {
  const { screen, word, candidate, suggestion, card } = input;
  if (screen === 10) return card;
  if (screen === 9) return suggestion;
  if (screen === 6 || screen === 7) {
    const t = `${word}${candidate ?? ''}`;
    return t.length > 0 ? t : null;
  }
  return null;
}

/** Screens on which the tag can show (the ones where the person signs or holds up a card). */
export const AR_SCREENS: ReadonlySet<number> = new Set([6, 7, 9, 10]);

/**
 * Where a card's tag goes: centred above the card box (box is 0..1 of the un-mirrored picture). Scale follows the card
 * width the same way a palm does, so a card held near the camera gets a bigger tag.
 */
export function poseAboveBox(
  box: { x: number; y: number; w: number; h: number },
  video: Size,
  panel: Size,
): Pose {
  const a = toPanel(box.x, box.y, video, panel);
  const b = toPanel(box.x + box.w, box.y + box.h, video, panel);
  const left = Math.min(a.x, b.x);
  const right = Math.max(a.x, b.x);
  const width = right - left;
  return {
    x: (left + right) / 2,
    y: Math.min(a.y, b.y) - 0.35 * width,
    scale: clamp(width / (2 * REF_PALM_FRACTION * panel.h), SCALE_MIN, SCALE_MAX),
    roll: 0,
  };
}
