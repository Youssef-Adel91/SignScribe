import { DotRun } from './calib';
import { accuracy, CALIB_DOTS, fitGaze, predict, TEST_DOTS, type Sample, type Trial } from './core';
import { gazeStore } from './store';

/**
 * One calibration or accuracy-test run at a time. The provider calls `advance()` on every camera frame; the panel calls
 * `startRun()`. Module state, because there is only ever one camera and one person in front of it.
 */
type Kind = 'calibrating' | 'testing';
let run: { kind: Kind; dots: DotRun; list: ReadonlyArray<readonly [number, number]> } | null = null;

/** what the last runs produced, for the CSV downloads (numbers only: no picture, nothing that names a person) */
export const last: { calib: Sample[]; trials: Trial[] } = { calib: [], trials: [] };
export const geometry = { screenCm: 34, distanceCm: 60 };

export function startRun(kind: Kind): string | null {
  if (kind === 'testing' && !gazeStore.model) return 'Calibrate first.';
  if (gazeStore.state.status !== 'running') return 'The face tracker is not running yet.';
  const list = kind === 'calibrating' ? CALIB_DOTS : TEST_DOTS;
  run = { kind, dots: new DotRun(list), list };
  gazeStore.set({ phase: kind, report: null, message: '' });
  return null;
}

export function cancelRun(message = ''): void {
  run = null;
  gazeStore.set({ phase: 'idle', dot: null, message });
}

export const running = (): boolean => run !== null;

export function advance(t: number): void {
  if (!run) return;
  const { kind, dots, list } = run;
  const s = dots.step(t, gazeStore.features);
  if (s.phase === 'failed') return cancelRun('The face was lost too often. Sit still with your face in the picture and try again.');
  if (s.phase === 'done') {
    run = null;
    if (kind === 'calibrating') {
      last.calib = dots.samples;
      const fit = fitGaze(dots.samples, window.innerWidth / window.innerHeight);
      if (!fit) return cancelRun('Not enough usable calibration data. Try again.');
      gazeStore.model = fit.model;
      gazeStore.set({ phase: 'idle', dot: null, hasModel: true, cvError: fit.cvError, message: '' });
    } else {
      const m = gazeStore.model!;
      last.trials = dots.samples.map((x) => {
        const p = predict(m, x.f);
        return { tx: x.x, ty: x.y, ex: p.x, ey: p.y };
      });
      const w = window.innerWidth;
      const h = window.innerHeight;
      const a = accuracy(last.trials, w, h, geometry.screenCm, geometry.distanceCm);
      gazeStore.set({
        phase: 'report',
        dot: null,
        report: a && { ...a, width: w, height: h, screenCm: geometry.screenCm, distanceCm: geometry.distanceCm },
      });
    }
    return;
  }
  const [x, y] = list[Math.min(s.idx, list.length - 1)]!;
  gazeStore.set({
    phase: kind,
    dot: { x, y, progress: s.progress, n: s.idx + 1, of: list.length, settling: s.phase === 'settle' },
  });
}

const csv = (head: string, rows: number[][]) => head + '\n' + rows.map((r) => r.join(',')).join('\n') + '\n';
export const calibCsv = (): string =>
  csv('u,v,yaw,pitch,tx,ty,group', last.calib.map((s) => [...s.f, s.x, s.y, s.group]));
export const trialsCsv = (): string => csv('tx,ty,ex,ey', last.trials.map((t) => [t.tx, t.ty, t.ex, t.ey]));
