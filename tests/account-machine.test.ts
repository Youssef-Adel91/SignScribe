import { createActor, getNextSnapshot } from 'xstate';
import { describe, expect, it } from 'vitest';
import { signScribeMachine, screenOf, DEFAULT_SETTINGS, type Ev } from '../src/state/machine';

const start = () => {
  const a = createActor(signScribeMachine);
  a.start();
  return a.getSnapshot();
};
const next = (s: ReturnType<typeof start>, e: Ev) => getNextSnapshot(signScribeMachine, s, e);

describe('account gate in the machine', () => {
  it('is closed by default, so the app starts as before', () => {
    expect(start().context.accountGate).toBe(false);
  });

  it('keeps an open hand from skipping the gate, and lets it through once closed', () => {
    let s = next(start(), { type: 'ACCOUNT_GATE', open: true });
    s = next(s, { type: 'WAKE' });
    expect(screenOf(s.value, s.context)).toBe(1);
    s = next(s, { type: 'ACCOUNT_GATE', open: false });
    s = next(s, { type: 'WAKE' });
    expect(screenOf(s.value, s.context)).toBe(2);
  });

  it('uses the settings of the account, and gives this computer its own back when the person leaves', () => {
    const mine = { ...DEFAULT_SETTINGS, contrast: 'high' as const };
    let s = next(start(), {
      type: 'ACCOUNT_SETTINGS',
      name: 'Sara',
      settings: { ...DEFAULT_SETTINGS, hand: 'left', textSize: 'large' },
      place: 'Shop',
    });
    expect(s.context).toMatchObject({ account: 'Sara', hand: 'left', textSize: 'large', place: 'Shop' });
    s = next(s, { type: 'WAKE' });
    s = next(s, { type: 'ACCOUNT_LEAVE', settings: mine });
    expect(screenOf(s.value, s.context)).toBe(1);
    expect(s.context).toMatchObject({ ...mine, account: null, accountGate: true, place: 'Clinic' });
  });

  it('a new account starts from the default settings, not from the last person’s', () => {
    let s = next(start(), { type: 'CHOOSE_GAZE', gazeHints: !DEFAULT_SETTINGS.gazeHints });
    s = next(s, { type: 'ACCOUNT_SETTINGS', name: '', settings: null, place: null });
    expect(s.context).toMatchObject(DEFAULT_SETTINGS);
  });

  it('watching for faces works on every screen and does not restart a running watch', () => {
    let s = next(next(start(), { type: 'WAKE' }), { type: 'FACE_WATCH', expressions: false });
    expect(s.context.sharing).toBe(true);
    expect(s.context.face.options.identify).toBe(true);
    const face = s.context.face;
    s = next(s, { type: 'FACE_WATCH', expressions: false });
    expect(s.context.face).toBe(face);
    s = next(s, { type: 'FACE_WATCH', expressions: true });
    expect(s.context.face).toMatchObject({
      offers: true,
      options: { identify: true, expressions: true },
      candidate: face.candidate,
      status: face.status,
    });
  });

  it('thumbs down on the gate does not close the camera panel by itself (the bridge goes back)', () => {
    let s = next(start(), { type: 'ACCOUNT_GATE', open: true });
    s = next(s, { type: 'CAMERA_PANEL' });
    expect(next(s, { type: 'NO' }).context.cameraPanel).toBe(true);
  });

  it('ignores ACCOUNT events itself (the bridge carries them out)', () => {
    const before = start();
    const after = next(before, { type: 'ACCOUNT', action: 'signup' });
    expect(after.value).toEqual(before.value);
  });
});
