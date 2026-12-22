import { useEffect } from 'react';
import { faceModelNeeded } from '../study/technique';
import { Machine, onMachineEvent } from '../state/MachineProvider';
import { screenOf } from '../state/machine';
import { OneEuro } from '../vision/pointer';
import {
  getTargets,
  setGazeFocus,
  setGazeHeat,
  setGazeHint,
  setGazeHold,
  targetLabel,
} from '../vision/targets';
import { visionStore } from '../vision/store';
import {
  compensate,
  distanceRatio,
  eyeFeatures,
  faceScale,
  MOVE_HIGH,
  MOVE_LOW,
  predict,
} from './core';
import { createFaceTracker, FaceModelMissingError, type FaceTracker } from './faceTracker';
import { addDwell, addEmpty, EMPTY, saveProfile, targetKey } from './attention';
import { hottest, liveHot } from './heat';
import {
  AwayRule,
  DriftLearner,
  EyeDwell,
  HighlightRule,
  CHOOSER,
  HintRule,
  hintSlop,
  MoveGuard,
  nearestDistance,
  nearestTarget,
  TileChooser,
} from './rules';
import { EyeSelector, type AskView } from './ask';
import { advance } from './session';
import { GAZE_STUDY, gazeStore } from './store';

/** the study: a glance must not choose (longer look), and the look has to be near the tile, not only nearest to it */
const STUDY_CHOOSER = { ...CHOOSER, fireScore: 1.2, minBest: 0.6 };
const STUDY_SCREENS = [4, 5, 10];

const SCALE_SMOOTH = 0.2; // how fast the face size follows the camera (per estimate): a head moves slowly, landmarks jitter
const TICK_MS = 66;
const REMOTE_FRESH_MS = 300; // an estimate from another program older than this is not used
const SAVE_EVERY_MS = 5000; // adaptive layout: how often the resting times are written to this browser's storage
const SPOT_LAST_POINTS = 600; // the highlight looks at about the last 40 s on the open screen // about 15 estimates a second: enough for resting-eye rules, light on the processor

/**
 * Gaze mode (/?gaze=1). Reads the same camera stream the hand tracker uses, runs the face model in the browser, turns the
 * iris position into a screen position (after a calibration), logs it in memory and drives the two gaze rules.
 * Renders nothing. Nothing here is sent anywhere.
 */
export function GazeProvider() {
  const actor = Machine.useActorRef();

  useEffect(() => {
    let disposed = false;
    let tracker: FaceTracker | null = null;
    let timer = 0;
    let video: HTMLVideoElement | null = null;
    const fx = new OneEuro(1.0, 0.5);
    const fy = new OneEuro(1.0, 0.5);
    const hint = new HintRule();
    const away = new AwayRule();
    const guard = new MoveGuard(MOVE_LOW, MOVE_HIGH, 1000, 0.03);
    const light = new HighlightRule();
    const eyes = new EyeDwell();
    const chooser = new EyeSelector(new TileChooser(GAZE_STUDY ? STUDY_CHOOSER : CHOOSER));
    const drift = new DriftLearner();
    let lastModel: unknown = null;
    let lastTickT: number | null = null;
    let lastMarks = -Infinity;
    let lastSave = 0;
    let dirty = false;
    let countedVisit = false;
    const save = () => {
      if (!dirty) return;
      saveProfile(gazeStore.attention);
      dirty = false;
    };
    window.addEventListener('pagehide', save);
    let ticks = 0;
    let lastVideoTime = -1;
    let hadModel = false;
    let lastRef: number | null = null;

    const unTap = onMachineEvent(() => away.activity(performance.now()));

    const start = async (stream: MediaStream) => {
      gazeStore.set({ status: 'loading', message: 'Loading the face model…' });
      try {
        tracker = await createFaceTracker();
        if (disposed) return tracker.close();
        video = document.createElement('video');
        video.muted = true;
        video.playsInline = true;
        video.srcObject = stream;
        await video.play();
        gazeStore.set({ status: 'running', message: '' });
        timer = window.setInterval(tick, TICK_MS);
      } catch (e) {
        gazeStore.set(
          e instanceof FaceModelMissingError
            ? { status: 'nomodel', message: e.message }
            : {
                status: 'error',
                message: `Gaze could not start: ${e instanceof Error ? e.message : String(e)}`,
              },
        );
      }
    };

    const tick = () => {
      if (!faceModelNeeded()) return;
      const v = video;
      if (!v || !tracker || v.readyState < 2 || v.currentTime === lastVideoTime) return;
      lastVideoTime = v.currentTime;
      const t = performance.now();
      let lm;
      try {
        lm = tracker.detect(v, t);
      } catch (e) {
        gazeStore.set({
          status: 'error',
          message: `Gaze stopped: ${e instanceof Error ? e.message : String(e)}`,
        });
        window.clearInterval(timer);
        return;
      }
      const f = lm ? eyeFeatures(lm, v.videoWidth, v.videoHeight) : null;
      gazeStore.features = f;
      const faceSeen = lm !== null;
      // how far the head is: smoothed face size, compared with the one at the calibration
      const sc = lm ? faceScale(lm, v.videoWidth, v.videoHeight) : null;
      if (sc !== null)
        gazeStore.scale =
          gazeStore.scale === null ? sc : gazeStore.scale + SCALE_SMOOTH * (sc - gazeStore.scale);
      const ref = gazeStore.refScale;
      if (ref !== lastRef) {
        lastRef = ref;
        guard.reset();
      }
      const ratio =
        ref !== null && gazeStore.scale !== null && faceSeen
          ? distanceRatio(ref, gazeStore.scale)
          : null;
      const moved = gazeStore.model !== null && guard.step(t, ratio);
      const snap = actor.getSnapshot();
      const screen = screenOf(snap.value, snap.context);

      advance(t);

      let point: { x: number; y: number } | null = null;
      if (gazeStore.model && f) {
        let p = predict(gazeStore.model, f);
        if (gazeStore.state.correct && ratio !== null) p = compensate(p, ratio);
        point = { x: fx.filter(p.x, t), y: fy.filter(p.y, t) };
      } else if (!f) {
        fx.reset();
        fy.reset();
      }
      // no calibration here but another program sends estimates: that one drives the helpers (remoteTick)
      const r = gazeStore.remote;
      if (!gazeStore.model && r && t - r.at <= REMOTE_FRESH_MS) return;
      applyEstimate(t, snap, screen, point, faceSeen, moved, ratio);
    };

    /** everything an estimate drives, whether it came from the face model here or from another program (run_gaze.py) */
    const applyEstimate = (
      t: number,
      snap: ReturnType<typeof actor.getSnapshot>,
      screen: number,
      estimate: { x: number; y: number } | null,
      faceSeen: boolean,
      moved: boolean,
      ratio: number | null,
    ) => {
      let point = estimate;
      // too far from where it was calibrated: the estimate would be wrong, so nothing uses it (no outline, no note, no heatmap point)
      if (moved) point = null;
      const W = window.innerWidth;
      const H = window.innerHeight;
      const dt = lastTickT === null ? 0 : Math.min(250, t - lastTickT); // a stalled tab does not count as looking
      lastTickT = t;
      const st = gazeStore.state;
      const calibrating = st.phase === 'calibrating' || st.phase === 'testing';
      const reach = hintSlop(
        st.correct && st.report?.corrected
          ? st.report.corrected.medianPx
          : (st.report?.medianPx ?? null),
        st.cvError,
        W,
      );
      // the note that undoes "adapt layout" is for the hand only: the eyes drifting up to it must never switch the feature off
      const targets = getTargets().filter(
        (g) => g.event.type !== 'GAZE_ADAPT_OFF' && (!GAZE_STUDY || STUDY_SCREENS.includes(screen)),
      );
      const rects = targets.map((g) => ({ id: g.id, rect: g.rect }));

      // ---- drift correction: the offset learned from where the hand rests (it is on a button, so the eyes are too)
      if (gazeStore.model !== lastModel) {
        lastModel = gazeStore.model;
        drift.reset();
      }
      if (!st.learn) drift.reset();
      if (point && st.learn) {
        const handId = visionStore.state.ui?.dwell?.id ?? null;
        const q = drift.apply({ x: point.x * W, y: point.y * H });
        const handOn = handId && !calibrating ? targets.find((g) => g.id === handId) : undefined;
        if (handOn) drift.learn(q, handOn.rect);
        point = { x: q.x / W, y: q.y / H };
      }
      const dr = {
        dx: Math.round(drift.dx),
        dy: Math.round(drift.dy),
        n: drift.samples,
      };
      if (point) gazeStore.log.record(screen, point.x, point.y, t);

      const handPointing = (visionStore.state.ui?.pointer ?? null) !== null;
      const wantHints = snap.context.gazeHints;
      const wantPointer = snap.context.gazePointer;
      let hintId: string | null = null;
      let eyeHold = 0;
      let askView: AskView | null = null;

      if (st.smart) {
        // ---- evidence chooser: one object drives the outline (setting gazeHints) and the eye pointer (setting gazePointer)
        hint.reset();
        eyes.reset();
        const canFire = wantPointer && !handPointing;
        const on = !calibrating && (wantHints || canFire) && (point !== null || chooser.active);
        if (on) {
          const r = chooser.step(
            t,
            point ? { x: point.x * W, y: point.y * H } : null,
            rects,
            reach,
            { ask: st.ask, allowFire: canFire, W, H, labelOf: targetLabel },
          );
          askView = r.view;
          setGazeHeat(r.fire || r.view ? {} : r.heat);
          if (wantHints && r.progress >= 0.6 && !r.fire && !r.view) hintId = r.id;
          if (canFire) {
            setGazeHold(r.fire || r.progress < 0.5 || r.view ? null : r.id);
            eyeHold = r.fire || r.view ? 0 : r.progress;
            if (r.fire) {
              const chosen = targets.find((g) => g.id === r.fire);
              if (chosen) actor.send(chosen.event);
            }
          } else setGazeHold(null);
        } else {
          chooser.reset();
          setGazeHeat({});
          setGazeHold(null);
        }
      } else {
        // ---- the first version: the point must rest on one button (kept to compare with the evidence chooser)
        chooser.reset();
        setGazeHeat({});
        if (wantHints && point) {
          const tested =
            st.correct && st.report?.corrected
              ? st.report.corrected.medianPx
              : (st.report?.medianPx ?? null);
          hintId = hint.step(
            t,
            { x: point.x * W, y: point.y * H },
            rects,
            hintSlop(tested, st.cvError, W),
          );
        } else hint.reset();
        if (wantPointer && point && !calibrating && !handPointing) {
          const r = eyes.step(t, { x: point.x * W, y: point.y * H }, rects);
          setGazeHold(r.fire ? null : r.id);
          eyeHold = r.fire ? 0 : r.progress;
          if (r.fire) {
            const chosen = targets.find((g) => g.id === r.fire);
            if (chosen) actor.send(chosen.event);
          }
        } else {
          eyes.reset();
          setGazeHold(null);
        }
      }
      setGazeHint(hintId);

      // ---- adaptive layout: add up how long the estimate rests on each button (setting gazeAdapt)
      if (snap.context.gazeAdapt && point && !calibrating && dt > 0) {
        const id = nearestTarget({ x: point.x * W, y: point.y * H }, rects, reach);
        const hit = id ? targets.find((g) => g.id === id) : undefined;
        if (hit) {
          if (!countedVisit) {
            gazeStore.attention.sessions++;
            countedVisit = true;
          }
          addDwell(gazeStore.attention, screen, targetKey(hit.event), dt);
          dirty = true;
        }
        // resting with no button right there: counted per place of the screen too (a shortcut can go there). A guess between
        // EMPTY.near and the reach counts for the button AND the place: the button is probably what the eyes were on, but the
        // place is real too.
        if (
          point.x >= 0 &&
          point.x <= 1 &&
          point.y >= 0 &&
          point.y <= 1 &&
          nearestDistance({ x: point.x * W, y: point.y * H }, rects) > EMPTY.near
        ) {
          if (!countedVisit) {
            gazeStore.attention.sessions++;
            countedVisit = true;
          }
          addEmpty(gazeStore.attention, screen, point.x, point.y, dt);
          dirty = true;
        }
      }
      if (t - lastSave > SAVE_EVERY_MS) {
        lastSave = t;
        save();
      }

      // estimates are trusted when this page has a calibration or another program (run_gaze.py) sends fresh ones
      const rem = gazeStore.remote;
      const haveGaze = gazeStore.model !== null || (rem !== null && t - rem.at <= REMOTE_FRESH_MS);

      // ---- live highlight of the part looked at most (setting gazeHighlight)
      let spot = gazeStore.state.spot;
      if (snap.context.gazeHighlight && haveGaze && !moved && !calibrating) {
        const step = light.step(t, screen, point !== null);
        if (step === 'start') {
          const pts = gazeStore.log.points(screen).slice(-SPOT_LAST_POINTS);
          const hot = hottest(pts);
          if (hot) {
            const id = nearestTarget({ x: hot.x * W, y: hot.y * H }, rects, reach);
            spot = { x: hot.x, y: hot.y, targetId: id, until: t + 4000 };
          }
        }
      } else light.reset();
      // the live mark (panel tick box): the most looked-at place, anywhere on the page, refreshed twice a second
      if (gazeStore.state.marks && haveGaze && !moved && !calibrating) {
        if (t - lastMarks >= 500) {
          lastMarks = t;
          const hot = liveHot(gazeStore.log.points(screen).slice(-SPOT_LAST_POINTS));
          spot = hot
            ? {
                x: hot.x,
                y: hot.y,
                targetId: nearestTarget({ x: hot.x * W, y: hot.y * H }, rects, reach),
                until: t + 1500,
              }
            : null;
        }
      }
      if (
        spot &&
        (t >= spot.until || !(snap.context.gazeHighlight || gazeStore.state.marks) || moved)
      )
        spot = null;
      setGazeFocus(spot?.targetId ?? null);

      // ---- rule 2: a calm "still there?" when the eyes stay off the screen while spelling (setting gazeAway)
      const spelling = screen === 6 || screen === 7;
      away.awayMs = snap.context.gazeAwaySec * 1000;
      const awayNote =
        snap.context.gazeAway && gazeStore.model !== null && !moved
          ? away.step(t, { faceSeen, gaze: point, active: spelling })
          : (away.reset(), false);

      const s = gazeStore.state;
      const patch: Partial<typeof s> = {};
      if (s.drift.dx !== dr.dx || s.drift.dy !== dr.dy || s.drift.n !== dr.n) patch.drift = dr;
      if (s.faceSeen !== faceSeen) patch.faceSeen = faceSeen;
      if (s.hintId !== hintId) patch.hintId = hintId;
      if (s.zoom !== askView) patch.zoom = askView;
      const k = chooser.stats;
      const ks = s.askStats;
      if (
        ks.opened !== k.opened ||
        ks.picked !== k.picked ||
        ks.timeout !== k.timeout ||
        ks.away !== k.away ||
        ks.cancel !== k.cancel
      )
        patch.askStats = { ...k };
      if (s.awayNote !== awayNote) patch.awayNote = awayNote;
      if (s.spot !== spot) patch.spot = spot;
      const shownHold = Math.round(eyeHold * 20) / 20;
      if (s.eyeHold !== shownHold) patch.eyeHold = shownHold;
      if (point || s.point) patch.point = point;
      if (s.moved !== moved) patch.moved = moved;
      const shownRatio = ratio === null ? null : Math.round(ratio * 100) / 100;
      if (s.ratio !== shownRatio) patch.ratio = shownRatio;
      if (hadModel !== (gazeStore.model !== null)) hadModel = gazeStore.model !== null;
      if (++ticks % 15 === 0) patch.logSize = gazeStore.log.size;
      if (Object.keys(patch).length) gazeStore.set(patch);
    };

    // a gaze estimate from another program (tools/gaze/run_gaze.py through the server), used only when there is no
    // calibration here (the camera then belongs to that program)
    const remoteTick = () => {
      const r = gazeStore.remote;
      const t = performance.now();
      if (gazeStore.model || !r || t - r.at > REMOTE_FRESH_MS) return;
      const snap = actor.getSnapshot();
      applyEstimate(
        t,
        snap,
        screenOf(snap.value, snap.context),
        { x: r.x, y: r.y },
        true,
        false,
        null,
      );
    };
    const remoteTimer = window.setInterval(remoteTick, TICK_MS);

    // the camera belongs to the hand tracker: wait until it has a stream
    const tryStart = () => {
      const { status, stream } = visionStore.state;
      if (stream && status === 'running' && !video && gazeStore.state.status === 'waiting')
        void start(stream);
    };
    const unVision = visionStore.subscribe(tryStart);
    gazeStore.set({ status: 'waiting', message: 'Waiting for the camera…' });
    tryStart();

    return () => {
      disposed = true;
      unVision();
      unTap();
      window.clearInterval(timer);
      window.clearInterval(remoteTimer);
      save();
      window.removeEventListener('pagehide', save);
      setGazeHint(null);
      setGazeFocus(null);
      setGazeHold(null);
      setGazeHeat({});
      tracker?.close();
      video?.pause();
      if (video) video.srcObject = null;
      gazeStore.reset();
    };
  }, [actor]);

  return null;
}
