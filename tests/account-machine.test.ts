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

  it('applies the settings saved on the account', () => {
    const s = next(start(), { type: 'ACCOUNT_SETTINGS', settings: { ...DEFAULT_SETTINGS, hand: 'left', textSize: 'large' }, place: 'Shop' });
    expect(s.context.place).toBe('Shop');
    expect(s.context.hand).toBe('left');
    expect(s.context.textSize).toBe('large');
  });

  it('leaves everything as it is when the account has nothing saved yet', () => {
    const s = next(start(), { type: 'ACCOUNT_SETTINGS', settings: null, place: null });
    expect(s.context).toEqual(start().context);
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
