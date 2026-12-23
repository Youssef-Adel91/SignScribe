import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Machine, onMachineEvent, useScreenNumber } from '../state/MachineProvider';
import { loadSettings, parseSettings } from '../state/settings';
import { DEFAULT_SETTINGS, type Settings } from '../state/machine';
import { contentStore } from '../content/store';
import { accountStore, compactId } from './instance';
import { AccountWordsSender } from './WordsSender';

const KEYS = Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[];
const SAVE_AFTER = 800;
/** how long a face must stay the same before it counts (ms). Design choices, not measured. */
const LOGIN_AFTER = 1200;
const OTHER_PERSON_AFTER = 2500;
/** longer: a hand before the face or a turned head can also look like "nobody we know" */
const UNKNOWN_AFTER = 6000;
const UNKNOWN = '?';

/** `value`, once it has not changed for `ms` */
function useSteady(value: string | null, ms: number): string | null {
  const [steady, setSteady] = useState<string | null>(null);
  useEffect(() => {
    setSteady(null);
    if (value === null) return;
    const t = setTimeout(() => setSteady(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return steady === value ? steady : null;
}

/**
 * Keeps the account in step with the face in front of the camera. Log in opens the account of the face it sees. While
 * someone is in, the camera keeps looking: when another face takes their place the account is saved and closed, and
 * Log in opens the account of the new person with their own settings, words and place. Never during a message.
 */
export function AccountBridge() {
  const store = accountStore();
  const acc = useSyncExternalStore(store.subscribe, store.get);
  const actor = Machine.useActorRef();
  const { send } = actor;
  const screen = useScreenNumber();
  const place = Machine.useSelector((s) => s.context.place);
  const values = Machine.useSelector((s) =>
    JSON.stringify(Object.fromEntries(KEYS.map((k) => [k, s.context[k]]))),
  );
  const { panel, status, userId, synced, isNew, error } = acc;
  const signedIn = status === 'in';

  const gate = status !== 'guest' && panel !== 'closed';
  useEffect(() => {
    send({ type: 'ACCOUNT_GATE', open: gate });
  }, [gate, send]);

  /* ---- the camera watches from Sign up / Log in until the person leaves, or presses "Stop sharing" ---- */
  const [stopped, setStopped] = useState(false);
  const [hidden, setHidden] = useState(document.hidden);
  useEffect(() => {
    const f = () => setHidden(document.hidden);
    document.addEventListener('visibilitychange', f);
    return () => document.removeEventListener('visibilitychange', f);
  }, []);
  useEffect(() => {
    if (panel === 'login' || panel === 'signup') setStopped(false);
  }, [panel]);
  const facePanel = status !== 'guest' && !signedIn && (panel === 'signup' || panel === 'login');
  const wanted = facePanel || signedIn;
  const watch = wanted && !stopped && !hidden;
  const { cameraPanel, sharing, face } = Machine.useSelector((s) => s.context);
  const { identify, action } = face.options;
  const ownStop = useRef(false);
  useEffect(() => {
    if (watch && (!sharing || !identify) && action === 'watch' && !face.prompt)
      send({ type: 'FACE_WATCH' });
  }, [watch, sharing, identify, action, face.prompt, send]);
  useEffect(() => {
    if (!wanted) return;
    return () => {
      ownStop.current = true;
      send({ type: 'STOP_SHARING' });
      ownStop.current = false;
    };
  }, [wanted, send]);

  // Sign up uses the "Enroll my face" steps of the camera tools, which need their panel open
  const enrolling = facePanel && panel === 'signup';
  useEffect(() => {
    if (!enrolling) return;
    if (!actor.getSnapshot().context.cameraPanel) send({ type: 'CAMERA_PANEL' });
    return () => {
      if (actor.getSnapshot().context.cameraPanel) send({ type: 'CAMERA_PANEL' });
    };
  }, [enrolling, actor, send]);
  const unknownFace =
    face.status === 'ready' && !face.candidate && identify && action === 'watch' && !face.prompt;
  useEffect(() => {
    if (enrolling && status === 'out' && cameraPanel && unknownFace)
      send({ type: 'FACE_OPTION', choice: 'enroll' });
  }, [enrolling, status, cameraPanel, unknownFace, send]);

  /* ---- who is in front of the camera ---- */
  const who =
    watch && identify && action === 'watch' && face.status === 'ready'
      ? (face.candidate ?? UNKNOWN)
      : null;
  // a face that could not be opened is not tried again by itself; another face is
  const [tried, setTried] = useState<string | null>(null);
  const loginFace = useSteady(
    panel === 'login' && status === 'out' && who !== UNKNOWN && !(error && who === tried)
      ? who
      : null,
    LOGIN_AFTER,
  );
  useEffect(() => {
    if (!loginFace) return;
    setTried(loginFace);
    void store.faceConfirmed(loginFace);
  }, [loginFace, store]);

  const writing = Machine.useSelector(
    ({ context: c }) => Boolean(c.word) || c.words.length > 0 || Boolean(c.sentence),
  );
  const naming = isNew && panel === 'done';
  const mine = who !== null && who !== UNKNOWN && store.accountOf(who) === userId;
  const other = signedIn && !writing && !naming && !mine ? who : null;
  const otherFace = useSteady(other, other === UNKNOWN ? UNKNOWN_AFTER : OTHER_PERSON_AFTER);

  const latest = useRef({ values, screen, place });
  latest.current = { values, screen, place };
  const leave = useRef<(to: 'choose' | 'login') => void>(() => undefined);
  leave.current = (to) => {
    const now = latest.current;
    void store.leave(to, {
      settings: JSON.parse(now.values) as Record<string, unknown>,
      progress: now.screen === 1 ? null : { screen: now.screen, place: now.place },
    });
  };
  useEffect(() => {
    if (otherFace) leave.current('login');
  }, [otherFace]);

  /* ---- the person's settings, place and words come and go with the account ---- */
  useEffect(() => {
    if (!userId) return;
    const now = store.get();
    send({
      type: 'ACCOUNT_SETTINGS',
      name: now.name,
      settings: now.settings ? parseSettings(now.settings) : null,
      place: now.progress?.place ?? null,
    });
    const before = contentStore.getSender();
    contentStore.setUser(compactId(userId));
    contentStore.setSender(new AccountWordsSender(store.api, userId));
    return () => {
      contentStore.setSender(before);
      contentStore.setUser(null);
      send({ type: 'ACCOUNT_LEAVE', settings: loadSettings() });
    };
  }, [userId, store, send]);

  const saving = signedIn && synced && panel === 'closed';
  useEffect(() => {
    if (!saving) return;
    const t = setTimeout(
      () => void store.saveSettings(JSON.parse(values) as Record<string, unknown>),
      SAVE_AFTER,
    );
    return () => clearTimeout(t);
  }, [values, saving, store]);
  useEffect(() => {
    // the welcome screen is where everyone starts and ends: it says nothing about where the person stopped
    if (!saving || screen === 1) return;
    const t = setTimeout(() => void store.saveProgress({ screen, place }), SAVE_AFTER);
    return () => clearTimeout(t);
  }, [screen, place, saving, store]);

  useEffect(
    () =>
      onMachineEvent((e) => {
        const now = store.get();
        const onFacePanel = now.panel === 'signup' || now.panel === 'login';
        switch (e.type) {
          case 'FACE_CONFIRM':
            // after the machine has accepted it (it refuses an ID that is not the one on screen)
            queueMicrotask(() => {
              if (actor.getSnapshot().context.face.confirmed === e.userId)
                void store.faceConfirmed(e.userId);
            });
            return;
          case 'STOP_SHARING':
            if (ownStop.current) return;
            if (document.hidden) {
              // the tab was hidden: go on when it is back, but do not enroll unseen
              if (now.panel === 'signup') store.setPanel('choose');
            } else if (onFacePanel) store.setPanel('choose');
            else setStopped(true);
            return;
          case 'NO': // thumbs down = back
            if (onFacePanel) store.setPanel('choose');
            return;
          case 'FACE_OPTION':
            if (e.choice === 'cancel' && now.panel === 'signup') store.setPanel('choose');
            return;
          case 'ACCOUNT':
            if (e.action === 'signup' || e.action === 'login') store.setPanel(e.action);
            else if (e.action === 'back') store.setPanel('choose');
            else if (e.action === 'skip') store.skip();
            else if (e.action === 'create') {
              if (now.canCreate) void store.create(now.canCreate);
            } else if (e.action === 'continue') store.finish();
            else leave.current(e.action === 'saved' ? 'login' : 'choose');
        }
      }),
    [store, actor],
  );
  return null;
}
