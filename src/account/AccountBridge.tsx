import { useEffect, useRef, useSyncExternalStore } from 'react';
import { Machine, onMachineEvent, useScreenNumber } from '../state/MachineProvider';
import { parseSettings } from '../state/settings';
import { contentStore } from '../content/store';
import { ACCOUNTS_ENABLED, accountStore, compactId } from './instance';
import { AccountWordsSender } from './WordsSender';
import type { AccountApi } from './api';

/**
 * Carries out the ACCOUNT events of the gate on screen 01 and keeps the account in step with the app:
 * settings, the place and screen the person stopped at, and "My words". Nothing here ever fails the app: if the
 * service is unreachable the person keeps working with what is on this computer.
 */
export function AccountBridge({ api }: { api?: AccountApi }) {
  const store = accountStore(api);
  const acc = useSyncExternalStore(store.subscribe, store.get);
  const send = Machine.useActorRef().send;
  const ctx = Machine.useSelector((s) => s.context);
  const screen = useScreenNumber();
  const ctxRef = useRef(ctx);
  ctxRef.current = ctx;

  const gate = acc.status === 'out' || acc.status === 'busy' || (acc.status === 'in' && acc.panel !== 'closed');
  useEffect(() => {
    send({ type: 'ACCOUNT_GATE', open: gate });
    return () => send({ type: 'ACCOUNT_GATE', open: false });
  }, [gate, send]);

  // the face tool is needed on these panels: open the camera panel, share, and start identifying
  const needFace = acc.panel === 'face' || (acc.panel === 'login' && acc.status === 'out');
  useEffect(() => {
    if (!needFace) return;
    if (!ctxRef.current.cameraPanel) send({ type: 'CAMERA_PANEL' });
  }, [needFace, send]);
  useEffect(() => {
    if (!needFace || !ctx.cameraPanel) return;
    if (!ctx.sharing) send({ type: 'START_SHARING' });
    else if (!ctx.face.options.identify && ctx.face.options.action === 'watch')
      send({ type: 'FACE_OPTION', choice: 'identify' });
  }, [needFace, ctx.cameraPanel, ctx.sharing, ctx.face.options.identify, ctx.face.options.action, send]);

  // a face the person confirmed: log in with it, or link it to the account they just made
  const confirmed = ctx.face.confirmed;
  useEffect(() => {
    if (!confirmed) return;
    if (acc.panel === 'login' && acc.status === 'out') void store.faceLogin(confirmed);
    else if (acc.panel === 'face' && acc.status === 'in') store.linkFace(confirmed);
  }, [confirmed, acc.panel, acc.status, store]);

  // logged in: take over the saved settings, the place, and the words
  const userId = acc.user?.id ?? null;
  useEffect(() => {
    if (!userId) return;
    let alive = true;
    void store.loadSettings().then((s) => {
      if (alive && s) send({ type: 'ACCOUNT_SETTINGS', settings: parseSettings(s) });
    });
    const sender = new AccountWordsSender(store.api, userId);
    contentStore.setUser(compactId(userId));
    contentStore.setSender(sender);
    return () => {
      alive = false;
      contentStore.setSender(null);
      contentStore.setUser(null);
    };
  }, [userId, store, send]);

  useEffect(() => {
    if (acc.progress && userId) send({ type: 'CHOOSE_CONTEXT', place: acc.progress.place });
  }, [acc.progress, userId, send]);

  // save settings and progress (changes only, one write after a short pause)
  const values = JSON.stringify(settingsOf(ctx));
  useEffect(() => {
    if (!userId || acc.panel !== 'closed') return;
    const t = setTimeout(() => void store.saveSettings(JSON.parse(values) as Record<string, unknown>), 800);
    return () => clearTimeout(t);
  }, [values, userId, acc.panel, store]);
  useEffect(() => {
    if (!userId || acc.panel !== 'closed') return;
    const t = setTimeout(() => void store.saveProgress({ screen, place: ctx.place }), 800);
    return () => clearTimeout(t);
  }, [screen, ctx.place, userId, acc.panel, store]);

  useEffect(
    () =>
      onMachineEvent((e) => {
        if (e.type !== 'ACCOUNT') return;
        switch (e.action) {
          case 'signup':
            store.setPanel('signup');
            return;
          case 'login':
            store.setPanel('login');
            return;
          case 'back':
            store.setPanel('choose');
            return;
          case 'skip':
            store.skip();
            return;
          case 'faceSetup':
            store.setPanel('face');
            return;
          case 'faceLogin':
            store.setPanel('login');
            return;
          case 'continue':
          case 'fresh':
            store.setPanel('closed');
            return;
          case 'signout':
            void store.signOut();
            return;
        }
      }),
    [store],
  );
  return null;
}

function settingsOf(c: object): Record<string, unknown> {
  const keys = ['hand', 'alphabet', 'textSize', 'contrast', 'dwell', 'voice', 'feedback', 'gender', 'ar',
    'gazeHints', 'gazeAway', 'gazeAwaySec', 'gazeHighlight', 'gazeAdapt', 'gazeCursor', 'gazePointer'];
  return Object.fromEntries(keys.map((k) => [k, (c as Record<string, unknown>)[k]]));
}

export { ACCOUNTS_ENABLED };
