import { DEFAULT_SETTINGS, GAZE_AWAY_SECS, type Settings } from './machine';

const KEY = 'signscribe.settings.v2';
const OLD_KEY = 'signscribe.settings.v1';

const pick = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T =>
  allowed.includes(v as T) ? (v as T) : fallback;

export function parseSettings(p: Record<string, unknown>): Settings {
  const d = DEFAULT_SETTINGS;
  // v1 stored one "display" choice; map it to the two separate settings
  const legacy = p.display;
  return {
    hand: pick(p.hand, ['left', 'right'], d.hand),
    alphabet: pick(p.alphabet, ['english', 'arabic'], d.alphabet), // 'more' is still "Coming soon"
    textSize: pick(
      p.textSize ?? (legacy === 'large' || legacy === 'contrast' ? 'large' : undefined),
      ['normal', 'large', 'xlarge'],
      d.textSize,
    ),
    contrast: pick(
      p.contrast ?? (legacy === 'contrast' ? 'high' : undefined),
      ['standard', 'high'],
      d.contrast,
    ),
    dwell: pick(p.dwell, ['auto', 'slow', 'normal', 'fast'], d.dwell),
    voice: typeof p.voice === 'boolean' ? p.voice : d.voice,
    feedback: typeof p.feedback === 'boolean' ? p.feedback : d.feedback,
    gender: pick(p.gender, ['unset', 'male', 'female'], d.gender),
    ar: typeof p.ar === 'boolean' ? p.ar : d.ar,
    gazeHints: typeof p.gazeHints === 'boolean' ? p.gazeHints : d.gazeHints,
    gazeAway: typeof p.gazeAway === 'boolean' ? p.gazeAway : d.gazeAway,
    gazeAwaySec: GAZE_AWAY_SECS.includes(p.gazeAwaySec as never) ? (p.gazeAwaySec as Settings['gazeAwaySec']) : d.gazeAwaySec,
    gazeHighlight: typeof p.gazeHighlight === 'boolean' ? p.gazeHighlight : d.gazeHighlight,
    gazeAdapt: typeof p.gazeAdapt === 'boolean' ? p.gazeAdapt : d.gazeAdapt,
    gazeCursor: typeof p.gazeCursor === 'boolean' ? p.gazeCursor : d.gazeCursor,
    gazePointer: typeof p.gazePointer === 'boolean' ? p.gazePointer : d.gazePointer,
  };
}

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY) ?? localStorage.getItem(OLD_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const p: unknown = JSON.parse(raw);
    return p && typeof p === 'object'
      ? parseSettings(p as Record<string, unknown>)
      : DEFAULT_SETTINGS;
  } catch {
    return DEFAULT_SETTINGS; // storage can be blocked or corrupt; the app still works
  }
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* ignore */
  }
}
