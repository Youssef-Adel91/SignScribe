/**
 * Adaptive layout (Phase IV, ?gaze=1, setting "Adapt layout"). While the app is open the eyes' resting time is added up per
 * BUTTON and per screen (not the gaze points: a button key and milliseconds, nothing else). It is kept in this browser only.
 * The next time the app is opened, the buttons the eyes rested on most are made easier to choose (bigger, stronger, first in
 * their row). What was remembered is frozen when the app opens, so nothing moves while the person is using it.
 * Switching the setting off forgets everything. Pure functions plus small storage helpers; tested with made-up numbers.
 */

export const ATTENTION_KEY = 'signscribe.gaze-attention.v1';

export interface AttentionProfile {
  v: 1;
  /** screen number -> button key -> milliseconds the estimate rested on it */
  screens: Record<string, Record<string, number>>;
  /** how many app visits added to it */
  sessions: number;
  /** screen number -> grid cell "col,row" -> milliseconds the estimate rested there with NO button near (EMPTY.cols x EMPTY.rows cells) */
  cells?: Record<string, Record<string, number>>;
}

export const emptyProfile = (): AttentionProfile => ({ v: 1, screens: {}, sessions: 0, cells: {} });

/** Rules for "rested on most" (heuristics, not measured): at least `minTotalMs` of resting on that screen in all, a button
 * needs `minShare` of it and `minMs` itself; at most `maxTop` buttons per screen are changed. */
export const ADAPT = {
  minTotalMs: 5000,
  minShare: 0.2,
  minMs: 1500,
  maxTop: 2,
  capMs: 30 * 60 * 1000,
} as const;

/**
 * Live growth ("Adapt layout", this visit): while the app is open a button grows a little, then more, the longer the eyes rest
 * on it (transform only, so nothing around it moves). Smaller limits than the ones for the next visit, because it is only size.
 * Heuristics, not measured.
 */
export const GROW = {
  minTotalMs: 2000,
  minShare: 0.1,
  minMs: 600,
  /** resting this long (ms) gives the biggest size */
  fullMs: 12000,
  base: 1.08,
  max: 1.22,
  maxCount: 4,
  /** a grown button adds at most this many px on each side and never reaches past the window edge (limitScale), so the design holds */
  maxPx: 20,
  /** at least this many px stay free between a grown button and the next one (the free gap is shared, so two growing neighbours never touch) */
  minGap: 8,
} as const;

/** a stable name for a button: the action it sends (the element ids change every visit) */
export const targetKey = (event: unknown): string => JSON.stringify(event);

export function addDwell(p: AttentionProfile, screen: number, key: string, ms: number): void {
  if (!(ms > 0) || !Number.isFinite(ms)) return;
  const s = (p.screens[String(screen)] ??= {});
  s[key] = Math.min(ADAPT.capMs, (s[key] ?? 0) + ms);
}

/** the keys of the buttons to make easier on this screen, most rested on first */
export function topTargets(p: AttentionProfile, screen: number): string[] {
  const s = p.screens[String(screen)];
  if (!s) return [];
  const rows = Object.entries(s).filter(([, ms]) => ms > 0);
  const total = rows.reduce((a, [, ms]) => a + ms, 0);
  if (total < ADAPT.minTotalMs) return [];
  return rows
    .filter(([, ms]) => ms >= ADAPT.minMs && ms / total >= ADAPT.minShare)
    .sort((a, b) => b[1] - a[1])
    .slice(0, ADAPT.maxTop)
    .map(([k]) => k);
}

/** how much bigger each button is now (button key -> scale), from the resting time added up so far on this screen */
export function growScales(p: AttentionProfile, screen: number): Map<string, number> {
  const out = new Map<string, number>();
  const s = p.screens[String(screen)];
  if (!s) return out;
  const rows = Object.entries(s).filter(([, ms]) => ms > 0);
  const total = rows.reduce((a, [, ms]) => a + ms, 0);
  if (total < GROW.minTotalMs) return out;
  rows
    .filter(([, ms]) => ms >= GROW.minMs && ms / total >= GROW.minShare)
    .sort((a, b) => b[1] - a[1])
    .slice(0, GROW.maxCount)
    .forEach(([k, ms]) => {
      const f = Math.min(1, Math.max(0, (ms - GROW.minMs) / (GROW.fullMs - GROW.minMs)));
      out.set(k, +(GROW.base + (GROW.max - GROW.base) * f).toFixed(3));
    });
  return out;
}

/**
 * Empty places: the screen is cut into EMPTY.cols x EMPTY.rows cells and the time the eyes rested with no button near is added
 * to the cell (only milliseconds per cell, never the gaze points). A place that took a big part of the looking and has no button
 * gets a shortcut there on the next visit (GazeShortcut). Heuristics, not measured.
 */
export const EMPTY = {
  cols: 16,
  rows: 9,
  /** the 3x3 cells around the best cell must hold at least this much time (ms) ... */
  minMs: 2000,
  /** ... and at least this share of all the time looked at on that screen (buttons and empty places together) */
  minShare: 0.12,
  /** a place counts as empty when no button is nearer than this (px): the guess is off by more, so "no button within the whole
   *  error" would leave no empty place on a busy screen */
  near: 80,
} as const;

const cellOf = (x: number, y: number): [number, number] => [
  Math.min(EMPTY.cols - 1, Math.max(0, Math.floor(x * EMPTY.cols))),
  Math.min(EMPTY.rows - 1, Math.max(0, Math.floor(y * EMPTY.rows))),
];

/** add resting time at a place (x and y as parts of the screen, 0..1) where no button was near */
export function addEmpty(
  p: AttentionProfile,
  screen: number,
  x: number,
  y: number,
  ms: number,
): void {
  if (!(ms > 0) || !Number.isFinite(ms) || !Number.isFinite(x) || !Number.isFinite(y)) return;
  if (x < 0 || x > 1 || y < 0 || y > 1) return;
  const [c, r] = cellOf(x, y);
  const cells = (p.cells ??= {});
  const s = (cells[String(screen)] ??= {});
  const k = `${c},${r}`;
  s[k] = Math.min(ADAPT.capMs, (s[k] ?? 0) + ms);
}

/** the empty place the eyes rested on most so far on this screen, however little (for the panel), or null when there is none */
export function emptyBest(
  p: AttentionProfile,
  screen: number,
): { x: number; y: number; ms: number; share: number } | null {
  const cells = p.cells?.[String(screen)];
  if (!cells) return null;
  const emptyTotal = Object.values(cells).reduce((a, b) => a + b, 0);
  const buttons = Object.values(p.screens[String(screen)] ?? {}).reduce((a, b) => a + b, 0);
  const total = emptyTotal + buttons;
  if (total <= 0) return null;
  let best: { x: number; y: number; ms: number } | null = null;
  for (let c = 0; c < EMPTY.cols; c++) {
    for (let r = 0; r < EMPTY.rows; r++) {
      let sum = 0;
      let sx = 0;
      let sy = 0;
      for (let dc = -1; dc <= 1; dc++) {
        for (let dr = -1; dr <= 1; dr++) {
          const ms = cells[`${c + dc},${r + dr}`] ?? 0;
          if (ms <= 0) continue;
          sum += ms;
          sx += ms * (c + dc + 0.5);
          sy += ms * (r + dr + 0.5);
        }
      }
      if (sum > 0 && (!best || sum > best.ms))
        best = { x: sx / sum / EMPTY.cols, y: sy / sum / EMPTY.rows, ms: sum };
    }
  }
  return best ? { ...best, share: best.ms / total } : null;
}

/** the empty place the eyes rested on most on this screen (parts of the screen), or null when no place is big enough */
export function emptyHotspot(
  p: AttentionProfile,
  screen: number,
): { x: number; y: number; ms: number; share: number } | null {
  const b = emptyBest(p, screen);
  return b && b.ms >= EMPTY.minMs && b.share >= EMPTY.minShare ? b : null;
}

/** A button that looked at a lot (heuristic): its share of the looking on that screen and its own time. It gets a shortcut even when no empty place took a big part. */
export const HEAVY = { minMs: 4000, minShare: 0.35 } as const;

/** the key of the button the eyes keep coming back to on this screen (a clear favourite), or null */
export function heavyButton(p: AttentionProfile, screen: number): string | null {
  const s = p.screens[String(screen)];
  if (!s) return null;
  const rows = Object.entries(s).filter(([, ms]) => ms > 0);
  const total = rows.reduce((a, [, ms]) => a + ms, 0);
  if (total <= 0) return null;
  const top = rows.sort((a, b) => b[1] - a[1])[0];
  return top && top[1] >= HEAVY.minMs && top[1] / total >= HEAVY.minShare ? top[0] : null;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
/**
 * Where to put a shortcut `size` big so its centre is as near `spot` (pixels) as possible without covering any button or
 * `avoid` box, and inside the window. null when there is no free place.
 */
export function placeChip(
  spot: { x: number; y: number },
  size: { w: number; h: number },
  view: { w: number; h: number },
  boxes: ReadonlyArray<Box>,
  gap = 16,
): { x: number; y: number } | null {
  const free = (x: number, y: number) =>
    x >= gap &&
    y >= gap &&
    x + size.w <= view.w - gap &&
    y + size.h <= view.h - gap &&
    boxes.every(
      (b) =>
        x + size.w + gap <= b.x ||
        b.x + b.w + gap <= x ||
        y + size.h + gap <= b.y ||
        b.y + b.h + gap <= y,
    );
  const base = { x: spot.x - size.w / 2, y: spot.y - size.h / 2 };
  const tries: Array<{ x: number; y: number; d: number }> = [];
  for (const ring of [0, 1, 2]) {
    for (const [dx, dy] of ring === 0
      ? [[0, 0]]
      : [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
          [1, 1],
          [-1, 1],
          [1, -1],
          [-1, -1],
        ]) {
      const x = Math.min(Math.max(gap, base.x + dx * ring * (size.w + gap)), view.w - gap - size.w);
      const y = Math.min(Math.max(gap, base.y + dy * ring * (size.h + gap)), view.h - gap - size.h);
      tries.push({ x, y, d: Math.hypot(x - base.x, y - base.y) });
    }
  }
  tries.sort((a, b) => a.d - b.d);
  const hit = tries.find((t) => free(t.x, t.y));
  return hit ? { x: hit.x, y: hit.y } : null;
}

export function parseProfile(raw: unknown): AttentionProfile {
  if (!raw || typeof raw !== 'object') return emptyProfile();
  const r = raw as Partial<AttentionProfile>;
  if (r.v !== 1 || !r.screens || typeof r.screens !== 'object') return emptyProfile();
  const screens: AttentionProfile['screens'] = {};
  for (const [n, keys] of Object.entries(r.screens)) {
    if (!/^\d{1,2}$/.test(n) || !keys || typeof keys !== 'object') continue;
    for (const [k, ms] of Object.entries(keys as Record<string, unknown>))
      if (typeof ms === 'number' && Number.isFinite(ms) && ms > 0)
        (screens[n] ??= {})[k] = Math.min(ADAPT.capMs, ms);
  }
  const cells: NonNullable<AttentionProfile['cells']> = {};
  if (r.cells && typeof r.cells === 'object') {
    for (const [n, byCell] of Object.entries(r.cells)) {
      if (!/^\d{1,2}$/.test(n) || !byCell || typeof byCell !== 'object') continue;
      for (const [k, ms] of Object.entries(byCell as Record<string, unknown>)) {
        const m = /^(\d{1,2}),(\d{1,2})$/.exec(k);
        if (
          m &&
          +m[1]! < EMPTY.cols &&
          +m[2]! < EMPTY.rows &&
          typeof ms === 'number' &&
          Number.isFinite(ms) &&
          ms > 0
        )
          (cells[n] ??= {})[k] = Math.min(ADAPT.capMs, ms);
      }
    }
  }
  return {
    v: 1,
    screens,
    sessions: typeof r.sessions === 'number' && r.sessions >= 0 ? Math.floor(r.sessions) : 0,
    cells,
  };
}

export function loadProfile(): AttentionProfile {
  try {
    const raw = localStorage.getItem(ATTENTION_KEY);
    return raw ? parseProfile(JSON.parse(raw)) : emptyProfile();
  } catch {
    return emptyProfile(); // blocked or broken storage: the app works the same, just without adapting
  }
}

export function saveProfile(p: AttentionProfile): void {
  try {
    localStorage.setItem(ATTENTION_KEY, JSON.stringify(p));
  } catch {
    /* ignore */
  }
}

export function forgetProfile(): void {
  try {
    localStorage.removeItem(ATTENTION_KEY);
  } catch {
    /* ignore */
  }
}
