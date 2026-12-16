import { useSyncExternalStore } from 'react';
import type { GazeModel } from './core';
import { GazeLog } from './heat';

/** Gaze mode (Phase IV): off unless the page is opened as /?gaze=1. The camera picture never leaves the browser. */
export const GAZE = new URLSearchParams(window.location.search).get('gaze') === '1';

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
  /** the same trials after the distance correction (null when the calibration had no face size) */
  corrected: { meanPx: number; medianPx: number; meanDeg: number } | null;
  /** mean distance ratio during the test: 1 = same distance as the calibration, 0.5 = twice as close */
  ratio: number | null;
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
  /** scale the estimate's offset by the distance ratio (see compensate() in core.ts) */
  correct: boolean;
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
  correct: true,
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
