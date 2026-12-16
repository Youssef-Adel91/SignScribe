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
}

export const emptyProfile = (): AttentionProfile => ({ v: 1, screens: {}, sessions: 0 });

/** Rules for "rested on most" (heuristics, not measured): at least `minTotalMs` of resting on that screen in all, a button
 * needs `minShare` of it and `minMs` itself; at most `maxTop` buttons per screen are changed. */
export const ADAPT = {
  minTotalMs: 5000,
  minShare: 0.2,
  minMs: 1500,
  maxTop: 2,
  capMs: 30 * 60 * 1000,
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
  return {
    v: 1,
    screens,
    sessions: typeof r.sessions === 'number' && r.sessions >= 0 ? Math.floor(r.sessions) : 0,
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
