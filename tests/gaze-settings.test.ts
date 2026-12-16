import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MachineProvider, useCtx, useSend } from '../src/state/MachineProvider';
import { DEFAULT_SETTINGS, type Ctx, type Ev } from '../src/state/machine';
import { parseSettings } from '../src/state/settings';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let send: (e: Ev) => void = () => {};
let ctx: Ctx;
function Probe() {
  send = useSend();
  ctx = useCtx();
  return null;
}
let root: Root;
beforeEach(() => {
  localStorage.clear();
  root = createRoot(document.createElement('div'));
  act(() => root.render(createElement(MachineProvider, null, createElement(Probe))));
});
afterEach(() => act(() => root.unmount()));
const go = (...e: Ev[]) => act(() => e.forEach((x) => send(x)));

describe('gaze settings (Phase IV)', () => {
  it('both helpers are OFF by default', () => {
    expect(DEFAULT_SETTINGS.gazeHints).toBe(false);
    expect(DEFAULT_SETTINGS.gazeAway).toBe(false);
    expect(ctx.gazeHints).toBe(false);
    expect(ctx.gazeAway).toBe(false);
  });
  it('they can be chosen on the comfort screen and are saved', () => {
    go({ type: 'WAKE' }, { type: 'CHECKS_PASSED' }, { type: 'YES' }); // screen 14 comes right after 03
    go({ type: 'CHOOSE_GAZE', gazeHints: true, gazeAway: false });
    expect(ctx).toMatchObject({ gazeHints: true, gazeAway: false });
    expect(JSON.parse(localStorage.getItem('signscribe.settings.v2')!)).toMatchObject({ gazeHints: true, gazeAway: false });
    go({ type: 'CHOOSE_GAZE', gazeHints: true, gazeAway: true });
    expect(ctx).toMatchObject({ gazeHints: true, gazeAway: true });
    go({ type: 'CHOOSE_GAZE', gazeHints: false, gazeAway: false });
    expect(ctx).toMatchObject({ gazeHints: false, gazeAway: false });
  });
  it('an old saved settings object (without the fields) loads with both off', () => {
    const s = parseSettings({ hand: 'left' });
    expect(s).toMatchObject({ hand: 'left', gazeHints: false, gazeAway: false });
  });
  it('a bad value falls back to off', () => {
    expect(parseSettings({ gazeHints: 'yes', gazeAway: 1 })).toMatchObject({ gazeHints: false, gazeAway: false });
  });
  it('the new eye settings default to off / 6 s, each tile changes only its own part, and bad stored values fall back', () => {
    expect(DEFAULT_SETTINGS).toMatchObject({ gazeAwaySec: 6, gazeHighlight: false, gazeAdapt: false, gazeCursor: true, gazePointer: false });
    expect(parseSettings({ gazeAwaySec: 7, gazeHighlight: 'y', gazeAdapt: null })).toMatchObject({
      gazeAwaySec: 6,
      gazeHighlight: false,
      gazeAdapt: false,
    });
    expect(parseSettings({ gazeAwaySec: 10, gazeHighlight: true, gazeAdapt: true })).toMatchObject({
      gazeAwaySec: 10,
      gazeHighlight: true,
      gazeAdapt: true,
    });
  });
  it('a tile changes only its own helper, and the adaptive layout note switches adapting off from any screen', () => {
    go({ type: 'WAKE' }, { type: 'CHECKS_PASSED' }, { type: 'YES' });
    go({ type: 'CHOOSE_GAZE', gazeHints: true });
    go({ type: 'CHOOSE_GAZE', gazeAdapt: true });
    go({ type: 'CHOOSE_GAZE', gazeAwaySec: 10 });
    expect(ctx).toMatchObject({ gazeHints: true, gazeAway: false, gazeAdapt: true, gazeAwaySec: 10, gazeHighlight: false });
    go({ type: 'YES' }); // on to screen 04: the gaze panel can still change the eye settings here
    go({ type: 'CHOOSE_GAZE', gazeHints: false, gazePointer: true });
    expect(ctx).toMatchObject({ gazeHints: false, gazePointer: true, gazeCursor: true });
    go({ type: 'CHOOSE_GAZE', gazeHints: true });
    go({ type: 'GAZE_ADAPT_OFF' });
    expect(ctx.gazeAdapt).toBe(false);
    expect(JSON.parse(localStorage.getItem('signscribe.settings.v2')!)).toMatchObject({ gazeAdapt: false, gazeHints: true });
  });
});
