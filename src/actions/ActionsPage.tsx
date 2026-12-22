import { useCallback, useEffect, useRef, useState } from 'react';
import { CameraView } from '../ui/CameraView';
import { useVision, visionStore } from '../vision/store';
import { download } from '../study/download';
import {
  ACTIONS as BODY,
  ADVICE,
  FreeWatch,
  Guide,
  LETTERS,
  actionsFile,
  classify,
  leaveOnePersonOut,
  parseActionsFile,
  plausible,
  recognizerOf,
  type Action,
  type Phase,
} from './guide';
import { LETTERS_KEY, loadPeople, savePeople, type People } from './storage';
import styles from './ActionsPage.module.css';

/**
 * `/?actions=1` (researcher tool; the buttons are for the mouse, the movements for the hand): 1. records 5 repeats of each
 * body action with live guidance, 2. compares the people, 3. runs the live test (10 tries per action, 60 s of sitting).
 * `&letters=1`: the same for the letters J and Z, which are drawn in the air.
 * The recordings are movement data of a person: they stay in this browser and in the downloaded files, never in git.
 */
const LETTER_SET = new URLSearchParams(window.location.search).get('letters') === '1';
const ACTIONS: readonly Action[] = LETTER_SET ? LETTERS : BODY;
const STORE = LETTER_SET ? LETTERS_KEY : undefined;
const FILE = LETTER_SET ? 'letters' : 'actions';
const TITLE = LETTER_SET ? 'Moving letters J and Z' : 'Body actions';
const TAKES = 5;
const TRIES = 10;
const SIT_MS = 60_000;

const INFO: Record<Action, { name: string; start: string; move: string; go: string }> = {
  wave: {
    name: 'Wave',
    start: 'Hand beside your shoulder, palm to the camera',
    move: 'Move it left and right 2 or 3 times, then stop',
    go: 'WAVE!',
  },
  hand_on_chest: {
    name: 'Hand on chest',
    start: 'Hand beside your shoulder, palm to the camera',
    move: 'Bring it to your chest, then stop',
    go: 'TO YOUR CHEST!',
  },
  raise_hand: {
    name: 'Raise hand',
    start: 'Hand in front of your chest',
    move: 'Raise it above your head, still in the picture, then stop',
    go: 'RAISE IT!',
  },
  J: {
    name: 'Letter J',
    start: 'Only the little finger up, palm to the camera',
    move: 'Draw a J: down, then a hook to the side, then stop',
    go: 'DRAW J!',
  },
  Z: {
    name: 'Letter Z',
    start: 'Only the first finger up, palm to the camera',
    move: 'Draw a Z: across, slanted down, across, then stop',
    go: 'DRAW Z!',
  },
};

type Tally = Record<Action, { hits: number; tries: number; seen: string[] }>;
const emptyTally = () =>
  Object.fromEntries(ACTIONS.map((a) => [a, { hits: 0, tries: 0, seen: [] }])) as unknown as Tally;

type Job = { kind: 'record' | 'test'; action: Action } | { kind: 'sit'; until: number } | null;

let audio: AudioContext | null = null;
/** short tones, because the person looks at their hand and not at the text */
function beep(hz: number, ms = 130): void {
  try {
    audio ??= new AudioContext();
    const o = audio.createOscillator();
    const g = audio.createGain();
    g.gain.value = 0.08;
    o.frequency.value = hz;
    o.connect(g).connect(audio.destination);
    o.start();
    o.stop(audio.currentTime + ms / 1000);
  } catch {
    /* no sound: the text says the same */
  }
}

export function ActionsPage() {
  const status = useVision((s) => s.status);
  const message = useVision((s) => s.message);
  const [person, setPerson] = useState('mohamed');
  const [people, setPeople] = useState<People>(() => loadPeople(STORE));
  const [job, setJob] = useState<Job>(null);
  const [phase, setPhase] = useState<Phase>({ kind: 'show' });
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [tally, setTally] = useState<Tally>(emptyTally);
  const [sit, setSit] = useState<{ done: boolean; seen: string[] } | null>(null);
  const [left, setLeft] = useState(0);
  const [fileNote, setFileNote] = useState('');
  const mine = people[person] ?? [];
  const count = (a: Action) => mine.filter((t) => t.label === a).length;
  const all = Object.values(people).flat();

  const save = useCallback((next: People) => {
    setPeople(next);
    if (!savePeople(next, STORE))
      setFileNote('This browser cannot keep the recordings: download the file before you leave.');
  }, []);

  const live = useRef({ job, people, person, tally });
  live.current = { job, people, person, tally };

  useEffect(() => {
    if (!job) return;
    const guide = new Guide();
    const watch = new FreeWatch();
    const rec = recognizerOf(Object.values(live.current.people).flat());
    let lastT = -1;
    let finished = false;
    setPhase(guide.phase);
    const stop = () => {
      finished = true;
      setJob(null);
    };
    return visionStore.subscribe(() => {
      const f = visionStore.state.frame;
      if (finished || !f || f.t === lastT) return;
      lastT = f.t;
      if (job.kind === 'sit') {
        const remain = job.until - Date.now();
        setLeft(Math.max(0, Math.ceil(remain / 1000)));
        const m = watch.step(f);
        const c = m && rec ? classify(rec, m) : null;
        if (c?.accepted) {
          const text = `${INFO[c.accepted].name} ${c.score.toFixed(2)}`;
          setSit((s) => ({ done: false, seen: [...(s?.seen ?? []), text] }));
        }
        if (remain <= 0) {
          setSit((s) => ({ done: true, seen: s?.seen ?? [] }));
          beep(660, 400);
          stop();
        }
        return;
      }
      const e = guide.step(f);
      setPhase(guide.phase);
      if (!e) return;
      if (e.type === 'go') {
        setNote(null);
        return beep(880);
      }
      const { action } = job;
      if (job.kind === 'record') {
        const problem = e.type === 'problem' ? e.problem : plausible(action, e.path, e.palm);
        if (e.type === 'problem' || problem) {
          beep(220, 250);
          return setNote({ ok: false, text: `Not saved. ${ADVICE[problem!]}` });
        }
        const { people: ps, person: who } = live.current;
        const next = [...(ps[who] ?? []), { label: action, points: e.points }];
        save({ ...ps, [who]: next });
        const n = next.filter((t) => t.label === action).length;
        beep(1320);
        setNote({ ok: true, text: `Saved ${n} of ${TAKES}` });
        if (n >= TAKES) stop();
        return;
      }
      // live test: a movement that is not accepted is a miss; no movement at all is not a try
      if (e.type === 'problem' && e.problem === 'nothing')
        return setNote({ ok: false, text: ADVICE.nothing });
      const c = e.type === 'movement' && rec ? classify(rec, e.points) : null;
      const hit = c?.accepted === action;
      const seen = c?.accepted
        ? INFO[c.accepted].name
        : e.type === 'problem'
          ? `not judged (${e.problem})`
          : 'unknown';
      const old = live.current.tally[action];
      const now = {
        hits: old.hits + (hit ? 1 : 0),
        tries: old.tries + 1,
        seen: [...old.seen, seen],
      };
      setTally({ ...live.current.tally, [action]: now });
      beep(hit ? 1320 : 220, hit ? 130 : 250);
      setNote({
        ok: hit,
        text: `${hit ? 'Correct' : `Wrong: ${seen}`}. ${now.hits} of ${now.tries}`,
      });
      if (now.tries >= TRIES) stop();
    });
  }, [job, save]);

  const start = (j: Job) => {
    beep(660, 60); // also unlocks sound, which browsers allow only after a click
    setNote(null);
    setJob(j);
  };
  const dropTakes = (a: Action) => save({ ...people, [person]: mine.filter((t) => t.label !== a) });
  const loadFile = async (file: File) => {
    try {
      const takes = parseActionsFile(JSON.parse(await file.text()), ACTIONS);
      const name = file.name.replace(/(_actions|_letters)?( ?\(\d+\))?\.json$/i, '') || 'person';
      save({ ...people, [name]: takes });
      setFileNote(`Loaded ${takes.length} takes of ${name}.`);
    } catch (err) {
      setFileNote(`Not loaded: ${(err as Error).message}`);
    }
  };

  const table = leaveOnePersonOut(people, ACTIONS);
  const ready = status === 'running';
  const results = () => {
    const lines = [`${TITLE}, ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`, ''];
    lines.push(
      `Recordings: ${Object.entries(people)
        .map(([n, t]) => `${n} ${t.length}`)
        .join(', ')}`,
      '',
    );
    if (table) {
      lines.push(
        `Leave-one-person-out, ${table.people} people, ${table.tested} movements (counts):`,
        `true \\ predicted: ${ACTIONS.join(', ')}, none`,
        ...ACTIONS.map(
          (a) =>
            `${a}: ${[...ACTIONS, 'none' as const].map((b) => table.counts[a]?.[b]).join(', ')}`,
        ),
        `below the live threshold (0.6): ${table.weak}`,
        '',
      );
    }
    lines.push(`Live test by ${person}, templates of: ${Object.keys(people).join(', ')}`);
    for (const a of ACTIONS)
      lines.push(`${a}: ${tally[a].hits} of ${tally[a].tries} (${tally[a].seen.join(', ')})`);
    lines.push(
      sit?.done
        ? `False triggers in 60 s of sitting: ${sit.seen.length} ${sit.seen.join(', ')}`
        : 'False triggers in 60 s of sitting: not measured',
    );
    download(
      `${person}_${LETTER_SET ? 'letters_' : ''}results.txt`,
      lines.join('\n'),
      'text/plain',
    );
  };

  const guided = job && job.kind !== 'sit' ? job : null;
  const big = !guided
    ? ''
    : phase.kind === 'show'
      ? 'Show your hand'
      : phase.kind === 'hold'
        ? 'Hold still...'
        : phase.kind === 'go'
          ? phase.moving
            ? '...and stop'
            : INFO[guided.action].go
          : 'Lower your hand';
  const small = !guided
    ? ''
    : phase.kind === 'show' || phase.kind === 'hold'
      ? INFO[guided.action].start
      : phase.kind === 'go'
        ? INFO[guided.action].move
        : 'Take it out of the picture, then show it again';

  return (
    <main className={styles.page}>
      <h1 className={styles.h1}>{TITLE}: record and test</h1>
      <div className={styles.body}>
        <div className={styles.left}>
          <div className={styles.cam}>
            <CameraView label="Camera" hideChip />
            {guided && (
              <div
                className={`${styles.guide} ${styles[phase.kind]}`}
                role="status"
                data-testid="guide"
              >
                <strong>{big}</strong>
                <span>{small}</span>
                {phase.kind === 'hold' && (
                  <i className={styles.bar} style={{ width: `${phase.progress * 100}%` }} />
                )}
              </div>
            )}
            {job?.kind === 'sit' && (
              <div className={`${styles.guide} ${styles.hold}`} role="status">
                <strong>Sit normally: {left} s</strong>
                <span>
                  Talk, move, touch your face.{' '}
                  {LETTER_SET ? 'Do not draw J or Z.' : 'Do not do the three actions.'}
                </span>
              </div>
            )}
          </div>
          <p
            className={`${styles.note} ${note ? (note.ok ? styles.good : styles.bad) : ''}`}
            data-testid="note"
            role="status"
          >
            {!ready
              ? `Camera: ${status}. ${message}`
              : (note?.text ??
                (job
                  ? 'High beep = go or saved. Low beep = try again.'
                  : 'Sit about 1 metre away, light in front of you, only one hand in the picture.'))}
          </p>
        </div>

        <div className={styles.side}>
          <section className={styles.card}>
            <h2>1. Record</h2>
            <label>
              Person{' '}
              <input
                value={person}
                disabled={!!job}
                onChange={(e) => setPerson(e.target.value.replace(/[^A-Za-z0-9-]/g, ''))}
              />
            </label>
            {ACTIONS.map((a) => (
              <div key={a} className={styles.row} data-testid={`rec-${a}`}>
                <span className={styles.name}>{INFO[a].name}</span>
                <span aria-label={`${count(a)} of ${TAKES}`}>
                  {'●'.repeat(Math.min(TAKES, count(a)))}
                  {'○'.repeat(Math.max(0, TAKES - count(a)))}
                </span>
                {count(a) < TAKES ? (
                  <button
                    disabled={!ready || !!job || !person}
                    onClick={() => start({ kind: 'record', action: a })}
                  >
                    Start
                  </button>
                ) : (
                  <button disabled={!!job} onClick={() => dropTakes(a)}>
                    Redo
                  </button>
                )}
              </div>
            ))}
            <div className={styles.row}>
              <button
                disabled={!mine.length || !!job}
                onClick={() =>
                  download(
                    `${person}_${FILE}.json`,
                    JSON.stringify(actionsFile(mine, visionStore.state.source === 'mock')),
                    'application/json',
                  )
                }
              >
                Download {person}_{FILE}.json
              </button>
              {job && <button onClick={() => setJob(null)}>Stop</button>}
            </div>
            <label>
              Load another person{' '}
              <input
                type="file"
                accept=".json"
                disabled={!!job}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void loadFile(f);
                }}
              />
            </label>
            {fileNote && <p>{fileNote}</p>}
          </section>

          <section className={styles.card}>
            <h2>2. Compare people</h2>
            {table ? (
              <>
                <table data-testid="confusion">
                  <thead>
                    <tr>
                      <th>done \ recognised</th>
                      {ACTIONS.map((a) => (
                        <th key={a}>{INFO[a].name}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {ACTIONS.map((a) => (
                      <tr key={a}>
                        <th>{INFO[a].name}</th>
                        {ACTIONS.map((b) => (
                          <td key={b} className={a === b ? styles.diag : ''}>
                            {table.counts[a]?.[b]}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p>
                  {table.people} people, {table.tested} movements. Each person is tested with the
                  recordings of the others. Too weak to count live: {table.weak}.
                </p>
              </>
            ) : (
              <p>Needs recordings of 2 people. Change the name above for the second person.</p>
            )}
          </section>

          <section className={styles.card}>
            <h2>3. Live test ({TRIES} tries each)</h2>
            {ACTIONS.map((a) => (
              <div key={a} className={styles.row} data-testid={`test-${a}`}>
                <span className={styles.name}>{INFO[a].name}</span>
                <span>
                  {tally[a].hits} of {tally[a].tries}
                </span>
                <button
                  disabled={
                    !ready || !!job || !ACTIONS.every((x) => all.some((t) => t.label === x))
                  }
                  onClick={() => {
                    if (tally[a].tries >= TRIES)
                      setTally({ ...tally, [a]: { hits: 0, tries: 0, seen: [] } });
                    start({ kind: 'test', action: a });
                  }}
                >
                  {tally[a].tries >= TRIES ? 'Again' : 'Start'}
                </button>
              </div>
            ))}
            <div className={styles.row}>
              <span className={styles.name}>Sit for 60 s</span>
              <span>{sit ? `${sit.seen.length} false` : '-'}</span>
              <button
                disabled={!ready || !!job || !all.length}
                onClick={() => {
                  setSit({ done: false, seen: [] });
                  start({ kind: 'sit', until: Date.now() + SIT_MS });
                }}
              >
                Start
              </button>
            </div>
            <button disabled={!!job} onClick={results}>
              Download results
            </button>
          </section>
        </div>
      </div>
    </main>
  );
}
