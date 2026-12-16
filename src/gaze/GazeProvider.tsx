import { useEffect } from 'react';
import { Machine, onMachineEvent } from '../state/MachineProvider';
import { screenOf } from '../state/machine';
import { OneEuro } from '../vision/pointer';
import { getTargets, setGazeHint } from '../vision/targets';
import { visionStore } from '../vision/store';
import { compensate, distanceRatio, eyeFeatures, faceScale, MOVE_HIGH, MOVE_LOW, predict } from './core';
import { createFaceTracker, FaceModelMissingError, type FaceTracker } from './faceTracker';
import { AwayRule, HintRule, hintSlop, MoveGuard } from './rules';
import { advance } from './session';
import { gazeStore } from './store';

const SCALE_SMOOTH = 0.2; // how fast the face size follows the camera (per estimate): a head moves slowly, landmarks jitter
const TICK_MS = 66; // about 15 estimates a second: enough for resting-eye rules, light on the processor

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
    const guard = new MoveGuard(MOVE_LOW, MOVE_HIGH);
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
            : { status: 'error', message: `Gaze could not start: ${e instanceof Error ? e.message : String(e)}` },
        );
      }
    };

    const tick = () => {
      const v = video;
      if (!v || !tracker || v.readyState < 2 || v.currentTime === lastVideoTime) return;
      lastVideoTime = v.currentTime;
      const t = performance.now();
      let lm;
      try {
        lm = tracker.detect(v, t);
      } catch (e) {
        gazeStore.set({ status: 'error', message: `Gaze stopped: ${e instanceof Error ? e.message : String(e)}` });
        window.clearInterval(timer);
        return;
      }
      const f = lm ? eyeFeatures(lm, v.videoWidth, v.videoHeight) : null;
      gazeStore.features = f;
      const faceSeen = lm !== null;
      // how far the head is: smoothed face size, compared with the one at the calibration
      const sc = lm ? faceScale(lm, v.videoWidth, v.videoHeight) : null;
      if (sc !== null) gazeStore.scale = gazeStore.scale === null ? sc : gazeStore.scale + SCALE_SMOOTH * (sc - gazeStore.scale);
      const ref = gazeStore.refScale;
      if (ref !== lastRef) {
        lastRef = ref;
        guard.reset();
      }
      const ratio = ref !== null && gazeStore.scale !== null && faceSeen ? distanceRatio(ref, gazeStore.scale) : null;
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
      // too far from where it was calibrated: the estimate would be wrong, so nothing uses it (no outline, no note, no heatmap point)
      if (moved) point = null;
      if (point) gazeStore.log.record(screen, point.x, point.y, t);

      // ---- rule 1: outline the button the eyes rest on (setting gazeHints)
      let hintId: string | null = null;
      if (snap.context.gazeHints && point) {
        const W = window.innerWidth;
        const H = window.innerHeight;
        const st = gazeStore.state;
        const tested = st.correct && st.report?.corrected ? st.report.corrected.medianPx : (st.report?.medianPx ?? null);
        const slop = hintSlop(tested, st.cvError, W);
        hintId = hint.step(t, { x: point.x * W, y: point.y * H }, getTargets().map((g) => ({ id: g.id, rect: g.rect })), slop);
      } else hint.reset();
      setGazeHint(hintId);

      // ---- rule 2: a calm "still there?" when the eyes stay off the screen while spelling (setting gazeAway)
      const spelling = screen === 6 || screen === 7;
      const awayNote =
        snap.context.gazeAway && gazeStore.model !== null && !moved
          ? away.step(t, { faceSeen, gaze: point, active: spelling })
          : (away.reset(), false);

      const s = gazeStore.state;
      const patch: Partial<typeof s> = {};
      if (s.faceSeen !== faceSeen) patch.faceSeen = faceSeen;
      if (s.hintId !== hintId) patch.hintId = hintId;
      if (s.awayNote !== awayNote) patch.awayNote = awayNote;
      if (point || s.point) patch.point = point;
      if (s.moved !== moved) patch.moved = moved;
      const shownRatio = ratio === null ? null : Math.round(ratio * 100) / 100;
      if (s.ratio !== shownRatio) patch.ratio = shownRatio;
      if (hadModel !== (gazeStore.model !== null)) hadModel = gazeStore.model !== null;
      if (++ticks % 15 === 0) patch.logSize = gazeStore.log.size;
      if (Object.keys(patch).length) gazeStore.set(patch);
    };

    // the camera belongs to the hand tracker: wait until it has a stream
    const tryStart = () => {
      const { status, stream } = visionStore.state;
      if (stream && status === 'running' && !video && gazeStore.state.status === 'waiting') void start(stream);
    };
    const unVision = visionStore.subscribe(tryStart);
    gazeStore.set({ status: 'waiting', message: 'Waiting for the camera…' });
    tryStart();

    return () => {
      disposed = true;
      unVision();
      unTap();
      window.clearInterval(timer);
      setGazeHint(null);
      tracker?.close();
      video?.pause();
      if (video) video.srcObject = null;
      gazeStore.reset();
    };
  }, [actor]);

  return null;
}
