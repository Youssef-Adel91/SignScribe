import { useEffect, useRef, useState } from 'react';
import { useScreenNumber } from '../state/MachineProvider';
import {
  TrackRecorder,
  subscribeCardTracks,
  type CardTrackFile,
  type CardTrackView,
} from '../cards/trackFeed';
import { useVision } from '../vision/store';
import styles from './CardTracksDebug.module.css';

/** ?tracks=1 (with ?dev=1) shows the panel. Opt-in, so the automated checks (which all use ?dev=1) never pay for its
 * second video and its redraws. */
export const TRACKS_PANEL = new URLSearchParams(window.location.search).get('tracks') === '1';

/** checks C-7 and C-8 (PERSON_C): how many different track ids appeared since "Reset count" */
export function countIds(seen: Set<number>, tracks: readonly CardTrackView[]): Set<number> {
  let next = seen;
  for (const tr of tracks)
    if (!next.has(tr.id)) {
      if (next === seen) next = new Set(seen);
      next.add(tr.id);
    }
  return next;
}

function download(file: CardTrackFile): void {
  const blob = new Blob([JSON.stringify(file, null, 1) + '\n'], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  const stamp = file.recordedAt.replace(/[:.]/g, '-');
  a.download = `signscribe-card-track-${file.label || 'track'}-${stamp}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/**
 * Developer panel for the card tracker (only with ?dev=1&tracks=1, on screen 10): the camera picture with every confirmed
 * track's box, id, class and score; a count of the different ids seen (check C-7: a card moved for 20 s with a hand
 * passing over it should keep ONE id); and the card-track recorder for Person E (check C-8): the box centres and
 * times of one card, saved as a JSON file. No picture is saved.
 */
export function CardTracksDebug() {
  const screen = useScreenNumber();
  const stream = useVision((s) => s.stream);
  const size = useVision((s) => s.video);
  const [open, setOpen] = useState(true);
  const [tracks, setTracks] = useState<readonly CardTrackView[]>([]);
  const [ids, setIds] = useState<Set<number>>(new Set());
  const [label, setLabel] = useState('swipe');
  const [rec, setRec] = useState<{ on: boolean; points: number; last: CardTrackFile | null }>({
    on: false,
    points: 0,
    last: null,
  });
  const recorder = useRef(new TrackRecorder(5000));
  const labelRef = useRef(label);
  labelRef.current = label;
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(
    () =>
      subscribeCardTracks((list, t) => {
        setTracks(list);
        setIds((s) => countIds(s, list));
        const r = recorder.current;
        if (!r.recording) return;
        const done = r.push(list, t, labelRef.current);
        setRec((p) => ({ on: r.recording, points: r.pointCount, last: done ?? p.last }));
      }),
    [],
  );
  useEffect(() => {
    if (videoRef.current && stream && videoRef.current.srcObject !== stream)
      videoRef.current.srcObject = stream;
  }, [stream, open, screen]);

  if (screen !== 10) return null;
  if (!open)
    return (
      <button type="button" className={styles.reopen} onClick={() => setOpen(true)}>
        Card tracks
      </button>
    );
  const start = () => {
    recorder.current.start(performance.now());
    setRec({ on: true, points: 0, last: null });
  };
  const stop = () => {
    const f = recorder.current.stop(labelRef.current);
    setRec({ on: false, points: 0, last: f });
  };
  return (
    <aside className={styles.panel} aria-label="Card tracks debug" data-testid="card-tracks-debug">
      <header>
        <strong>Card tracks</strong>
        <span>{tracks.length} now</span>
        <button type="button" onClick={() => setOpen(false)} aria-label="Hide card tracks">
          ×
        </button>
      </header>
      <div
        className={styles.view}
        style={size.w && size.h ? { aspectRatio: `${size.w} / ${size.h}` } : undefined}
      >
        {stream && <video ref={videoRef} autoPlay muted playsInline />}
        {tracks.map((tr) => (
          <div
            key={tr.id}
            className={styles.box}
            data-testid="card-track-box"
            style={{
              // mirrored like the video
              left: `${(1 - (tr.box.x + tr.box.w)) * 100}%`,
              top: `${tr.box.y * 100}%`,
              width: `${tr.box.w * 100}%`,
              height: `${tr.box.h * 100}%`,
            }}
          >
            <span className={styles.label}>
              #{tr.id} {tr.word ?? `class ${tr.classId}`} {Math.round(tr.score * 100)}%
            </span>
          </div>
        ))}
      </div>
      <div className={styles.row}>
        <span data-testid="card-track-ids">
          different ids since reset: <strong>{ids.size}</strong>
        </span>
        <button type="button" onClick={() => setIds(new Set())}>
          Reset count
        </button>
      </div>
      <div className={styles.row}>
        <label>
          label <input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={40} />
        </label>
        {rec.on ? (
          <button type="button" onClick={stop}>
            Stop ({rec.points} points)
          </button>
        ) : (
          <button type="button" onClick={start}>
            Record track (5 s)
          </button>
        )}
        <button type="button" disabled={!rec.last} onClick={() => rec.last && download(rec.last)}>
          Save JSON
        </button>
      </div>
      {rec.last && (
        <p className={styles.note}>
          Last: #{rec.last.trackId} {rec.last.word}, {rec.last.points.length} points,{' '}
          {rec.last.points[rec.last.points.length - 1].t} ms, gaps {rec.last.gaps} ms
        </p>
      )}
      <ul className={styles.list}>
        {tracks.map((tr) => (
          <li key={tr.id}>
            #{tr.id} {tr.word} score {tr.score.toFixed(2)} votes {Math.round(tr.share * 100)}% speed{' '}
            {tr.speed.toFixed(2)}
          </li>
        ))}
      </ul>
      <p className={styles.note}>
        Track files hold box centres and times only. They stay on the team drive (not in git).
      </p>
    </aside>
  );
}
