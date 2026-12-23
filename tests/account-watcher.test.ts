import { describe, expect, it } from 'vitest';
import { FACE_OFF, type FaceState } from '../src/face/state';
import { evidence, seenNow, SWITCH_AT, type Seen } from '../src/account/watcher';

const run = (readings: Seen[], dt = 1000) => {
  let sum = 0;
  return readings.findIndex((r) => (sum = evidence(sum, r, dt)) >= SWITCH_AT) + 1;
};

describe('who is in front of the camera', () => {
  it('compares accounts, not face IDs', () => {
    const f = (p: Partial<FaceState>): FaceState => ({
      ...FACE_OFF,
      options: { ...FACE_OFF.options, identify: true },
      status: 'ready',
      ...p,
    });
    const accountOf = (id: string) => ({ a: 'u1', a2: 'u1', b: 'u2' })[id] ?? null;
    const see = (p: Partial<FaceState>) => seenNow(f(p), 'u1', accountOf);
    expect(see({ candidate: 'a' })).toBe('me');
    expect(see({ candidate: 'a2' })).toBe('me');
    expect(see({ candidate: 'b' })).toBe('other');
    expect(see({ candidate: 'new' })).toBe('other');
    expect(see({ candidate: null })).toBe('unknown');
    expect(see({ status: 'noFace' })).toBe('nobody');
    expect(see({ status: 'multiple' })).toBe('several');
    expect(see({ status: 'offline' })).toBe('offline');
    expect(see({ status: 'failed' })).toBe('failed');
  });

  it('another known face changes the person after 3 s, an unknown one after 6 s', () => {
    expect(run(['other', 'other', 'other'])).toBe(3);
    expect(run(Array(8).fill('unknown'))).toBe(6);
  });

  it('jumping readings still add up', () => {
    expect(run(['other', 'unknown', 'nobody', 'other', 'nobody', 'unknown'])).toBe(6);
  });

  it('the owner clears it; an empty chair or two faces never change the person', () => {
    expect(run(['other', 'other', 'me', 'other', 'other'])).toBe(0);
    expect(run(Array(60).fill('nobody'))).toBe(0);
    expect(run(Array(60).fill('several'))).toBe(0);
  });
});
