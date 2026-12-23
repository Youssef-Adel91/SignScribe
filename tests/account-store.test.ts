import { describe, expect, it, vi } from 'vitest';
import type { AccountApi, AccountSession } from '../src/account/api';
import { AccountStore, checkSignup } from '../src/account/store';

const sess: AccountSession = { access_token: 'a1', refresh_token: 'r1' };
function fakeApi(over: Partial<AccountApi> = {}): AccountApi & { renew?: (s: AccountSession | null) => void } {
  let cb: (s: AccountSession | null) => void = () => undefined;
  const api: AccountApi & { renew?: (s: AccountSession | null) => void } = {
    signUp: vi.fn(async (email, _p, name) => ({ user: { id: 'u1', email, name }, session: sess })),
    signIn: vi.fn(async (email) => ({ user: { id: 'u1', email, name: 'Sara' }, session: sess })),
    restore: vi.fn(async () => ({ user: { id: 'u1', email: 'a@b.co', name: 'Sara' }, session: sess })),
    signOut: vi.fn(async () => undefined),
    loadSettings: vi.fn(async () => ({ hand: 'left' })),
    saveSettings: vi.fn(async () => undefined),
    loadProgress: vi.fn(async () => ({ screen: 6, place: 'Shop' as const })),
    saveProgress: vi.fn(async () => undefined),
    loadWords: vi.fn(async () => null),
    saveWords: vi.fn(async () => undefined),
    onSession: (c) => {
      cb = c;
      return () => undefined;
    },
    ...over,
  };
  api.renew = (s) => cb(s);
  return api;
}
const mem = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
};

describe('checkSignup', () => {
  it('asks for a name, a real e-mail and 6+ characters', () => {
    expect(checkSignup('', 'a@b.co', 'secret1')).toMatch(/name/);
    expect(checkSignup('Sara', 'nope', 'secret1')).toMatch(/e-mail/);
    expect(checkSignup('Sara', 'a@b.co', '12345')).toMatch(/password/);
    expect(checkSignup('Sara', 'a@b.co', '123456')).toBeNull();
  });
});

describe('AccountStore', () => {
  it('signs up, loads the last place and screen', async () => {
    const api = fakeApi();
    const s = new AccountStore(api, mem());
    await s.signUp('Sara', 'a@b.co', 'secret1');
    expect(s.get().status).toBe('in');
    expect(s.get().progress).toEqual({ screen: 6, place: 'Shop' });
    expect(api.signUp).toHaveBeenCalledWith('a@b.co', 'secret1', 'Sara');
  });

  it('does not call the service for a bad form', async () => {
    const api = fakeApi();
    const s = new AccountStore(api, mem());
    await s.signUp('Sara', 'bad', 'secret1');
    expect(api.signUp).not.toHaveBeenCalled();
    expect(s.get().error).toMatch(/e-mail/);
    expect(s.get().status).toBe('out');
  });

  it('shows the service error and stays logged out', async () => {
    const s = new AccountStore(fakeApi({ signIn: async () => { throw new Error('Invalid login credentials'); } }), mem());
    await s.signIn('a@b.co', 'x');
    expect(s.get()).toMatchObject({ status: 'out', error: 'Invalid login credentials' });
  });

  it('asks to confirm the e-mail when the project sends no session', async () => {
    const s = new AccountStore(fakeApi({ signUp: async (email, _p, name) => ({ user: { id: 'u1', email, name }, session: null }) }), mem());
    await s.signUp('Sara', 'a@b.co', 'secret1');
    expect(s.get()).toMatchObject({ status: 'out', panel: 'login' });
    expect(s.get().notice).toMatch(/confirm/);
  });

  it('face login works only for a face linked on this computer', async () => {
    const storage = mem();
    const first = new AccountStore(fakeApi(), storage);
    await first.signIn('a@b.co', 'secret1');
    expect(first.linkFace('face_01')).toBe(true);

    const second = new AccountStore(fakeApi(), storage);
    expect(second.hasLink('face_01')).toBe(true);
    expect(second.hasLink('other')).toBe(false);
    await second.faceLogin('other');
    expect(second.get().status).toBe('out');
    expect(second.get().error).toMatch(/No account is linked/);
    await second.faceLogin('face_01');
    expect(second.get().status).toBe('in');
    expect(second.get().faceLinked).toBe(true);
  });

  it('keeps the saved tokens current when the service renews them', async () => {
    const storage = mem();
    const api = fakeApi();
    const s = new AccountStore(api, storage);
    await s.signIn('a@b.co', 'secret1');
    s.linkFace('face_01');
    api.renew?.({ access_token: 'a2', refresh_token: 'r2' });
    const saved = JSON.parse(storage.m.get('signscribe.account.facelinks.v1') ?? '{}');
    expect(saved.face_01.session).toEqual({ access_token: 'a2', refresh_token: 'r2' });
  });

  it('refuses unsafe face IDs and links nothing when nobody is in', () => {
    const s = new AccountStore(fakeApi(), mem());
    expect(s.linkFace('face_01')).toBe(false);
    expect(s.hasLink('../x')).toBe(false);
  });

  it('never puts face data in what it sends: only e-mail, settings, progress, words', async () => {
    const api = fakeApi();
    const s = new AccountStore(api, mem());
    await s.signIn('a@b.co', 'secret1');
    s.linkFace('face_01');
    await s.saveSettings({ hand: 'left' });
    await s.saveProgress({ screen: 4, place: 'Home' });
    const sent = JSON.stringify([
      vi.mocked(api.saveSettings).mock.calls,
      vi.mocked(api.saveProgress).mock.calls,
    ]);
    expect(sent).not.toContain('face_01');
  });

  it('sign out clears the person', async () => {
    const s = new AccountStore(fakeApi(), mem());
    await s.signIn('a@b.co', 'secret1');
    await s.signOut();
    expect(s.get()).toMatchObject({ status: 'out', user: null, panel: 'choose' });
  });
});
