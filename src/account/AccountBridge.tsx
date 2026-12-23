import { useEffect, useSyncExternalStore } from 'react';
import { Machine, onMachineEvent, useScreenNumber } from '../state/MachineProvider';
import { parseSettings } from '../state/settings';
import { DEFAULT_SETTINGS, type Settings } from '../state/machine';
import { contentStore } from '../content/store';
import { accountStore, compactId } from './instance';
import { AccountWordsSender } from './WordsSender';

const KEYS = Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[];
const SAVE_AFTER = 800;

/**
 * Carries out the ACCOUNT events of the gate on screen 01 and keeps the account in step with the app: settings, the
 * place and screen the person stopped at, and "My words". If the service is unreachable the app goes on without it.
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
  const { panel, status, userId, synced, settings, progress } = acc;

  const gate = status !== 'guest' && panel !== 'closed';
  useEffect(() => {
    send({ type: 'ACCOUNT_GATE', open: gate });
  }, [gate, send]);

  // Sign up and Log in use the same local camera tools as "Face ID": open them on the way in, close them on the way out
  const needFace =
    status !== 'in' && status !== 'guest' && (panel === 'signup' || panel === 'login');
  const { cameraPanel, sharing, face } = Machine.useSelector((s) => s.context);
  const { identify, action } = face.options;
  useEffect(() => {
    if (!needFace) return;
    if (!actor.getSnapshot().context.cameraPanel) send({ type: 'CAMERA_PANEL' });
    return () => {
      send({ type: 'STOP_SHARING' });
      if (actor.getSnapshot().context.cameraPanel) send({ type: 'CAMERA_PANEL' });
    };
  }, [needFace, actor, send]);
  useEffect(() => {
    if (!needFace || !cameraPanel) return;
    if (!sharing) send({ type: 'START_SHARING' });
    else if (!identify && action === 'watch' && !face.prompt)
      send({ type: 'FACE_OPTION', choice: 'identify' });
  }, [needFace, cameraPanel, sharing, identify, action, face.prompt, send]);

  // Sign up: a face nobody knows yet goes straight to the "Save my face ID?" question
  const unknownFace =
    face.status === 'ready' && !face.candidate && identify && action === 'watch' && !face.prompt;
  useEffect(() => {
    if (panel === 'signup' && status === 'out' && unknownFace)
      send({ type: 'FACE_OPTION', choice: 'enroll' });
  }, [panel, status, unknownFace, send]);

  // in: take over the saved settings and place, and keep "My words" in the account
  useEffect(() => {
    if (!userId || !synced) return;
    send({
      type: 'ACCOUNT_SETTINGS',
      settings: settings ? parseSettings(settings) : null,
      place: progress?.place ?? null,
    });
  }, [userId, synced, settings, progress, send]);
  useEffect(() => {
    if (!userId) return;
    const before = contentStore.getSender();
    contentStore.setUser(compactId(userId));
    contentStore.setSender(new AccountWordsSender(store.api, userId));
    return () => {
      contentStore.setSender(before);
      contentStore.setUser(null);
    };
  }, [userId, store]);

  const saving = Boolean(userId) && synced && panel === 'closed';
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
        const facePanel = now.panel === 'signup' || now.panel === 'login';
        switch (e.type) {
          case 'FACE_CONFIRM':
            // after the machine has accepted it (it refuses an ID that is not the one on screen)
            queueMicrotask(() => {
              if (actor.getSnapshot().context.face.confirmed === e.userId)
                void store.faceConfirmed(e.userId);
            });
            return;
          case 'STOP_SHARING': // also sent when the tab is hidden
          case 'NO': // thumbs down = back
            if (facePanel) store.setPanel('choose');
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
            } else if (e.action === 'continue') void store.finish();
            else store.signOut();
        }
      }),
    [store, actor],
  );
  return null;
}
