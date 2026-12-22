import { useEffect, useRef, useState } from 'react';
import { alphabetOfSetting } from '../config/alphabet';
import { useCtx, useScreenNumber, useSend } from '../state/MachineProvider';
import { modeLabel, TASK_SETS, isSuccess, type Task } from './design';
import { TASKS_PER_BLOCK } from './flow';
import {
  comparisonCsv,
  profileCsv,
  scoresCsv,
  sessionCsv,
  summarize,
  surveyCsv,
  trialsCsv,
  type StudyData,
} from './log';
import { download } from './download';
import { KeyboardTask } from './KeyboardTask';
import { ComparisonForm, SurveyForm } from './SurveyForm';
import { useStudy } from './StudyProvider';
import { NO_CAMERA_STATS, useCameraStats, useTrialRecorder } from './useTrialRecorder';
import { ProfileForm } from './ProfileForm';
import type { SessionMeta } from './profile';
import { useCtx as useSettings } from '../state/MachineProvider';
import { Outside } from '../ui/Overlay';
import { SECOND, setChooser, setFaceNeeded } from './technique';
import { gazeStore, useGaze } from '../gaze/store';
import { startRun } from '../gaze/session';
import styles from './Study.module.css';

const fmtMs = (ms: number | null) => (ms === null ? 'n/a' : `${(ms / 1000).toFixed(1)} s`);
const fmt = (x: number | null, d = 2) => (x === null ? 'n/a' : x.toFixed(d));

function Exports({ data }: { data: StudyData }) {
  const stamp = new Date().toISOString().slice(0, 10);
  return (
    <p>
      <button
        type="button"
        onClick={() => download(`signscribe-trials-${stamp}.csv`, trialsCsv(data))}
      >
        Trials CSV
      </button>
      <button
        type="button"
        onClick={() => download(`signscribe-survey-${stamp}.csv`, surveyCsv(data))}
      >
        Survey CSV
      </button>
      <button
        type="button"
        onClick={() => download(`signscribe-comparison-${stamp}.csv`, comparisonCsv(data))}
      >
        Comparison CSV
      </button>
      <button
        type="button"
        onClick={() => download(`signscribe-scores-${stamp}.csv`, scoresCsv(data))}
      >
        Scores CSV
      </button>
      <button
        type="button"
        onClick={() => download(`signscribe-profile-${stamp}.csv`, profileCsv(data))}
      >
        Profile CSV
      </button>
      <button
        type="button"
        onClick={() => download(`signscribe-session-${stamp}.csv`, sessionCsv(data))}
      >
        Session CSV
      </button>
      <button
        type="button"
        onClick={() =>
          download(
            `signscribe-study-${stamp}.json`,
            JSON.stringify(data, null, 2),
            'application/json',
          )
        }
      >
        All as JSON
      </button>
    </p>
  );
}

/**
 * Facilitator console for the comparison study (only with ?study=1). It runs the protocol in
 * flow.ts, times each trial, and records the numbers. Mouse and keyboard are fine here: this is the
 * researcher's tool and the survey; the signing screens stay gesture-only.
 */
export function StudyPanel() {
  const study = useStudy();
  const screen = useScreenNumber();
  const { sentence } = useCtx();
  const send = useSend();
  const [participant, setParticipant] = useState('1');
  const [now, setNow] = useState(() => Date.now());

  const phase = study?.state.phase;
  const plan = study?.state.plan ?? null;
  const running = phase?.kind === 'running';
  const block = phase && 'block' in phase ? plan?.blocks[phase.block] : undefined;
  // both the hand and the eye technique use the app itself; the keyboard has its own form
  const cameraRunning = running && !!block && block.mode !== 'keyboard';
  const gaze = useGaze((g) => g);
  const [gazeNote, setGazeNote] = useState('');
  // the technique of the block chooses, the other one does not; also between tasks, so the person can practise
  const active = phase?.kind === 'ready' || phase?.kind === 'running';
  // until the eyes are calibrated the hand still chooses, or nobody could get through the setup screens
  const eyesNow = active && block?.mode === 'eyes' && gaze.hasModel;
  const eyeBlock = active && block?.mode === 'eyes';
  useEffect(() => {
    if (SECOND === 'eyes') setFaceNeeded(eyeBlock);
  }, [eyeBlock]);
  useEffect(() => {
    if (SECOND !== 'eyes') return;
    setChooser(eyesNow ? 'eyes' : 'hand');
    // no drift correction learned from the hand: the hand block must not change how the eye block works
    gazeStore.set({ learn: false });
    send({
      type: 'CHOOSE_GAZE',
      gazePointer: eyesNow,
      gazeCursor: eyesNow,
      gazeHints: false,
      gazeAway: false,
      gazeHighlight: false,
      gazeAdapt: false,
    });
    return () => setChooser('both');
  }, [eyesNow, send]);
  const rec = useTrialRecorder(cameraRunning);
  const camStats = useCameraStats(cameraRunning);
  const settings = useSettings();

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, [running]);

  // a camera trial starts from the context screen with the settings kept (the camera stays on)
  const startedAt = phase?.kind === 'running' ? phase.startedAt : null;
  // `armed` becomes true once the restarted machine has been seen away from screen 12, so the
  // share screen left over from the previous trial cannot end the new one at once
  const armed = useRef(false);
  useEffect(() => {
    if (!cameraRunning) return;
    armed.current = false;
    // the task words are English, also when an earlier person left the app in Arabic
    send({ type: 'STUDY_RESTART', alphabet: SECOND === 'eyes' ? 'english' : undefined });
  }, [cameraRunning, startedAt, send]);

  // camera trial ends by itself when the person confirms the sentence (screen 12)
  const task: Task | undefined =
    phase && 'task' in phase && block ? TASK_SETS[block.set][phase.task] : undefined;
  useEffect(() => {
    if (!study || phase?.kind !== 'running' || !cameraRunning || !task) return;
    if (screen !== 12) {
      armed.current = true;
      return;
    }
    if (!armed.current) return;
    study.dispatch({
      type: 'END',
      trial: {
        durationMs: Date.now() - phase.startedAt,
        ...rec.current,
        attempts: rec.current.rejections + 1,
        success: isSuccess(task, sentence),
        endedBy: 'done',
        finalText: sentence,
        alphabet: alphabetOfSetting(settings.alphabet).id,
        gazeErrorPx: block?.mode === 'eyes' ? (gazeStore.state.report?.medianPx ?? null) : null,
        ...camStats(),
      },
    });
  }, [
    study,
    phase,
    cameraRunning,
    block?.mode,
    screen,
    task,
    sentence,
    rec,
    camStats,
    settings.alphabet,
  ]);

  if (!study) return null;
  const { state, dispatch } = study;

  const giveUp = () => {
    if (phase?.kind !== 'running') return;
    dispatch({
      type: 'END',
      trial: {
        durationMs: Date.now() - phase.startedAt,
        ...rec.current,
        attempts: rec.current.rejections + 1,
        success: false,
        endedBy: 'gaveup',
        finalText: sentence,
        alphabet: block?.mode === 'keyboard' ? '' : alphabetOfSetting(settings.alphabet).id,
        gazeErrorPx: block?.mode === 'eyes' ? (gazeStore.state.report?.medianPx ?? null) : null,
        ...(block?.mode === 'keyboard' ? NO_CAMERA_STATS : camStats()),
      },
    });
  };

  if (phase?.kind === 'profile' && plan) {
    const meta = (): SessionMeta => ({
      participant: plan.participant,
      startedAt: Date.now(),
      appVersion: import.meta.env.VITE_APP_VERSION ?? 'unknown',
      userAgent: navigator.userAgent,
      screen: `${window.screen.width}x${window.screen.height}`,
      cores: navigator.hardwareConcurrency ?? null,
      textSize: settings.textSize,
      contrast: settings.contrast,
      dwell: settings.dwell,
      voice: settings.voice,
      signingHand: settings.hand,
      alphabet: alphabetOfSetting(settings.alphabet).id,
    });
    return (
      <ProfileForm
        participant={plan.participant}
        onSubmit={(answers) =>
          dispatch({ type: 'PROFILE', answers, session: meta(), at: new Date().toISOString() })
        }
      />
    );
  }
  if (phase?.kind === 'survey' && plan)
    return (
      <SurveyForm
        key={`s${phase.block}`}
        mode={plan.blocks[phase.block].mode}
        onSubmit={(answers) => dispatch({ type: 'SURVEY', answers })}
      />
    );
  if (phase?.kind === 'compare' && plan)
    return (
      <ComparisonForm
        participant={plan.participant}
        onSubmit={(answers) => dispatch({ type: 'COMPARE', answers })}
      />
    );

  // while a task runs only the time and the way out: the full console would cover the tiles (the task is at the top)
  if (SECOND === 'eyes' && running)
    return (
      <Outside>
        <aside
          className={`${styles.panel} ${styles.small}`}
          aria-label="Study console"
          data-testid="study-panel"
        >
          Time: {fmtMs(Math.max(0, now - (phase?.kind === 'running' ? phase.startedAt : now)))}{' '}
          <button type="button" onClick={giveUp}>
            Participant gave up
          </button>
        </aside>
        {task && (
          <div className={`${styles.task} ${styles.note}`} role="note">
            Your task: at the <strong>{task.place}</strong>, say{' '}
            <strong>{task.words.join(' and ').toLowerCase()}</strong>.
            {eyesNow && gaze.moved && ' (Your head moved: sit as you did before.)'}
          </div>
        )}
      </Outside>
    );

  // the calibration dots go to every corner: nothing of the study may lie on top of them
  if (gaze.phase === 'calibrating' || gaze.phase === 'testing') return null;

  return (
    <>
      {running && block?.mode === 'keyboard' && task && (
        <KeyboardTask
          key={`${phase.block}-${phase.task}`}
          task={task}
          onDone={(r) =>
            dispatch({
              type: 'END',
              trial: {
                durationMs: Date.now() - phase.startedAt,
                corrections: r.corrections,
                rejections: r.rejections,
                backs: 0,
                handLost: 0,
                attempts: r.attempts,
                success: r.success,
                endedBy: 'done',
                finalText: r.finalText,
                alphabet: '',
                ...NO_CAMERA_STATS,
              },
            })
          }
        />
      )}
      <Outside>
        <aside className={styles.panel} aria-label="Study console" data-testid="study-panel">
          <h2>Study console</h2>
          {phase?.kind === 'setup' && (
            <>
              <label>
                Participant number{' '}
                <input
                  type="number"
                  min={0}
                  value={participant}
                  onChange={(e) => setParticipant(e.target.value)}
                  style={{ width: 70 }}
                />
              </label>
              <button
                type="button"
                onClick={() =>
                  dispatch({
                    type: 'START',
                    participant: Number(participant) || 0,
                    second: SECOND,
                  })
                }
              >
                Start session
              </button>
              <p>
                Trials logged so far: {state.data.trials.length}. Participants with a survey:{' '}
                {new Set(state.data.surveys.map((s) => s.participant)).size}.
              </p>
              <Exports data={state.data} />
            </>
          )}
          {plan &&
            phase &&
            (phase.kind === 'ready' || phase.kind === 'running') &&
            block &&
            task && (
              <>
                <p>
                  Participant {plan.participant}: block {phase.block + 1} of 2,{' '}
                  <strong>{modeLabel(block.mode, SECOND)}</strong>, task {phase.task + 1} of{' '}
                  {TASKS_PER_BLOCK}
                </p>
                <div className={styles.task}>
                  Place: <strong>{task.place}</strong>, words:{' '}
                  <strong>{task.words.join(', ')}</strong>
                </div>
                {phase.kind === 'ready' && (
                  <>
                    <p>
                      {block.mode === 'keyboard'
                        ? 'Keyboard: a plain form opens over the app.'
                        : 'Camera: the app restarts at the context screen (04). Setup and settings are kept.'}
                    </p>
                    {block.mode === 'eyes' && (
                      <>
                        <p data-testid="study-gaze">
                          Eyes:{' '}
                          {gaze.status !== 'running'
                            ? `${gaze.status}. ${gaze.message}`
                            : !gaze.hasModel
                              ? `not calibrated yet. ${gaze.message}`
                              : gaze.moved
                                ? 'the person moved: sit as before, or calibrate again'
                                : gaze.report
                                  ? `error about ${Math.round(gaze.report.medianPx)} px${gaze.report.medianPx > 250 ? ' (high: more light on the face, sit still, calibrate again)' : ' (good)'}`
                                  : 'calibrated. Now do the accuracy test'}{' '}
                          {gazeNote}
                        </p>
                        <button
                          type="button"
                          onClick={() => setGazeNote(startRun('calibrating') ?? '')}
                        >
                          Calibrate the eyes
                        </button>
                        <button
                          type="button"
                          disabled={!gaze.hasModel}
                          onClick={() => setGazeNote(startRun('testing') ?? '')}
                        >
                          Accuracy test
                        </button>
                        <p>Choose by looking. Thumbs up = next, thumbs down = back.</p>
                      </>
                    )}
                    <button
                      type="button"
                      disabled={block.mode === 'eyes' && !(gaze.hasModel && gaze.report)}
                      onClick={() => dispatch({ type: 'BEGIN', now: Date.now() })}
                    >
                      Start task
                    </button>
                  </>
                )}
                {phase.kind === 'running' && (
                  <>
                    <p>Time: {fmtMs(now - phase.startedAt)}</p>
                    <button type="button" onClick={giveUp}>
                      Participant gave up
                    </button>
                  </>
                )}
              </>
            )}
          {phase?.kind === 'done' && (
            <>
              <p>Session finished. Thank the participant.</p>
              <table>
                <thead>
                  <tr>
                    <th>Mode</th>
                    <th>n</th>
                    <th>OK</th>
                    <th>Time</th>
                    <th>Errors</th>
                  </tr>
                </thead>
                <tbody>
                  {summarize(state.data, SECOND).map((m) => (
                    <tr key={m.mode}>
                      <td>{m.mode}</td>
                      <td>{m.trials}</td>
                      <td>
                        {m.successRate === null ? 'n/a' : `${Math.round(m.successRate * 100)}%`}
                      </td>
                      <td>{fmtMs(m.meanDurationMs)}</td>
                      <td>{fmt(m.meanErrors)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <Exports data={state.data} />
              <button type="button" onClick={() => dispatch({ type: 'RESET' })}>
                Next participant
              </button>
            </>
          )}
        </aside>
      </Outside>
      {cameraRunning && task && (
        <div
          className={styles.task}
          style={{ position: 'fixed', left: 8, top: 8, zIndex: 1400, maxWidth: 380 }}
          role="note"
        >
          Your task: at the <strong>{task.place}</strong>, say{' '}
          <strong>{task.words.join(' and ').toLowerCase()}</strong>.
          {eyesNow && gaze.moved && ' (Your head moved: sit as you did before.)'}
        </div>
      )}
    </>
  );
}
