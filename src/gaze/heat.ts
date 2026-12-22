/** Heatmap maths and the in-memory gaze log (Phase IV). Same idea as tools/gaze/heatmap.py, on a smaller grid so it can run live. */

export interface P {
  x: number;
  y: number;
}

/** points as parts of the screen -> blurred density 0..1 on a gw x gh grid; points off the screen are dropped, not clipped */
export function density(
  points: ReadonlyArray<P>,
  gw: number,
  gh: number,
  sigmaCells: number,
): Float32Array {
  const g = new Float32Array(gw * gh);
  for (const p of points) {
    const cx = Math.floor(p.x * gw);
    const cy = Math.floor(p.y * gh);
    if (p.x < 0 || p.y < 0 || cx >= gw || cy >= gh) continue;
    g[cy * gw + cx]! += 1;
  }
  const r = Math.max(1, Math.ceil(sigmaCells * 3));
  const k = new Float32Array(2 * r + 1);
  let ks = 0;
  for (let i = -r; i <= r; i++) {
    k[i + r] = Math.exp(-(i * i) / (2 * sigmaCells * sigmaCells));
    ks += k[i + r]!;
  }
  for (let i = 0; i < k.length; i++) k[i]! /= ks;
  const tmp = new Float32Array(gw * gh);
  for (let y = 0; y < gh; y++)
    for (let x = 0; x < gw; x++) {
      let s = 0;
      for (let i = -r; i <= r; i++) {
        const xx = x + i;
        if (xx >= 0 && xx < gw) s += g[y * gw + xx]! * k[i + r]!;
      }
      tmp[y * gw + x] = s;
    }
  for (let y = 0; y < gh; y++)
    for (let x = 0; x < gw; x++) {
      let s = 0;
      for (let i = -r; i <= r; i++) {
        const yy = y + i;
        if (yy >= 0 && yy < gh) s += tmp[yy * gw + x]! * k[i + r]!;
      }
      g[y * gw + x] = s;
    }
  let peak = 0;
  for (const v of g) if (v > peak) peak = v;
  if (peak > 0) for (let i = 0; i < g.length; i++) g[i]! /= peak;
  return g;
}

const STOPS = [0, 0.33, 0.66, 1];
const RGB = [
  [0, 0, 255],
  [0, 255, 0],
  [255, 255, 0],
  [255, 0, 0],
] as const;

/** density 0..1 -> [r, g, b, a] (blue, green, yellow, red; empty stays transparent) */
export function colour(d: number): [number, number, number, number] {
  const v = Math.min(1, Math.max(0, d));
  let i = 0;
  while (i < 2 && v > STOPS[i + 1]!) i++;
  const t = (v - STOPS[i]!) / (STOPS[i + 1]! - STOPS[i]!);
  const a = RGB[i]!;
  const b = RGB[i + 1]!;
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
    Math.round(Math.min(1, v * 1.6) * 170),
  ];
}

export function toImageData(d: Float32Array, gw: number, gh: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(gw * gh * 4);
  for (let i = 0; i < d.length; i++) out.set(colour(d[i]!), i * 4);
  return out;
}

export interface Logged extends P {
  screen: number;
  t: number;
}

/** what the eyes looked at, kept in memory only; the facilitator exports it on purpose */
export class GazeLog {
  private rows: Logged[] = [];
  constructor(private readonly cap = 50000) {}

  record(screen: number, x: number, y: number, t: number): void {
    if (this.rows.length >= this.cap) this.rows.splice(0, Math.floor(this.cap / 10));
    this.rows.push({ screen, x, y, t });
  }
  /** points of one screen (1..14), or of every screen */
  points(screen: number | null): Logged[] {
    return screen === null ? this.rows : this.rows.filter((r) => r.screen === screen);
  }
  screens(): number[] {
    return [...new Set(this.rows.map((r) => r.screen))].sort((a, b) => a - b);
  }
  clear(): void {
    this.rows = [];
  }
  get size(): number {
    return this.rows.length;
  }
  /** x,y in pixels of a w x h viewport: the first two columns are what tools/gaze/heatmap.py reads */
  toCsv(screen: number | null, w: number, h: number): string {
    const lines = ['x,y,screen,t_ms'];
    for (const r of this.points(screen))
      lines.push(`${Math.round(r.x * w)},${Math.round(r.y * h)},${r.screen},${Math.round(r.t)}`);
    return lines.join('\n') + '\n';
  }
}

/**
 * Where the eyes rested most: the peak of the blurred density, as parts of the screen, and how much of all the points lie
 * near it (within `nearCells` of the peak). Null without points on the screen.
 */
export function hottest(
  points: ReadonlyArray<P>,
  gw = 48,
  gh = 27,
  sigmaCells = 2,
  nearCells = 4,
): { x: number; y: number; share: number } | null {
  const inside = points.filter((p) => p.x >= 0 && p.y >= 0 && p.x < 1 && p.y < 1);
  if (!inside.length) return null;
  const d = density(inside, gw, gh, sigmaCells);
  let best = 0;
  for (let i = 1; i < d.length; i++) if (d[i]! > d[best]!) best = i;
  const bx = best % gw;
  const by = Math.floor(best / gw);
  let near = 0;
  for (const p of inside) {
    const cx = Math.floor(p.x * gw);
    const cy = Math.floor(p.y * gh);
    if (Math.abs(cx - bx) <= nearCells && Math.abs(cy - by) <= nearCells) near++;
  }
  return { x: (bx + 0.5) / gw, y: (by + 0.5) / gh, share: near / inside.length };
}

/** the mark of the live view: the most looked-at place of the points so far, or null while there are too few to say */
export const MARKS_MIN_POINTS = 30;
export function liveHot(points: ReadonlyArray<P>, minPoints = MARKS_MIN_POINTS) {
  return points.length < minPoints ? null : hottest(points);
}
