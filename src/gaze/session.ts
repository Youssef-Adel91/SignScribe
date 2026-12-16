import { DotRun } from './calib';
import {
  accuracy,
  CALIB_COLLECT_MS,
  calibGrid,
  compensate,
  distanceRatio,
  fitGaze,
  predict,
  TEST_COLLECT_MS,
  TEST_DOTS,
  type Sample,
  type Trial,
} from './core';
import { gazeStore } from './store';

/**
 * One calibration or accuracy-test run at a time. The provider calls `advance()` on every camera frame; the panel calls
 * `startRun()`. Module state, because there is only ever one camera and one person in front of it.
 */
type Kind = 'calibrating' | 'testing';
let run: { kind: Kind; dots: DotRun; list: ReadonlyArray<readonly [number, number]> } | null = null;

/** what the last runs produced, for the CSV downloads (numbers only: no picture, nothing that names a person) */
export const last: { calib: Sample[]; trials: Trial[] } = { calib: [], trials: [] };
/** what the facilitator typed in the panel; `person` is a short code (P1, P2...), never a name */
export const geometry = { screenCm: 34, distanceCm: 60, person: 'P1' };
export const safePerson = (s: string): string =>
  s.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 16) || 'P1';

export function startRun(kind: Kind): string | null {
  if (kind === 'testing' && !gazeStore.model) return 'Calibrate first.';
  if (gazeStore.state.status !== 'running') return 'The face tracker is not running yet.';
  const list = kind === 'calibrating' ? calibGrid(gazeStore.state.calibDots) : TEST_DOTS;
  run = {
    kind,
    dots: new DotRun(list, 800, kind === 'calibrating' ? CALIB_COLLECT_MS : TEST_COLLECT_MS),
    list,
  };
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
  const s = dots.step(t, gazeStore.features, gazeStore.scale);
  if (s.phase === 'failed')
    return cancelRun(
      'The face was lost too often. Sit still with your face in the picture and try again.',
    );
  if (s.phase === 'done') {
    run = null;
    if (kind === 'calibrating') {
      last.calib = dots.samples;
      const fit = fitGaze(dots.samples, window.innerWidth / window.innerHeight);
      if (!fit) return cancelRun('Not enough usable calibration data. Try again.');
      gazeStore.model = fit.model;
      // the face size at the calibration = how far the head was: later estimates are corrected against it
      const sc = dots.samples.map((x) => x.scale).filter((x): x is number => x !== undefined);
      gazeStore.refScale = sc.length ? sc.reduce((a, b) => a + b, 0) / sc.length : null;
      gazeStore.set({
        phase: 'idle',
        dot: null,
        hasModel: true,
        cvError: fit.cvError,
        modelInfo: { dots: list.length, kept: dots.kept, dropped: dots.dropped },
        message: '',
        ratio: gazeStore.refScale ? 1 : null,
        moved: false,
        report: null,
      });
    } else {
      const m = gazeStore.model!;
      const ref = gazeStore.refScale;
      last.trials = dots.samples.map((x) => {
        const p = predict(m, x.f);
        const t: Trial = { tx: x.x, ty: x.y, ex: p.x, ey: p.y };
        if (ref !== null && x.scale !== undefined) {
          const ratio = distanceRatio(ref, x.scale);
          const c = compensate(p, ratio);
          Object.assign(t, { cx: c.x, cy: c.y, ratio });
        }
        return t;
      });
      const w = window.innerWidth;
      const h = window.innerHeight;
      const a = accuracy(last.trials, w, h, geometry.screenCm, geometry.distanceCm);
      const withC = last.trials.filter((t) => t.cx !== undefined);
      const c =
        withC.length === last.trials.length
          ? accuracy(
              withC.map((t) => ({ tx: t.tx, ty: t.ty, ex: t.cx!, ey: t.cy! })),
              w,
              h,
              geometry.screenCm,
              geometry.distanceCm,
            )
          : null;
      const ratio = withC.length ? withC.reduce((q, t) => q + t.ratio!, 0) / withC.length : null;
      gazeStore.set({
        phase: 'report',
        dot: null,
        report: a && {
          ...a,
          width: w,
          height: h,
          screenCm: geometry.screenCm,
          distanceCm: geometry.distanceCm,
          person: geometry.person,
          corrected: c && { meanPx: c.meanPx, medianPx: c.medianPx, meanDeg: c.meanDeg },
          ratio,
          dots: gazeStore.state.modelInfo?.dots ?? null,
        },
      });
    }
    return;
  }
  const [x, y] = list[Math.min(s.idx, list.length - 1)]!;
  gazeStore.set({
    phase: kind,
    dot: {
      x,
      y,
      progress: s.progress,
      n: s.idx + 1,
      of: list.length,
      settling: s.phase === 'settle',
    },
  });
}

const num = (v: number | undefined): string => (v === undefined ? '' : String(v));
const csv = (head: string, rows: number[][]) =>
  head + '\n' + rows.map((r) => r.join(',')).join('\n') + '\n';
export const calibCsv = (): string =>
  csv(
    'u,v,yaw,pitch,tx,ty,group,scale',
    last.calib.map((s) => [...s.f, s.x, s.y, s.group, num(s.scale)] as unknown as number[]),
  );
/** one row per estimate during the test, with the screen and the person code on every row so tools/gaze/accuracy_table.py
 * can put several files together without asking */
export const trialsCsv = (): string => {
  const r = gazeStore.state.report;
  const w = r?.width ?? window.innerWidth;
  const h = r?.height ?? window.innerHeight;
  const cm = r?.screenCm ?? geometry.screenCm;
  const d = r?.distanceCm ?? geometry.distanceCm;
  const who = r?.person ?? geometry.person;
  return csv(
    'tx,ty,ex,ey,cx,cy,ratio,w,h,screen_cm,distance_cm,person',
    last.trials.map(
      (t) =>
        [
          t.tx,
          t.ty,
          t.ex,
          t.ey,
          num(t.cx),
          num(t.cy),
          num(t.ratio),
          w,
          h,
          cm,
          d,
          who,
        ] as unknown as number[],
    ),
  );
};
