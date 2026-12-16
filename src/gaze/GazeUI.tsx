import { useEffect, useRef, useState } from 'react';
import { useScreenNumber } from '../state/MachineProvider';
import { calibCsv, cancelRun, geometry, startRun, trialsCsv } from './session';
import { density, toImageData } from './heat';
import { gazeStore, useGaze } from './store';

const GW = 96;
const GH = 54;

function download(name: string, mime: string, data: BlobPart): void {
  const url = URL.createObjectURL(new Blob([data], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function heatCanvas(points: { x: number; y: number }[]): HTMLCanvasElement {
  const small = document.createElement('canvas');
  small.width = GW;
  small.height = GH;
  const d = density(points, GW, GH, 2.2);
  small.getContext('2d')!.putImageData(new ImageData(toImageData(d, GW, GH) as unknown as Uint8ClampedArray<ArrayBuffer>, GW, GH), 0, 0);
  return small;
}

/** The live heatmap: translucent, never takes a click, redrawn twice a second while it is on. */
export function HeatLayer() {
  const show = useGaze((s) => s.showHeat);
  const which = useGaze((s) => s.heatScreen);
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!show) return;
    const draw = () => {
      const c = ref.current;
      if (!c) return;
      const pts = gazeStore.log.points(which === 'all' ? null : which);
      const ctx = c.getContext('2d')!;
      ctx.clearRect(0, 0, c.width, c.height);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(heatCanvas(pts), 0, 0, c.width, c.height);
    };
    draw();
    const id = window.setInterval(draw, 500);
    return () => window.clearInterval(id);
  }, [show, which]);
  if (!show) return null;
  return (
    <canvas
      ref={ref}
      width={GW * 10}
      height={GH * 10}
      aria-hidden="true"
      data-testid="gaze-heat"
      style={{ position: 'fixed', inset: 0, width: '100vw', height: '100vh', pointerEvents: 'none', zIndex: 800 }}
    />
  );
}

/** The calibration / accuracy-test dot. */
export function CalibrationDots() {
  const phase = useGaze((s) => s.phase);
  const dot = useGaze((s) => s.dot);
  if ((phase !== 'calibrating' && phase !== 'testing') || !dot) return null;
  return (
    <div
      role="dialog"
      aria-label={phase === 'calibrating' ? 'Gaze calibration' : 'Gaze accuracy test'}
      style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.78)', zIndex: 1000, color: '#fff' }}
    >
      <p style={{ position: 'absolute', top: 16, left: 0, right: 0, textAlign: 'center', fontSize: 20 }}>
        {phase === 'calibrating' ? 'Calibration' : 'Accuracy test'}: look at the dot and keep your head still ({dot.n} of {dot.of}).
        Press Esc to stop.
      </p>
      <span
        data-testid="gaze-dot"
        style={{
          position: 'absolute',
          left: `${dot.x * 100}%`,
          top: `${dot.y * 100}%`,
          width: 28,
          height: 28,
          marginLeft: -14,
          marginTop: -14,
          borderRadius: '50%',
          background: dot.settling ? '#fbbf24' : '#34d399',
          boxShadow: `0 0 0 ${4 + dot.progress * 14}px rgba(255,255,255,0.25)`,
        }}
      />
      <EscToStop />
    </div>
  );
}

function EscToStop() {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && cancelRun('Stopped.');
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);
  return null;
}

/** Rule 2's note. Calm wording, no alarm, goes by itself. */
export function AwayNote() {
  const on = useGaze((s) => s.awayNote);
  if (!on) return null;
  return (
    <div
      role="status"
      data-testid="gaze-away-note"
      style={{
        position: 'fixed',
        left: '50%',
        bottom: 96,
        transform: 'translateX(-50%)',
        zIndex: 900,
        background: 'var(--surface, #fff)',
        color: 'var(--ink, #111)',
        border: '2px solid var(--teal, #0d9488)',
        borderRadius: 16,
        padding: '14px 22px',
        fontSize: 22,
        maxWidth: '80vw',
        textAlign: 'center',
      }}
    >
      Still there? Take your time. Show your hand when you are ready.
    </div>
  );
}

/** Facilitator panel (mouse is fine here, like the developer panels). */
export function GazePanel() {
  const s = useGaze((x) => x);
  const screen = useScreenNumber();
  const [open, setOpen] = useState(true);
  const [cm, setCm] = useState(String(geometry.screenCm));
  const [dist, setDist] = useState(String(geometry.distanceCm));
  const [note, setNote] = useState('');
  const run = (k: 'calibrating' | 'testing') => setNote(startRun(k) ?? '');
  const b: React.CSSProperties = { margin: 2, padding: '4px 8px', cursor: 'pointer' };
  const geo = () => {
    geometry.screenCm = Number(cm) > 0 ? Number(cm) : geometry.screenCm;
    geometry.distanceCm = Number(dist) > 0 ? Number(dist) : geometry.distanceCm;
  };
  const dims = `${window.innerWidth}x${window.innerHeight}`;
  return (
    <aside
      data-testid="gaze-panel"
      style={{
        position: 'fixed', left: 8, bottom: 8, zIndex: 950, background: '#fffe', color: '#111', border: '1px solid #888',
        borderRadius: 8, padding: 8, fontSize: 13, maxWidth: 360, fontFamily: 'system-ui, sans-serif',
      }}
    >
      <strong>Gaze</strong> · {s.status}
      {s.status === 'running' && ` · face ${s.faceSeen ? 'seen' : 'not seen'} · ${s.hasModel ? 'calibrated' : 'not calibrated'}`}
      <button style={b} onClick={() => setOpen(!open)}>{open ? 'hide' : 'show'}</button>
      {(s.message || note) && <div role="status">{s.message || note}</div>}
      {open && (
        <div>
          <div>
            <button style={b} onClick={() => run('calibrating')}>Calibrate (9 dots)</button>
            <button style={b} onClick={() => run('testing')} disabled={!s.hasModel}>Accuracy test (5 dots)</button>
          </div>
          {s.cvError !== null && (
            <div>Calibration error on dots it did not see: about {(s.cvError * 100).toFixed(1)}% of the screen width (generated by leave-one-dot-out).</div>
          )}
          <div>
            screen width cm <input size={4} value={cm} onChange={(e) => setCm(e.target.value)} onBlur={geo} /> distance cm{' '}
            <input size={4} value={dist} onChange={(e) => setDist(e.target.value)} onBlur={geo} />
          </div>
          <div>
            <label>
              <input type="checkbox" checked={s.correct} onChange={(e) => gazeStore.set({ correct: e.target.checked })} /> distance correction
            </label>
            {s.ratio !== null && (
              <span data-testid="gaze-ratio">
                {' '}· distance now {Math.round(s.ratio * 100)}% of the calibration ({s.ratio < 0.95 ? 'closer' : s.ratio > 1.05 ? 'farther' : 'same'})
              </span>
            )}
          </div>
          {s.moved && (
            <div role="alert" data-testid="gaze-moved" style={{ color: '#9a3412' }}>
              You are far from where you calibrated, so the gaze is switched off for now. Sit as you did, or press Calibrate again.
            </div>
          )}
          {s.report && (
            <div data-testid="gaze-report">
              Test: {s.report.n} samples, mean error {s.report.meanPx.toFixed(0)} px, median {s.report.medianPx.toFixed(0)} px, about{' '}
              {s.report.meanDeg.toFixed(2)}° (screen {s.report.width}x{s.report.height}, {s.report.screenCm} cm wide, {s.report.distanceCm} cm away).
              {s.report.corrected && s.report.ratio !== null && (
                <>
                  {' '}With the distance correction: mean {s.report.corrected.meanPx.toFixed(0)} px, median {s.report.corrected.medianPx.toFixed(0)} px,
                  {' '}about {s.report.corrected.meanDeg.toFixed(2)}° (the distance during the test was {Math.round(s.report.ratio * 100)}% of the
                  calibration; the degrees assume the cm above).
                </>
              )}
            </div>
          )}
          <div>
            <label>
              <input type="checkbox" checked={s.showHeat} onChange={(e) => gazeStore.set({ showHeat: e.target.checked })} /> heatmap
            </label>{' '}
            <select value={String(s.heatScreen)} onChange={(e) => gazeStore.set({ heatScreen: e.target.value === 'all' ? 'all' : Number(e.target.value) })}>
              <option value="all">all screens</option>
              {gazeStore.log.screens().map((n) => (
                <option key={n} value={n}>screen {n}{n === screen ? ' (now)' : ''}</option>
              ))}
            </select>{' '}
            {s.logSize} points
          </div>
          <div>
            <button style={b} onClick={() => saveHeat(s.heatScreen)}>Save heatmap PNG</button>
            <button style={b} onClick={() => download(`gaze-${s.heatScreen}-${dims}.csv`, 'text/csv', gazeStore.log.toCsv(s.heatScreen === 'all' ? null : s.heatScreen, window.innerWidth, window.innerHeight))}>Save points CSV</button>
            <button style={b} onClick={() => { gazeStore.log.clear(); gazeStore.set({ logSize: 0 }); }}>Clear points</button>
          </div>
          <div>
            <button style={b} onClick={() => download('gaze-calibration.csv', 'text/csv', calibCsv())}>Calibration CSV</button>
            <button style={b} onClick={() => download('gaze-trials.csv', 'text/csv', trialsCsv())}>Test CSV</button>
          </div>
          <div style={{ opacity: 0.8 }}>Points stay in memory until you save them. Do not commit the files.</div>
        </div>
      )}
    </aside>
  );
}

function saveHeat(which: number | 'all'): void {
  const pts = gazeStore.log.points(which === 'all' ? null : which);
  const W = 960;
  const H = Math.round((W * window.innerHeight) / window.innerWidth);
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#f3f4f6';
  ctx.fillRect(0, 0, W, H);
  ctx.drawImage(heatCanvas(pts), 0, 0, W, H);
  c.toBlob((blob) => blob && download(`gaze-heatmap-${which}-${window.innerWidth}x${window.innerHeight}.png`, 'image/png', blob));
}
