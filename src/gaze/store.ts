import { useSyncExternalStore } from 'react';
import type { GazeModel } from './core';
import { GazeLog } from './heat';
import { loadProfile, type AttentionProfile } from './attention';
import type { AskStats, AskView } from './ask';

const query = new URLSearchParams(window.location.search);
/** the comparison study with the eye pointer as the second technique (src/study/technique.ts) */
export const GAZE_STUDY = query.get('study') === '1' && query.get('second') === 'eyes';
/** Gaze mode (Phase IV): off unless the page is opened as /?gaze=1 (or for that study). The camera picture never leaves the browser. */
export const GAZE = query.get('gaze') === '1' || GAZE_STUDY;

export type GazeStatus = 'off' | 'waiting' | 'loading' | 'nomodel' | 'running' | 'error';
export type GazePhase = 'idle' | 'calibrating' | 'testing' | 'report';

export interface GazeReport {
  n: number;
  meanPx: number;
  medianPx: number;
  meanDeg: number;
  width: number;
  height: number;
  screenCm: number;
  distanceCm: number;
  /** the participant code typed in the panel (P1, P2...) */
  person: string;
  /** the same trials after the distance correction (null when the calibration had no face size) */
  corrected: { meanPx: number; medianPx: number; meanDeg: number } | null;
  /** mean distance ratio during the test: 1 = same distance as the calibration, 0.5 = twice as close */
  ratio: number | null;
  /** how many dots the calibration behind this test had (null when unknown) */
  dots: number | null;
}

export interface GazeState {
  status: GazeStatus;
  message: string;
  faceSeen: boolean;
  /** smoothed estimate, as parts of the viewport; null without a calibration or a face */
  point: { x: number; y: number } | null;
  hasModel: boolean;
  cvError: number | null;
  phase: GazePhase;
  /** the dot being shown while calibrating / testing */
  dot: { x: number; y: number; progress: number; n: number; of: number; settling: boolean } | null;
  showHeat: boolean;
  /** the heatmap shows one screen, or every screen (null) */
  heatScreen: number | 'all';
  report: GazeReport | null;
  hintId: string | null;
  awayNote: boolean;
  logSize: number;
  /** distance now / distance at the calibration (smoothed); null without a calibration or a face */
  ratio: number | null;
  /** too far from where the calibration was made: the estimate is not used */
  moved: boolean;
  /** scale the estimate's offset by the distance ratio (see compensate() in core.ts). OFF by default: on one person it helped
   * when closer and made it worse when farther (docs/GAZE.md) */
  correct: boolean;
  /** the live highlight of the part looked at most: where (parts of the screen), the button it falls on, and until when */
  spot: { x: number; y: number; targetId: string | null; until: number } | null;
  /** how many buttons on the open screen were made easier from earlier visits (adaptive layout) */
  adapted: number;
  /** the shortcut put on an empty place for this visit (label, where as parts of the screen), or null */
  shortcut: { label: string; x: number; y: number } | null;
  /** eye pointer: how full the ring is on the button being chosen (0 = none) */
  eyeHold: number;
  /** choose and outline by evidence over time (TileChooser) instead of by the point resting on one button (EyeDwell/HintRule) */
  smart: boolean;
  /** show the mark of the most looked-at place all the time (updated twice a second), also on an empty part of the page */
  marks: boolean;
  /** how many dots the next calibration shows (9, 16 or 25) */
  calibDots: 9 | 16 | 25 | 36;
  /** the calibration the model came from: dots, camera rows kept and thrown away as outliers; null without a calibration */
  modelInfo: { dots: number; kept: number; dropped: number } | null;
  /** learn the offset of the estimate from where the hand rests (DriftLearner) */
  learn: boolean;
  /** the offset learned so far (px) and how many hand moments it came from */
  drift: { dx: number; dy: number; n: number };
  /** "ask when unsure": when the eyes cannot tell close buttons apart, number them and show them big (needs the eye pointer) */
  ask: boolean;
  /** the numbers / big choices on screen now, null when nothing is being asked */
  zoom: AskView | null;
  /** how many times it asked and how each ask ended */
  askStats: AskStats;
}

const initial: GazeState = {
  status: GAZE ? 'waiting' : 'off',
  message: '',
  faceSeen: false,
  point: null,
  hasModel: false,
  cvError: null,
  phase: 'idle',
  dot: null,
  showHeat: false,
  heatScreen: 'all',
  report: null,
  hintId: null,
  awayNote: false,
  logSize: 0,
  ratio: null,
  moved: false,
  correct: false,
  spot: null,
  adapted: 0,
  shortcut: null,
  eyeHold: 0,
  marks: false,
  calibDots: GAZE_STUDY ? 16 : 9,
  modelInfo: null,
  smart: true,
  learn: true,
  drift: { dx: 0, dy: 0, n: 0 },
  ask: true,
  zoom: null,
  askStats: { opened: 0, picked: 0, timeout: 0, away: 0, cancel: 0 },
};

type Listener = () => void;

class GazeStore {
  state: GazeState = initial;
  /** in memory only; exported on purpose from the panel */
  readonly log = new GazeLog();
  /** the fitted calibration; not persisted (eyes and seating change between sessions) */
  model: GazeModel | null = null;
  /** the newest feature row, for the calibration run */
  features: number[] | null = null;
  /** the newest face scale (smoothed) and the one at the calibration */
  scale: number | null = null;
  refScale: number | null = null;
  /** the newest estimate from another program (run_gaze.py via the server), with the time it arrived */
  remote: { x: number; y: number; at: number; demo: boolean } | null = null;
  /** adaptive layout: what is being added up in this visit, and what was remembered when the app opened (frozen) */
  attention: AttentionProfile = GAZE
    ? loadProfile()
    : { v: 1, screens: {}, sessions: 0, cells: {} };
  attentionAtStart: AttentionProfile = structuredClone(this.attention);
  /** the screen `attentionAtStart` was frozen for (null = frozen when the app opened) */
  frozenFor: number | null = null;
  /**
   * Freeze what the eyes did so far when a screen is ENTERED, so that what changes on it (order, ring, shortcut) is decided once
   * and does not move while the screen is used, and so that coming back to a screen later shows what happened on it before.
   * Called again for the same screen it does nothing.
   */
  freezeFor(screen: number): void {
    if (this.frozenFor === screen) return;
    this.frozenFor = screen;
    this.attentionAtStart = structuredClone(this.attention);
  }
  private listeners = new Set<Listener>();
  set(patch: Partial<GazeState>): void {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l();
  }
  subscribe = (l: Listener): (() => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };
  reset(): void {
    this.state = initial;
    this.model = null;
    this.features = null;
    this.scale = null;
    this.refScale = null;
    for (const l of this.listeners) l();
  }
}

export const gazeStore = new GazeStore();

// test hook, like window.__signscribe: only with ?dev=1 (lets Playwright put points in the log and read the state)
if (GAZE && new URLSearchParams(window.location.search).get('dev') === '1') {
  (window as unknown as { __gaze?: GazeStore }).__gaze = gazeStore;
}

export function useGaze<T>(select: (s: GazeState) => T): T {
  return useSyncExternalStore(
    gazeStore.subscribe,
    () => select(gazeStore.state),
    () => select(initial),
  );
}

/** an estimate pushed by the server (tools/gaze/run_gaze.py); only used in gaze mode and when there is no calibration here */
export function receiveRemoteGaze(
  g: { x: number; y: number; demo: boolean },
  now = performance.now(),
): void {
  if (!GAZE) return;
  gazeStore.remote = { x: g.x, y: g.y, at: now, demo: g.demo };
}
