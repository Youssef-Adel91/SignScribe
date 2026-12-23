import { describe, expect, it } from 'vitest';
import { createActor } from 'xstate';
import { frameUrl } from '../src/vision/FrameBridge';
import { signScribeMachine } from '../src/state/machine';
import { PATH_TO_SCREEN } from '../src/state/paths';

describe('camera choice', () => {
  it('stays local and unavailable during study or collection', () => {
    const local = 'http://localhost:5173/';
    expect(frameUrl(new URL(local))).toBe('ws://127.0.0.1:8787/frames');
    for (const url of [
      'https://example.org/',
      local + '?study=1',
      local + '?collect=1',
      local + '?server=ws://example.org',
    ]) {
      expect(frameUrl(new URL(url))).toBeNull();
    }
    expect(frameUrl(new URL(local), 'wss://example.org')).toBeNull();
  });
  it('opens face tools from welcome without sharing or skipping setup', () => {
    const a = createActor(signScribeMachine).start();
    const ctx = () => a.getSnapshot().context;
    a.send({ type: 'START_SHARING' });
    a.send({ type: 'CAMERA_PANEL' });
    a.send({ type: 'WAKE' });
    a.send({ type: 'FACE_OPTION', choice: 'enroll' });
    expect(a.getSnapshot().matches('welcome')).toBe(true);
    expect(ctx()).toMatchObject({ cameraPanel: true, sharing: false, face: { prompt: null } });
    a.send({ type: 'START_SHARING' });
    a.send({ type: 'FACE_OPTION', choice: 'identify' });
    a.send({ type: 'FACE_OPTION', choice: 'enroll' });
    expect(ctx().face.prompt).toBe('enroll');
    a.send({ type: 'NO' });
    expect(ctx().cameraPanel).toBe(false);
    expect(ctx().face.prompt).toBeNull();
    a.send({ type: 'WAKE' });
    expect(a.getSnapshot().matches('cameraCheck')).toBe(true);
    expect(ctx().face.options.identify).toBe(true);
    a.stop();
  });
  it('needs opt-in on 14, can be stopped during spelling, resets at finish', () => {
    const a = createActor(signScribeMachine).start();
    const ctx = () => a.getSnapshot().context;
    for (const event of PATH_TO_SCREEN[14]) a.send(event);
    a.send({ type: 'START_SHARING' });
    expect(ctx().sharing).toBe(false);
    a.send({ type: 'CAMERA_PANEL' });
    a.send({ type: 'START_SHARING' });
    a.send({ type: 'NO' });
    expect(ctx().cameraPanel).toBe(false);
    for (const event of PATH_TO_SCREEN[12].slice(3)) a.send(event);
    expect(ctx().sharing).toBe(true);
    a.send({ type: 'FINISH' });
    expect(ctx().sharing).toBe(false);
    for (const event of PATH_TO_SCREEN[14]) a.send(event);
    a.send({ type: 'CAMERA_PANEL' });
    a.send({ type: 'START_SHARING' });
    a.send({ type: 'YES' });
    for (const event of PATH_TO_SCREEN[6].slice(3)) a.send(event);
    a.send({ type: 'STOP_SHARING' });
    expect(ctx().sharing).toBe(false);
  });
});
