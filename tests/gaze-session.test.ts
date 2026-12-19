import { beforeEach, describe, expect, it } from 'vitest';
import { advance, calibCsv, last, startRun, trialsCsv } from '../src/gaze/session';
import { gazeStore } from '../src/gaze/store';

/**
 * Drives a whole calibration and accuracy test through the session code with GENERATED features (no camera, no face):
 * the eye turn needed to look at a dot is 1/ratio bigger when the head is `ratio` times as far as at the calibration.
 * It proves the wiring (reference distance, correction, report, CSV), not that real eyes behave this way.
 */
function drive(scale: number, refScale: number, t0: number): number {
  const ratio = refScale / scale;
  let t = t0;
  for (let i = 0; i < 1000 && gazeStore.state.phase !== 'idle' && gazeStore.state.phase !== 'report'; i++) {
    const d = gazeStore.state.dot;
    gazeStore.scale = scale;
    gazeStore.features = d ? [(0.3 * (d.x - 0.5)) / ratio, (0.2 * (d.y - 0.5)) / ratio, 0, 0] : null;
    advance(t);
    t += 50;
  }
  return t;
}

describe('gaze session: calibration distance and the corrected report', () => {
  beforeEach(() => {
    gazeStore.reset();
    gazeStore.set({ status: 'running' });
    last.calib = [];
    last.trials = [];
  });

  it('remembers the face size of the calibration and says "same distance" afterwards', () => {
    expect(startRun('calibrating')).toBeNull();
    drive(0.2, 0.2, 0);
    expect(gazeStore.state.hasModel).toBe(true);
    expect(gazeStore.refScale).toBeCloseTo(0.2, 9);
    expect(gazeStore.state.ratio).toBe(1);
    expect(calibCsv().split('\n')[0]).toBe('u,v,yaw,pitch,tx,ty,group,scale');
  });

  it('a test taken twice as close overshoots; the corrected numbers are far smaller and the ratio is reported', () => {
    startRun('calibrating');
    const t = drive(0.2, 0.2, 0);
    expect(startRun('testing')).toBeNull();
    drive(0.4, 0.2, t + 1000); // twice as close
    const r = gazeStore.state.report!;
    expect(r).not.toBeNull();
    expect(r.ratio).toBeCloseTo(0.5, 6);
    expect(r.meanPx).toBeGreaterThan(150);
    expect(r.corrected!.meanPx).toBeLessThan(r.meanPx / 3);
    const lines = trialsCsv().trim().split('\n');
    expect(lines[0]).toBe('tx,ty,ex,ey,cx,cy,ratio,w,h,screen_cm,distance_cm,person');
    expect(lines[1]!.endsWith(',34,60,P1')).toBe(true); // the panel's defaults travel with every row
    expect(new Set(lines.slice(1).map((l) => l.split(',').slice(0, 2).join(','))).size).toBe(9); // nine test dots
  });

  it('a test taken at the calibration distance gives the same numbers with and without the correction', () => {
    startRun('calibrating');
    const t = drive(0.2, 0.2, 0);
    startRun('testing');
    drive(0.2, 0.2, t + 1000);
    const r = gazeStore.state.report!;
    expect(r.ratio).toBeCloseTo(1, 9);
    expect(r.corrected!.meanPx).toBeCloseTo(r.meanPx, 6);
  });

  it('a calibration without face sizes still works, the report just has no corrected line', () => {
    startRun('calibrating');
    let t = 0;
    for (let i = 0; i < 1000 && gazeStore.state.phase !== 'idle'; i++) {
      const d = gazeStore.state.dot;
      gazeStore.scale = null;
      gazeStore.features = d ? [0.3 * (d.x - 0.5), 0.2 * (d.y - 0.5), 0, 0] : null;
      advance(t);
      t += 50;
    }
    expect(gazeStore.state.hasModel).toBe(true);
    expect(gazeStore.refScale).toBeNull();
    startRun('testing');
    for (let i = 0; i < 1000 && gazeStore.state.phase !== 'report'; i++) {
      const d = gazeStore.state.dot;
      gazeStore.features = d ? [0.3 * (d.x - 0.5), 0.2 * (d.y - 0.5), 0, 0] : null;
      advance(t);
      t += 50;
    }
    expect(gazeStore.state.report!.corrected).toBeNull();
    expect(gazeStore.state.report!.ratio).toBeNull();
  });
});
