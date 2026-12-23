import { describe, expect, it, vi } from 'vitest';
import { SessionGone, type AccountApi, type AccountSession } from '../src/account/api';
import { AccountStore, LINKS } from '../src/account/store';

const sess = (n: number): AccountSession => ({ access_token: `a${n}`, refresh_token: `r${n}` });

function setup(over: Partial<AccountApi> = {}, saved = new Map<string, string>()) {
  let renew: (userId: string, s: AccountSession) => void = () => undefined;
  let n = 0;
  const api: AccountApi = {
    create: vi.fn(async () => ({ userId: `u${++n}`, session: sess(1) })),
    restore: vi.fn(async () => ({ userId: 'u1', session: sess(2) })),
    loadName: vi.fn(async () => 'Sara'),
    saveName: vi.fn(async () => undefined),
    loadSettings: vi.fn(async () => ({ hand: 'left' })),
    saveSettings: vi.fn(async () => undefined),
    loadProgress: vi.fn(async () => ({ screen: 6, place: 'Shop' as const })),
    saveProgress: vi.fn(async () => undefined),
    loadWords: vi.fn(async () => null),
    saveWords: vi.fn(async () => undefined),
    onSession: (cb) => {
      renew = cb;
      return () => undefined;
    },
    ...over,
  };
  const storage = {
    getItem: (k: string) => saved.get(k) ?? null,
    setItem: (k: string, v: string) => void saved.set(k, v),
  };
  const store = new AccountStore(api, storage);
  const links = () => JSON.parse(saved.get(LINKS) ?? '{}');
  return { api, store, saved, links, renew: (u: string, s: AccountSession) => renew(u, s) };
}
async function signedUp() {
  const t = setup();
  t.store.setPanel('signup');
  await t.store.faceConfirmed('P-1');
  return t;
}

describe('AccountStore', () => {
  it('sign up makes one account for the confirmed face and links it here', async () => {
    const { store, api, links } = await signedUp();
    expect(store.get()).toMatchObject({ status: 'in', panel: 'done', isNew: true, userId: 'u1' });
    expect(links()).toEqual({ 'P-1': { userId: 'u1', session: sess(1) } });
    await store.faceConfirmed('P-1');
    expect(api.create).toHaveBeenCalledOnce();
  });

  it('log in opens the linked account with its name, settings and last place', async () => {
    const { saved } = await signedUp();
    const { store, api, links } = setup({}, saved);
    store.setPanel('login');
    await store.faceConfirmed('P-1');
    expect(api.restore).toHaveBeenCalledWith(sess(1));
    expect(store.get()).toMatchObject({
      status: 'in',
      isNew: false,
      name: 'Sara',
      settings: { hand: 'left' },
      progress: { screen: 6, place: 'Shop' },
    });
    // the old token stops working after a renewal, so the new one must be the one that is kept
    expect(links()['P-1'].session).toEqual(sess(2));
  });

  it('signing up again with a linked face opens the same account', async () => {
    const { saved } = await signedUp();
    const { store, api } = setup({}, saved);
    store.setPanel('signup');
    await store.faceConfirmed('P-1');
    expect(api.create).not.toHaveBeenCalled();
    expect(store.get().status).toBe('in');
  });

  it('log in with a face that has no account offers to make one', async () => {
    const { store, api } = setup();
    store.setPanel('login');
    await store.faceConfirmed('P-9');
    expect(store.get()).toMatchObject({ status: 'out', canCreate: 'P-9' });
    expect(api.create).not.toHaveBeenCalled();
    await store.create('P-9');
    expect(store.get().status).toBe('in');
  });

  it('a login that is no longer valid can be replaced; a network problem keeps it', async () => {
    const { saved } = await signedUp();
    const off = setup({ restore: async () => Promise.reject(new Error('Failed to fetch')) }, saved);
    off.store.setPanel('login');
    await off.store.faceConfirmed('P-1');
    expect(off.store.get()).toMatchObject({ status: 'out', canCreate: null });
    expect(off.store.get().error).toMatch(/Failed to fetch/);

    const gone = setup({ restore: async () => Promise.reject(new SessionGone('used')) }, saved);
    gone.store.setPanel('login');
    await gone.store.faceConfirmed('P-1');
    expect(gone.store.get().canCreate).toBe('P-1');
  });

  it('a renewed token is kept, also after leaving the account', async () => {
    const { store, links, renew } = await signedUp();
    await store.leave('choose');
    expect(store.get()).toMatchObject({ status: 'out', userId: null, panel: 'choose' });
    renew('u1', sess(3));
    expect(links()['P-1'].session).toEqual(sess(3));
  });

  it('never writes settings or progress when the saved ones could not be read', async () => {
    const { store, api } = setup({
      loadSettings: async () => Promise.reject(new Error('permission denied')),
    });
    store.setPanel('signup');
    await store.faceConfirmed('P-1');
    expect(store.get().error).toMatch(/permission denied/);
    await store.saveSettings({ hand: 'right' });
    await store.saveProgress({ screen: 6, place: 'Home' });
    expect(api.saveSettings).not.toHaveBeenCalled();
    expect(api.saveProgress).not.toHaveBeenCalled();
  });

  it('saves the name once, trimmed, and only when it changed', async () => {
    const { store, api } = await signedUp();
    store.setName('  Mona ');
    await store.leave('login');
    expect(api.saveName).toHaveBeenCalledWith('u1', 'Mona');
    expect(store.get()).toMatchObject({ status: 'out', panel: 'login' });
    await store.faceConfirmed('P-1');
    await store.leave('login');
    expect(api.saveName).toHaveBeenCalledOnce();
  });

  it('saves the last settings before the next person gets in', async () => {
    let done = () => {};
    const { store, api } = setup({
      saveSettings: vi.fn(() => new Promise<void>((r) => (done = r))),
    });
    store.setPanel('signup');
    await store.faceConfirmed('P-1');
    store.finish();
    const left = store.leave('login', { settings: { hand: 'right' }, progress: null });
    expect(api.saveSettings).toHaveBeenCalledWith('u1', { hand: 'right' });
    expect(store.get().status).toBe('in');
    done();
    await left;
    expect(store.get().status).toBe('out');
  });

  it('ignores a confirmed face outside Sign up / Log in, and an unsafe ID', async () => {
    const { store, api } = setup();
    await store.faceConfirmed('P-1');
    store.setPanel('signup');
    await store.faceConfirmed('../x');
    expect(api.create).not.toHaveBeenCalled();
  });
});
