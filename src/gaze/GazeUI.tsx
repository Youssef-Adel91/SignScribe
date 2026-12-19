import { useEffect, useRef, useState } from 'react';
import type { Ev } from '../state/machine';
import { useCtx, useScreenNumber, useSend } from '../state/MachineProvider';
import { getTargets, setAdaptMarks, targetTitle, useDwellTarget } from '../vision/targets';
import {
  EMPTY,
  emptyBest,
  emptyProfile,
  emptyHotspot,
  heavyButton,
  forgetProfile,
  GROW,
  growScales,
  placeChip,
  targetKey,
  topTargets,
} from './attention';
import { calibCsv, cancelRun, geometry, safePerson, startRun, trialsCsv } from './session';
import { CALIB_SIZES } from './core';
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
  small
    .getContext('2d')!
    .putImageData(
      new ImageData(toImageData(d, GW, GH) as unknown as Uint8ClampedArray<ArrayBuffer>, GW, GH),
      0,
      0,
    );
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
      style={{
        position: 'fixed',
        inset: 0,
        width: '100vw',
        height: '100vh',
        pointerEvents: 'none',
        zIndex: 800,
      }}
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
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,0.78)',
        zIndex: 1000,
        color: '#fff',
      }}
    >
      <p
        style={{
          position: 'absolute',
          top: 16,
          left: 0,
          right: 0,
          textAlign: 'center',
          fontSize: 20,
        }}
      >
        {phase === 'calibrating' ? 'Calibration' : 'Accuracy test'}: look at the dot and keep your
        head still ({dot.n} of {dot.of}). Press Esc to stop.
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

/**
 * "Ask when unsure": numbers on the real buttons first, then the same choices BIG side by side. The big ones are not dwell
 * targets: they are chosen by the eyes inside EyeSelector (ask.ts), and the one chosen runs the real button's action.
 */
export function AskZoom() {
  const v = useGaze((s) => s.zoom);
  if (!v) return null;
  if (v.phase === 'numbering') {
    return (
      <div data-testid="gaze-ask-numbers" aria-hidden="true">
        {v.items.map((it) => (
          <div
            key={it.id}
            style={{
              position: 'fixed',
              left: it.orig.x - 4,
              top: it.orig.y - 4,
              width: it.orig.w + 8,
              height: it.orig.h + 8,
              border: '4px dashed var(--teal, #0d9488)',
              borderRadius: 14,
              pointerEvents: 'none',
              zIndex: 880,
            }}
          >
            <span
              style={{
                position: 'absolute',
                left: -4,
                top: -4,
                minWidth: 34,
                height: 34,
                borderRadius: 17,
                background: 'var(--teal, #0d9488)',
                color: '#fff',
                font: '700 20px/34px system-ui, sans-serif',
                textAlign: 'center',
              }}
            >
              {it.n}
            </span>
          </div>
        ))}
      </div>
    );
  }
  return (
    <div
      role="dialog"
      aria-label="Which one do you mean? Look at it."
      data-testid="gaze-ask-zoom"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 880,
        background: 'rgba(15, 23, 42, 0.86)',
        pointerEvents: 'none',
      }}
    >
      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: '12vh',
          textAlign: 'center',
          color: '#fff',
          font: '600 40px/1.2 system-ui, sans-serif',
        }}
      >
        Which one do you mean? Look at it.
      </div>
      {v.items.map((it) => (
        <div
          key={it.id}
          data-testid={`gaze-ask-tile-${it.n}`}
          data-heat={it.heat.toFixed(1)}
          style={{
            position: 'absolute',
            left: it.big.x,
            top: it.big.y,
            width: it.big.w,
            height: it.big.h,
            boxSizing: 'border-box',
            borderRadius: 28,
            border: `6px solid ${it.heat >= 0.6 ? '#f59e0b' : 'var(--teal, #0d9488)'}`,
            background: `color-mix(in srgb, var(--teal, #0d9488) ${Math.round(it.heat * 45)}%, #ffffff)`,
            color: '#111',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 16,
            textAlign: 'center',
            padding: 16,
          }}
        >
          <span style={{ font: '800 96px/1 system-ui, sans-serif' }}>{it.n}</span>
          <span style={{ font: '600 40px/1.2 system-ui, sans-serif', overflowWrap: 'anywhere' }}>
            {it.label}
          </span>
        </div>
      ))}
    </div>
  );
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
  const [who, setWho] = useState(geometry.person);
  const [note, setNote] = useState('');
  const run = (k: 'calibrating' | 'testing') => setNote(startRun(k) ?? '');
  const b: React.CSSProperties = { margin: 2, padding: '4px 8px', cursor: 'pointer' };
  const geo = () => {
    geometry.screenCm = Number(cm) > 0 ? Number(cm) : geometry.screenCm;
    geometry.distanceCm = Number(dist) > 0 ? Number(dist) : geometry.distanceCm;
    geometry.person = safePerson(who);
    setWho(geometry.person);
  };
  const dims = `${window.innerWidth}x${window.innerHeight}`;
  return (
    <aside
      data-testid="gaze-panel"
      style={{
        position: 'fixed',
        left: 8,
        bottom: 8,
        zIndex: 950,
        background: '#fffe',
        color: '#111',
        border: '1px solid #888',
        borderRadius: 8,
        padding: 8,
        fontSize: 13,
        maxWidth: 360,
        fontFamily: 'system-ui, sans-serif',
      }}
    >
      <strong>Gaze</strong> · {s.status}
      {s.status === 'running' &&
        ` · face ${s.faceSeen ? 'seen' : 'not seen'} · ${s.hasModel ? 'calibrated' : 'not calibrated'}`}
      <button style={b} onClick={() => setOpen(!open)}>
        {open ? 'hide' : 'show'}
      </button>
      {(s.message || note) && <div role="status">{s.message || note}</div>}
      {open && (
        <div>
          <div>
            <button style={b} onClick={() => run('calibrating')}>
              Calibrate ({s.calibDots} dots)
            </button>
            <label style={{ marginRight: 6 }}>
              dots{' '}
              <select
                data-testid="gaze-dots"
                value={s.calibDots}
                onChange={(e) =>
                  gazeStore.set({ calibDots: Number(e.target.value) as 9 | 16 | 25 | 36 })
                }
              >
                {CALIB_SIZES.map((n) => (
                  <option key={n} value={n}>
                    {n} (about {Math.round(n * 2.3)} s)
                  </option>
                ))}
              </select>
            </label>
            <button style={b} onClick={() => run('testing')} disabled={!s.hasModel}>
              Accuracy test (9 dots, 3 s each)
            </button>
          </div>
          <EyeToggles />
          {s.modelInfo && (
            <div data-testid="gaze-model-info">
              Calibrated with {s.modelInfo.dots} dots: {s.modelInfo.kept} camera rows kept,{' '}
              {s.modelInfo.dropped} thrown away as outliers.
            </div>
          )}
          {s.cvError !== null && (
            <div>
              Calibration error on dots it did not see: about {(s.cvError * 100).toFixed(1)}% of the
              screen width (generated by leave-one-dot-out).
            </div>
          )}
          <div>
            screen width cm{' '}
            <input size={4} value={cm} onChange={(e) => setCm(e.target.value)} onBlur={geo} />{' '}
            distance cm{' '}
            <input size={4} value={dist} onChange={(e) => setDist(e.target.value)} onBlur={geo} />{' '}
            person{' '}
            <input
              size={4}
              value={who}
              onChange={(e) => setWho(e.target.value)}
              onBlur={geo}
              aria-label="participant code, not a name"
            />
          </div>
          <div>
            <label>
              <input
                type="checkbox"
                checked={s.correct}
                onChange={(e) => gazeStore.set({ correct: e.target.checked })}
              />{' '}
              distance correction
            </label>
            {s.ratio !== null && (
              <span data-testid="gaze-ratio">
                {' '}
                · distance now {Math.round(s.ratio * 100)}% of the calibration (
                {s.ratio < 0.95 ? 'closer' : s.ratio > 1.05 ? 'farther' : 'same'})
              </span>
            )}
          </div>
          {s.moved && (
            <div role="alert" data-testid="gaze-moved" style={{ color: '#9a3412' }}>
              You are far from where you calibrated, so the gaze is switched off for now. Sit as you
              did, or press Calibrate again.
            </div>
          )}
          {s.report && (
            <div data-testid="gaze-report">
              Test ({s.report.person}
              {s.report.dots ? `, calibrated with ${s.report.dots} dots` : ''}): {s.report.n}{' '}
              samples, mean error {s.report.meanPx.toFixed(0)} px, median{' '}
              {s.report.medianPx.toFixed(0)} px, about {s.report.meanDeg.toFixed(2)}° (screen{' '}
              {s.report.width}x{s.report.height}, {s.report.screenCm} cm wide, {s.report.distanceCm}{' '}
              cm away).
              {s.report.corrected && s.report.ratio !== null && (
                <>
                  {' '}
                  With the distance correction: mean {s.report.corrected.meanPx.toFixed(0)} px,
                  median {s.report.corrected.medianPx.toFixed(0)} px, about{' '}
                  {s.report.corrected.meanDeg.toFixed(2)}° (the distance during the test was{' '}
                  {Math.round(s.report.ratio * 100)}% of the calibration; the degrees assume the cm
                  above).
                </>
              )}
            </div>
          )}
          <div>
            <label>
              <input
                type="checkbox"
                checked={s.showHeat}
                onChange={(e) => gazeStore.set({ showHeat: e.target.checked })}
              />{' '}
              heatmap
            </label>{' '}
            <select
              value={String(s.heatScreen)}
              onChange={(e) =>
                gazeStore.set({
                  heatScreen: e.target.value === 'all' ? 'all' : Number(e.target.value),
                })
              }
            >
              <option value="all">all screens</option>
              {gazeStore.log.screens().map((n) => (
                <option key={n} value={n}>
                  screen {n}
                  {n === screen ? ' (now)' : ''}
                </option>
              ))}
            </select>{' '}
            {s.logSize} points
          </div>
          <div>
            <button style={b} onClick={() => saveHeat(s.heatScreen)}>
              Save heatmap PNG
            </button>
            <button
              style={b}
              onClick={() =>
                download(
                  `gaze-${s.heatScreen}-${dims}.csv`,
                  'text/csv',
                  gazeStore.log.toCsv(
                    s.heatScreen === 'all' ? null : s.heatScreen,
                    window.innerWidth,
                    window.innerHeight,
                  ),
                )
              }
            >
              Save points CSV
            </button>
            <button
              style={b}
              onClick={() => {
                gazeStore.log.clear();
                gazeStore.set({ logSize: 0 });
              }}
            >
              Clear points
            </button>
          </div>
          <div>
            <button
              style={b}
              onClick={() => download('gaze-calibration.csv', 'text/csv', calibCsv())}
            >
              Calibration CSV
            </button>
            <button
              style={b}
              onClick={() =>
                download(
                  `gaze-trials-${s.report?.person ?? geometry.person}.csv`,
                  'text/csv',
                  trialsCsv(),
                )
              }
            >
              Test CSV
            </button>
            <button style={b} onClick={forgetAttention}>
              Forget adaptive layout data
            </button>
          </div>
          <div style={{ opacity: 0.8 }}>
            Points stay in memory until you save them. Do not commit the files.
          </div>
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
  c.toBlob(
    (blob) =>
      blob &&
      download(
        `gaze-heatmap-${which}-${window.innerWidth}x${window.innerHeight}.png`,
        'image/png',
        blob,
      ),
  );
}

/**
 * Adaptive layout, the part that changes the screen: on the open screen the buttons the eyes rested on most in EARLIER visits
 * are marked (CSS makes them bigger; in unordered lists they go first). Switching the setting off forgets everything at once.
 */
export function GazeAdapt() {
  const { gazeAdapt } = useCtx();
  const screen = useScreenNumber();
  const was = useRef(gazeAdapt);
  useEffect(() => {
    if (was.current && !gazeAdapt) {
      forgetProfile();
      gazeStore.attention = emptyProfile();
      gazeStore.attentionAtStart = emptyProfile();
    }
    was.current = gazeAdapt;
    if (gazeAdapt) gazeStore.freezeFor(screen);
    if (!gazeAdapt) {
      setAdaptMarks([]);
      if (gazeStore.state.adapted) gazeStore.set({ adapted: 0 });
      if (gazeStore.state.shortcut) gazeStore.set({ shortcut: null });
      return;
    }
    // buttons appear a moment after the screen: mark them as they register
    const apply = () => {
      // the order and ring come from EARLIER visits (frozen at start, nothing is reordered while it is used); the size also
      // grows live with the resting time added up so far on this screen
      const scales = growScales(gazeStore.attention, screen);
      const marked = topTargets(gazeStore.attentionAtStart, screen);
      const looked = gazeStore.attention.screens[String(screen)] ?? {};
      // most looked at first: this is the order of the numbers on the "often" badges
      const ranking = [...new Set([...scales.keys(), ...marked])].sort(
        (a, b) => (looked[b] ?? 0) - (looked[a] ?? 0),
      );
      const n = setAdaptMarks(marked, scales, GROW.maxPx, GROW.minGap, ranking);
      if (gazeStore.state.adapted !== n) gazeStore.set({ adapted: n });
    };
    apply();
    const id = window.setInterval(apply, 400);
    return () => window.clearInterval(id);
  }, [gazeAdapt, screen]);
  useEffect(() => () => void setAdaptMarks([]), []);
  return null;
}

/** how close the resting on an empty place is to the shortcut (needs EMPTY.minMs and EMPTY.minShare): so a person can see it fill */
function EmptyProgress() {
  const screen = useScreenNumber();
  const { gazeAdapt } = useCtx();
  const [txt, setTxt] = useState('');
  useEffect(() => {
    const tick = () => {
      if (!gazeAdapt) return setTxt('adapt layout is off (comfort screen)');
      const b = emptyBest(gazeStore.attention, screen);
      setTxt(
        b
          ? `empty place: ${(b.ms / 1000).toFixed(1)} s of ${(EMPTY.minMs / 1000).toFixed(0)} s, ${Math.round(b.share * 100)}% of ${Math.round(EMPTY.minShare * 100)}% needed, at ${Math.round(b.x * 100)}% / ${Math.round(b.y * 100)}%`
          : 'empty place: nothing yet (look at a part of the screen with no button)',
      );
    };
    tick();
    const id = window.setInterval(tick, 700);
    return () => window.clearInterval(id);
  }, [screen, gazeAdapt]);
  return <>{txt}</>;
}

const CHIP_W = 280;
const CHIP_H = 104;

/**
 * Adaptive layout, empty places: when the eyes rested a lot on a part of this screen where there is no button (frozen from the
 * earlier visits), the button looked at most on this screen is also shown there as a big shortcut. It is a normal point-and-hold
 * target with the same action. The note (AdaptNote) says why it is there and is the way back.
 */
export function GazeShortcut() {
  const { gazeAdapt } = useCtx();
  const screen = useScreenNumber();
  const [chip, setChip] = useState<{
    x: number;
    y: number;
    label: string;
    event: Ev;
  } | null>(null);
  useEffect(() => {
    setChip(null);
    if (!gazeAdapt) return;
    let done = false;
    const find = () => {
      if (done) return;
      // where the eyes rest on an empty place, or - when one button gets most of the looking - the empty place they rest on most
      // anyway (and, with none yet, the free corner at the bottom right)
      const heavy = heavyButton(gazeStore.attention, screen);
      const hot =
        emptyHotspot(gazeStore.attention, screen) ??
        (heavy ? (emptyBest(gazeStore.attention, screen) ?? { x: 0.88, y: 0.88 }) : null);
      if (!hot) return;
      const looked = gazeStore.attention.screens[String(screen)] ?? {};
      const targets = getTargets().filter(
        (g) => g.event.type !== 'GAZE_ADAPT_OFF' && (looked[targetKey(g.event)] ?? 0) > 0,
      );
      if (targets.length === 0) return;
      const best = targets.sort(
        (a, b) => (looked[targetKey(b.event)] ?? 0) - (looked[targetKey(a.event)] ?? 0),
      )[0]!;
      const W = window.innerWidth;
      const H = window.innerHeight;
      const note = { x: W - 16 - Math.min(420, 0.6 * W), y: 76, w: Math.min(420, 0.6 * W), h: 80 };
      const at = placeChip(
        { x: hot.x * W, y: hot.y * H },
        { w: CHIP_W, h: CHIP_H },
        { w: W, h: H },
        [...getTargets().map((g) => g.rect), note],
      );
      if (!at) return;
      done = true; // placed once for this visit of the screen: it does not wander
      setChip({ x: at.x, y: at.y, label: targetTitle(best.id), event: best.event });
    };
    find();
    const id = window.setInterval(find, 500);
    return () => {
      done = true;
      window.clearInterval(id);
    };
  }, [gazeAdapt, screen]);
  useEffect(() => {
    const want = chip
      ? {
          label: chip.label,
          x: (chip.x + CHIP_W / 2) / window.innerWidth,
          y: (chip.y + CHIP_H / 2) / window.innerHeight,
        }
      : null;
    if (JSON.stringify(gazeStore.state.shortcut) !== JSON.stringify(want))
      gazeStore.set({ shortcut: want });
  }, [chip]);
  useEffect(() => () => void gazeStore.set({ shortcut: null }), []);
  if (!chip) return null;
  return <ShortcutChip key={`${screen}-${JSON.stringify(chip.event)}`} {...chip} />;
}

function ShortcutChip({ x, y, label, event }: { x: number; y: number; label: string; event: Ev }) {
  const ref = useDwellTarget(event);
  return (
    <div
      ref={(el) => {
        ref(el);
        if (el) el.dataset.shortcut = 'true';
      }}
      data-testid="gaze-shortcut"
      style={{
        position: 'fixed',
        left: x,
        top: y,
        width: CHIP_W,
        height: CHIP_H,
        boxSizing: 'border-box',
        zIndex: 870,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 4,
        background: 'var(--surface, #fff)',
        color: 'var(--ink, #111)',
        border: '4px solid var(--teal, #0d9488)',
        borderRadius: 24,
        boxShadow: '0 8px 28px rgba(15, 23, 42, 0.22)',
        animation: 'shortcut-in 0.5s ease-out, shortcut-ring 1.4s ease-out 0.5s 2',
        textAlign: 'center',
        padding: '8px 14px',
      }}
    >
      <span
        style={{
          font: '700 13px/1 system-ui, sans-serif',
          letterSpacing: 1.2,
          color: 'var(--teal-dark, #0f766e)',
        }}
      >
        SHORTCUT HERE
      </span>
      <span style={{ font: '700 28px/1.1 system-ui, sans-serif', overflowWrap: 'anywhere' }}>
        {label}
      </span>
    </div>
  );
}

/**
 * A small "looked at often" badge on every button the eyes keep resting on (the ones that grow or got the ring). It sits inside the
 * button's top-right corner on its own fixed layer, so it moves nothing and takes no click. Appears live, like the growth.
 */
export function OftenMarks() {
  const { gazeAdapt } = useCtx();
  const [marks, setMarks] = useState<Array<{ id: string; rank: number; x: number; y: number }>>([]);
  useEffect(() => {
    if (!gazeAdapt) {
      setMarks([]);
      return;
    }
    const tick = () => {
      const next: Array<{ id: string; rank: number; x: number; y: number }> = [];
      document.querySelectorAll<HTMLElement>('[data-dwell][data-often]').forEach((el, i) => {
        if (el.dataset.shortcut) return;
        const rank = Number(el.dataset.often) || 99;
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) return;
        // the unscaled box: a grown button keeps the badge on its own corner
        const w = el.offsetWidth || r.width;
        const cx = r.left + r.width / 2;
        next.push({ id: `${i}`, rank, x: Math.round(cx + w / 2 - 8), y: Math.round(r.top + 8) });
      });
      // the one the eyes rested on most comes first
      next.sort((a, b) => a.rank - b.rank);
      setMarks((old) => (JSON.stringify(old) === JSON.stringify(next) ? old : next));
    };
    tick();
    const id = window.setInterval(tick, 400);
    return () => window.clearInterval(id);
  }, [gazeAdapt]);
  if (!gazeAdapt || marks.length === 0) return null;
  return (
    <div
      aria-hidden="true"
      data-testid="gaze-often"
      style={{ position: 'fixed', inset: 0, zIndex: 860, pointerEvents: 'none' }}
    >
      {marks.map((m) => (
        <span
          key={m.id}
          data-testid="gaze-often-mark"
          style={{
            position: 'absolute',
            left: m.x,
            top: m.y,
            transform: 'translateX(-100%)',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            background: 'var(--teal, #0d9488)',
            color: '#fff',
            borderRadius: 999,
            padding: '3px 9px 3px 7px',
            font: '700 12px/1.2 system-ui, sans-serif',
            letterSpacing: 0.3,
            boxShadow: '0 1px 4px rgba(0,0,0,.25)',
          }}
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="#fff"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z" />
            <circle cx="12" cy="12" r="3" />
          </svg>
          #{m.rank} often
        </span>
      ))}
    </div>
  );
}

/** Says that the screen was changed for this person, and is itself the way back (point and hold = switch it off). */
export function AdaptNote() {
  const n = useGaze((s) => s.adapted);
  const shortcut = useGaze((s) => s.shortcut);
  const ref = useDwellTarget(n > 0 || shortcut ? { type: 'GAZE_ADAPT_OFF' } : null);
  if (n === 0 && !shortcut) return null;
  return (
    <div
      ref={ref}
      role="status"
      data-testid="gaze-adapt-note"
      style={{
        position: 'fixed',
        top: 76, // under the header, so the step bar and the status chips stay readable
        right: 16,
        zIndex: 900,
        maxWidth: 'min(420px, 60vw)',
        background: 'var(--surface, #fff)',
        color: 'var(--ink, #111)',
        border: '2px solid var(--teal, #0d9488)',
        borderRadius: 12,
        padding: '8px 12px',
        fontSize: 15,
        lineHeight: 1.3,
      }}
    >
      {n === 0
        ? 'A shortcut was added where your eyes rest most.'
        : `${n === 1 ? 'One button is' : `${n} buttons are`} bigger because your eyes rested there.${shortcut ? ' A shortcut was added where your eyes rest most.' : ''}`}{' '}
      Point and hold here to switch this off.
    </div>
  );
}

/** The live highlight: a soft spot that appears on the part looked at most, and goes by itself. Never takes a click. */
export function GazeSpot() {
  const spot = useGaze((s) => s.spot);
  if (!spot) return null;
  const size = 220;
  return (
    <div
      role="status"
      data-testid="gaze-spot"
      style={{
        position: 'fixed',
        left: `calc(${spot.x * 100}% - ${size / 2}px)`,
        top: `calc(${spot.y * 100}% - ${size / 2}px)`,
        width: size,
        height: size,
        borderRadius: '50%',
        pointerEvents: 'none',
        zIndex: 850,
        background:
          'radial-gradient(circle, rgba(245,158,11,0.35) 0%, rgba(245,158,11,0.18) 45%, rgba(245,158,11,0) 70%)',
        animation: 'gaze-pop 0.35s ease-out',
      }}
    >
      <span
        style={{
          position: 'absolute',
          left: '50%',
          bottom: -4,
          transform: 'translateX(-50%)',
          whiteSpace: 'nowrap',
          background: 'var(--surface, #fff)',
          color: 'var(--ink, #111)',
          border: '2px solid #f59e0b',
          borderRadius: 999,
          padding: '2px 10px',
          fontSize: 14,
        }}
      >
        You look here most
      </span>
    </div>
  );
}

/** facilitator helper: drop what the adaptive layout remembered (also what switching the setting off does) */
export function forgetAttention(): void {
  forgetProfile();
  gazeStore.attention = emptyProfile();
  gazeStore.attentionAtStart = emptyProfile();
  gazeStore.frozenFor = null;
  setAdaptMarks([]);
  gazeStore.set({ adapted: 0, shortcut: null });
}

/** The eye dot: where the eyes are estimated to be (setting "Eye dot", on by default once calibrated). With the eye pointer on,
 * a ring around it fills while a button is being chosen. Never takes a click. */
export function GazeCursor() {
  const { gazeCursor, gazePointer } = useCtx();
  const point = useGaze((s) => s.point);
  const hold = useGaze((s) => s.eyeHold);
  const moved = useGaze((s) => s.moved);
  if (!gazeCursor || !point || moved) return null;
  const size = 34;
  return (
    <div
      aria-hidden="true"
      data-testid="gaze-cursor"
      style={{
        position: 'fixed',
        left: `calc(${Math.min(1, Math.max(0, point.x)) * 100}% - ${size / 2}px)`,
        top: `calc(${Math.min(1, Math.max(0, point.y)) * 100}% - ${size / 2}px)`,
        width: size,
        height: size,
        borderRadius: '50%',
        pointerEvents: 'none',
        zIndex: 960,
        background:
          gazePointer && hold > 0
            ? `conic-gradient(var(--focus, #2563eb) ${hold * 360}deg, rgba(37,99,235,0.15) 0deg)`
            : 'rgba(37,99,235,0.15)',
        border: '2px solid var(--focus, #2563eb)',
        boxShadow: '0 0 0 2px rgba(255,255,255,0.8)',
      }}
    >
      <span
        style={{
          position: 'absolute',
          left: '50%',
          top: '50%',
          width: 8,
          height: 8,
          margin: -4,
          borderRadius: '50%',
          background: 'var(--focus, #2563eb)',
        }}
      />
    </div>
  );
}

/** the eye settings as tick boxes in the facilitator panel: they work on every screen, from the first one */
function EyeToggles() {
  const c = useCtx();
  const s = useGaze((x) => x);

  const send = useSend();
  const rows: {
    key: 'gazeCursor' | 'gazePointer' | 'gazeHints' | 'gazeAway' | 'gazeHighlight' | 'gazeAdapt';
    label: string;
  }[] = [
    { key: 'gazeCursor', label: 'eye dot' },
    { key: 'gazePointer', label: 'eye pointer (choose by looking)' },
    { key: 'gazeHints', label: 'outline' },
    { key: 'gazeAway', label: 'still there?' },
    { key: 'gazeHighlight', label: 'where I look' },
    { key: 'gazeAdapt', label: 'adapt layout' },
  ];
  return (
    <div data-testid="gaze-toggles">
      {rows.map((r) => (
        <label key={r.key} style={{ marginRight: 8, whiteSpace: 'nowrap' }}>
          <input
            type="checkbox"
            checked={c[r.key]}
            onChange={(e) => send({ type: 'CHOOSE_GAZE', [r.key]: e.target.checked })}
          />{' '}
          {r.label}
        </label>
      ))}
      <label style={{ marginRight: 8, whiteSpace: 'nowrap' }}>
        <input
          type="checkbox"
          checked={s.smart}
          onChange={(e) => gazeStore.set({ smart: e.target.checked })}
        />{' '}
        smart choosing (evidence over time)
      </label>
      <label style={{ marginRight: 8, whiteSpace: 'nowrap' }}>
        <input
          type="checkbox"
          checked={s.learn}
          onChange={(e) => gazeStore.set({ learn: e.target.checked })}
        />{' '}
        learn from my hand
      </label>
      <div data-testid="gaze-drift">
        offset learned from the hand: {s.drift.dx} px across, {s.drift.dy} px down ({s.drift.n} hand
        moments)
      </div>
      <label style={{ marginRight: 8, whiteSpace: 'nowrap' }}>
        <input
          type="checkbox"
          data-testid="gaze-ask"
          checked={s.ask}
          onChange={(e) => gazeStore.set({ ask: e.target.checked, zoom: null })}
        />{' '}
        ask when unsure (big choices; needs the eye pointer)
      </label>
      <div data-testid="gaze-empty-info">
        <EmptyProgress />
      </div>
      <div data-testid="gaze-adapt-info">
        adapt layout: {s.adapted} buttons bigger now
        {s.shortcut
          ? `, shortcut "${s.shortcut.label}" at ${Math.round(s.shortcut.x * 100)}% / ${Math.round(s.shortcut.y * 100)}% of the screen`
          : ', no shortcut'}
      </div>
      <div data-testid="gaze-ask-stats">
        asked {s.askStats.opened} times: picked {s.askStats.picked}, timed out {s.askStats.timeout},
        looked away {s.askStats.away}, cancelled {s.askStats.cancel}
      </div>
      <label style={{ marginRight: 8, whiteSpace: 'nowrap' }}>
        <input
          type="checkbox"
          data-testid="gaze-marks"
          checked={s.marks}
          onChange={(e) => gazeStore.set({ marks: e.target.checked, spot: null })}
        />{' '}
        show my marks live (also on empty places)
      </label>
    </div>
  );
}
